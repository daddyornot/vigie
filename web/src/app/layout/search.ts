import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { Params, Router, RouterLink } from '@angular/router';
import { Icon } from '../shared/icon';
import { DashboardStore } from '../core/state/dashboard-store';
import { labelOf } from '../core/reading/env';
import { fold } from '../core/reading/format';
import { linksOf } from '../core/reading/links';
import { itemsOf, rubricsOf } from '../core/reading/rubrics';

interface Hit {
  title: string;
  where: string;
  link: string[];
  params: Params;
  text: string;
  /** Une adresse de l'appli, ouverte dans un nouvel onglet. */
  url?: string;
}

const MAX_HITS = 7;

@Component({
  selector: 'app-search',
  imports: [Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'search',
    '(keydown.escape)': 'close()',
    '(keydown.arrowdown)': 'move($event, 1)',
    '(keydown.arrowup)': 'move($event, -1)',
    '(document:keydown)': 'jump($event)',
  },
  template: `
    <label class="sr-only" for="search">Chercher une appli, une tâche, une fonction…</label>
    <input
      id="search"
      type="search"
      autocomplete="off"
      placeholder="Que cherches-tu ?"
      aria-keyshortcuts="/"
      [value]="query()"
      (input)="query.set(field.value)"
      (keydown.enter)="openFirst()"
      #field
    />
    @if (words().length) {
      <div class="hits">
        @for (h of hits(); track h.url ?? h.link.join('/') + h.params['voir']) {
          @if (h.url) {
            <a [href]="h.url" target="_blank" rel="noreferrer" (click)="query.set('')">
              <strong>Ouvrir {{ h.title }}<app-icon name="open" /></strong>
              <small>{{ h.where }}<span class="sr-only"> (nouvel onglet)</span></small>
            </a>
          } @else {
            <a [routerLink]="h.link" [queryParams]="h.params" (click)="query.set('')">
              <strong>{{ h.title }}</strong>
              <small>{{ h.where }}</small>
            </a>
          }
        }
        <p role="status" [class.sr-only]="hits().length">{{ hits().length ? hits().length + ' résultats' : 'Rien ne correspond.' }}</p>
      </div>
    }
  `,
})
export class Search {
  private readonly store = inject(DashboardStore);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  protected readonly query = signal('');
  protected readonly words = computed(() => fold(this.query()).split(/\s+/).filter(Boolean));

  private readonly index = computed<Hit[]>(() => {
    const now = this.store.now();
    const page = (title: string, where: string, ...link: string[]): Hit => ({
      title,
      where,
      link,
      params: {},
      text: fold(`${title} ${where}`),
    });
    const pages = [
      ...this.store
        .apps()
        .flatMap((app) => [
          page(`Modifier ${labelOf(app)}`, 'Nom, environnement, couleur, icône, adresse', '/applis', app.id, 'modifier'),
          page(`Bilan du mois de ${labelOf(app)}`, 'À imprimer ou à envoyer', '/applis', app.id, 'bilan'),
        ]),
      page('Points à régler', 'Vigie', '/points'),
      page('Journal', 'Vigie', '/journal'),
      page('Réglages', 'Applis surveillées, clés, thème clair ou sombre', '/reglages'),
      page('Ajouter une appli', 'Réglages', '/ajouter'),
    ];
    const found = this.store.apps().flatMap((app) =>
      rubricsOf(app, now).flatMap((r) => {
        const link = ['/applis', app.id, r.id];
        const hit = (title: string, where: string, params: Params): Hit => ({
          title,
          where,
          link,
          params,
          text: fold(`${title} ${where}`),
        });
        return [
          hit(r.label, labelOf(app), {}),
          ...itemsOf(app, r.id, now).map((i) => hit(i.title, `${labelOf(app)}, ${r.label}`, { voir: i.key })),
        ];
      }),
    );
    return [...found, ...pages];
  });
  private readonly doors = computed(() =>
    this.store.apps().flatMap((app) =>
      linksOf(app).map(({ name, url }): Hit & { name: string } => ({
        title: name,
        where: labelOf(app),
        link: [],
        params: {},
        url,
        name: fold(name),
        text: fold(`ouvrir ${name} ${labelOf(app)}`),
      })),
    ),
  );
  protected readonly hits = computed(() => {
    const words = this.words();
    if (!words.length) return [];
    const match = (h: Hit) => words.every((w) => h.text.includes(w));
    const doors = this.doors().filter(match);
    // « exploitation » veut ouvrir l'adresse ; le nom seul d'une appli mène d'abord à sa page dans Vigie.
    const asked = doors.filter((d) => words.some((w) => w.length > 2 && ('ouvrir'.startsWith(w) || d.name.includes(w))));
    const [first, ...rest] = this.index().filter(match);
    const others = doors.filter((d) => !asked.includes(d));
    return [...asked, ...(first ? [first] : []), ...others, ...rest].slice(0, MAX_HITS);
  });

  /** Les flèches passent du champ aux résultats, et de l'un à l'autre. */
  protected move(event: Event, step: number): void {
    const host = this.host.nativeElement;
    const stops = [...host.querySelectorAll<HTMLElement>('input, .hits a')];
    const next = stops[stops.indexOf(event.target as HTMLElement) + step];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  protected close(): void {
    if (this.query()) this.field().nativeElement.focus();
    this.query.set('');
  }

  /** « / » mène à la recherche, sauf pendant une saisie. */
  protected jump(event: KeyboardEvent): void {
    // Pas de « keydown./ » : sur un clavier français, « / » se tape avec Maj et Angular ne le reconnaîtrait pas.
    if (event.key !== '/' || event.ctrlKey || event.altKey || event.metaKey) return;
    if ((event.target as HTMLElement).closest('input, textarea, dialog')) return;
    event.preventDefault();
    this.field().nativeElement.focus();
  }

  protected openFirst(): void {
    const first = this.hits()[0];
    if (!first) return;
    this.query.set('');
    if (first.url) window.open(first.url, '_blank', 'noopener,noreferrer');
    else void this.router.navigate(first.link, { queryParams: first.params });
  }
}
