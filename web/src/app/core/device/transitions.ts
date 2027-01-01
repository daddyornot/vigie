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
 * - `page` : un écran entier. `tab` : le contenu d'un onglet. `open` et `close` : une fiche s'ouvre ou se ferme.
 *   Le nouveau remplace l'ancien d'un coup et glisse un peu, sans photo de l'écran. Deux écrans différents fondus l'un dans
 *   l'autre se voient en double, et une photo interrompue saute : dans les deux cas, comme un éclair.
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

const slides = new WeakMap<Element, Animation>();

/** Un élément déjà plein vient se poser. Un nouveau clic repart de zéro sans rien laisser voir d'autre. */
function slide(element: Element | null, from: number): void {
  if (!element) return;
  slides.get(element)?.cancel();
  slides.set(
    element,
    element.animate([{ translate: `${from}px 0` }, { translate: '0 0' }], { duration: 280, easing: 'cubic-bezier(0.2, 0, 0, 1)' }),
  );
}

export function onNavigation({ transition, from, to }: ViewTransitionInfo): void {
  const doc = inject(DOCUMENT);
  const injector = inject(Injector);
  const a = placeOf(from);
  const b = placeOf(to);
  let move = moveOf(a, b);
  forget();
  const back = inject(Router).currentNavigation()?.trigger === 'popstate';
  const link = !back && touched && performance.now() - touched.at < 2000 ? touched.link : undefined;
  touched = undefined;
  const find = (selector: string) => (selector ? doc.querySelector(selector) : null);
  const landed = inject(Router).events.pipe(
    filter((e) => e instanceof NavigationEnd || e instanceof NavigationCancel || e instanceof NavigationError),
    take(1),
  );
  if (!move || still(doc)) {
    transition.skipTransition();
    return;
  }
  const byKey = (attribute: string, key = '') => find(`[${attribute}="${CSS.escape(key)}"]`);
  const point = move === 'in' ? link?.closest('.point, .news-item') : null;
  const start = point ?? (move === 'in' ? byKey('data-app', b.app) : null);
  // Rien à agrandir, par exemple en revenant du journal : un passage ordinaire.
  if (move === 'in' && !start) move = 'page';
  if (move === 'page' || move === 'tab' || move === 'open' || move === 'close') {
    transition.skipTransition();
    const way = back || wayTo(link) === 'back' ? -1 : 1;
    const opened = move === 'open' && !find('.sheet');
    landed.subscribe((e) => {
      if (!(e instanceof NavigationEnd)) return;
      afterNextRender(
        () => {
          if (move === 'page') slide(find('.page'), way * 12);
          if (move === 'tab') slide(find('.pane'), way * 12);
          if (opened) slide(find('.sheet'), -12);
        },
        { injector },
      );
    });
    return;
  }

  // Avant : ce qui va se transformer.
  if (move === 'in') {
    name('stage', start);
    name('disc', start?.querySelector('.disc'));
    name(point ? 'title' : 'name', start?.querySelector('strong'));
  }
  if (move === 'out') {
    name('stage', find('.stage'));
    name('disc', find('.app-title .disc'));
    name('name', find('.app-title h1'));
  }
  name('page-old', find('.page'));
  follow(doc, move, transition);

  // Après : ce qu'il est devenu. L'ancien écran est déjà photographié quand la navigation aboutit.
  landed.subscribe(() => {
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
        name('page-new', find('.page'));
      },
      { injector },
    );
  });
}
