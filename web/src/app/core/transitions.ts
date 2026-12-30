import { afterNextRender, inject, Injector } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { NavigationCancel, NavigationEnd, NavigationError, Router } from '@angular/router';
import type { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';
import { filter, take } from 'rxjs';

/**
 * Passer d'un écran à l'autre sans coupure : un élément devient un autre, au lieu de disparaître pendant que l'autre apparaît.
 * Ici, on dit seulement qui devient quoi. Les mouvements sont dans styles/transitions.css.
 *
 * - `in` et `out` : la carte ou le point touché devient la page de l'appli, et inversement.
 * - `open` et `close` : la ligne touchée devient sa fiche, et inversement.
 * - `tab` : le contenu d'un onglet glisse du côté où l'on va. `page` : pareil pour un écran entier.
 * - `swap` : des données remplacent les précédentes. `theme` : clair ou sombre.
 */
export type Move = 'in' | 'out' | 'open' | 'close' | 'tab' | 'page' | 'swap' | 'theme';

interface Place {
  path: string;
  app: string | undefined;
  rubric: string | undefined;
  item: string | undefined;
}

export function placeOf(route: ActivatedRouteSnapshot): Place {
  let leaf = route;
  while (leaf.firstChild) leaf = leaf.firstChild;
  const [screen = '', id, rubric] = leaf.pathFromRoot.flatMap((r) => r.url.map((u) => u.path));
  const app = screen === 'applis' && rubric !== 'modifier' ? id : undefined;
  return {
    path: app ? `applis/${app}` : [screen, id, rubric].filter(Boolean).join('/'),
    app,
    rubric: app ? rubric : undefined,
    item: (leaf.queryParams['voir'] ?? leaf.queryParams['appli']) as string | undefined,
  };
}

/** `null` : rien à montrer de plus que ce que les composants font déjà. */
export function moveOf(from: Place, to: Place): Move | null {
  if (from.path !== to.path) return to.app && !from.app ? 'in' : from.app && to.path === '' ? 'out' : 'page';
  if (from.rubric !== to.rubric) return 'tab';
  if (from.item === to.item) return null;
  if (!to.app) return 'tab';
  return to.item ? 'open' : 'close';
}

const named = new Set<HTMLElement>();
let running: ViewTransition | undefined;
let touched: { link: Element; at: number } | undefined;

/** À lancer une fois : retient ce qui vient d'être touché, d'où part le mouvement. */
export function followTouch(doc: Document): void {
  doc.addEventListener(
    'click',
    (e) => {
      const link = e.target instanceof Element ? e.target.closest('a') : null;
      touched = link ? { link, at: e.timeStamp } : undefined;
    },
    { capture: true },
  );
}

function name(as: string, element: Element | null | undefined): void {
  if (!(element instanceof HTMLElement)) return;
  element.style.setProperty('view-transition-name', as);
  named.add(element);
}

function forget(): void {
  for (const element of named) element.style.removeProperty('view-transition-name');
  named.clear();
}

function follow(doc: Document, move: Move, transition: ViewTransition): void {
  running = transition;
  doc.documentElement.dataset['move'] = move;
  const end = () => {
    if (running !== transition) return;
    running = undefined;
    forget();
    delete doc.documentElement.dataset['move'];
    delete doc.documentElement.dataset['way'];
    doc.documentElement.style.removeProperty('--dy');
  };
  transition.finished.then(end, end);
}

const still = (doc: Document) => !('startViewTransition' in doc) || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Change l'écran en fondu. */
export function morph(doc: Document, move: Move, change: () => void): void {
  if (still(doc) || (running && move === 'theme')) {
    change();
    return;
  }
  if (running) {
    // Des données arrivées en plein mouvement attendent sa fin : apparaître au milieu se verrait comme un éclair.
    const next = () => {
      morph(doc, move, change);
    };
    running.finished.then(next, next);
    return;
  }
  // Un double-clic arrête le premier fondu : ce n'est pas une erreur.
  const transition = doc.startViewTransition(change);
  transition.ready.catch(() => undefined);
  follow(doc, move, transition);
}

/** Le clic part-il vers la gauche ou vers la droite de l'élément actif ? */
function wayTo(link: Element | undefined): 'back' | 'next' {
  const on = link?.closest('.glide')?.querySelector('.on');
  return link && on && link.compareDocumentPosition(on) & Node.DOCUMENT_POSITION_FOLLOWING ? 'back' : 'next';
}

export function onNavigation({ transition, from, to }: ViewTransitionInfo): void {
  const doc = inject(DOCUMENT);
  const injector = inject(Injector);
  const a = placeOf(from);
  const b = placeOf(to);
  let move = moveOf(a, b);
  forget();
  if (!move || still(doc)) {
    transition.skipTransition();
    return;
  }
  const back = inject(Router).currentNavigation()?.trigger === 'popstate';
  const link = !back && touched && performance.now() - touched.at < 2000 ? touched.link : undefined;
  touched = undefined;
  const find = (selector: string) => (selector ? doc.querySelector(selector) : null);
  const byKey = (attribute: string, key = '') => find(`[${attribute}="${CSS.escape(key)}"]`);

  // Avant : ce qui va se transformer.
  if (move === 'in') {
    const point = link?.closest('.point, .news-item');
    const start = point ?? byKey('data-app', b.app);
    // Rien à agrandir, par exemple en revenant du journal : un passage ordinaire.
    if (!start) move = 'page';
    name('stage', start);
    name('disc', start?.querySelector('.disc'));
    name(point ? 'title' : 'name', start?.querySelector('strong'));
  }
  if (move === 'out') {
    name('stage', find('.stage'));
    name('disc', find('.app-title .disc'));
    name('name', find('.app-title h1'));
  }
  if (move === 'in' || move === 'out') name('page-old', find('.page'));
  // Le même nom avant et après : le navigateur fond l'un dans l'autre sans jamais laisser voir le fond.
  const same = move === 'page' ? '.page' : move === 'tab' ? '.pane' : '';
  const topOf = () => find(same)?.getBoundingClientRect().top ?? 0;
  const before = same && topOf();
  if (same) name('content', find(same));
  if (move === 'open') {
    // Une fiche déjà ouverte change sur place ; sinon c'est la ligne qui grandit.
    const row = find('.sheet') ? null : (link?.closest('.row') ?? byKey('data-key', b.item));
    name('sheet', row ?? find('.sheet'));
    name('title', row?.querySelector('strong') ?? find('.sheet h2'));
  }
  if (move === 'close') {
    name('sheet', find('.sheet'));
    name('title', find('.sheet h2'));
  }
  doc.documentElement.dataset['way'] = back ? 'back' : wayTo(link);
  follow(doc, move, transition);

  // Après : ce qu'il est devenu. L'ancien écran est déjà photographié quand la navigation aboutit.
  inject(Router)
    .events.pipe(
      filter((e) => e instanceof NavigationEnd || e instanceof NavigationCancel || e instanceof NavigationError),
      take(1),
    )
    .subscribe(() => {
      forget();
      afterNextRender(
        () => {
          if (running !== transition) return;
          if (move === 'in') {
            name('stage', find('.stage'));
            name('disc', find('.app-title .disc'));
            name('name', find('.app-title h1'));
            name('title', find('.sheet h2'));
          }
          if (move === 'out') {
            const card = byKey('data-app', a.app);
            name('stage', card);
            name('disc', card?.querySelector('.disc'));
            name('name', card?.querySelector('strong'));
          }
          if (move === 'in' || move === 'out') name('page-new', find('.page'));
          if (same) {
            // L'ancien contenu reste où on le voyait, même si la page n'est plus défilée pareil.
            doc.documentElement.style.setProperty('--dy', `${Number(before) - topOf()}px`);
            name('content', find(same));
          }
          if (move === 'open') {
            name('sheet', find('.sheet'));
            name('title', find('.sheet h2'));
          }
          if (move === 'close') {
            const row = byKey('data-key', a.item);
            name('sheet', row);
            name('title', row?.querySelector('strong'));
          }
        },
        { injector },
      );
    });
}
