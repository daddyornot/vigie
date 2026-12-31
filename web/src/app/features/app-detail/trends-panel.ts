import { httpResource } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';
import { ApplicationRef, ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AppView, DayView } from '@contract';
import { Reload } from '../../core/state/action';
import { DashboardStore } from '../../core/state/dashboard-store';
import { Kept } from '../../core/state/kept';
import { RANGES, trendsOf, type Range } from '../../core/reading/trends';
import { morph } from '../../core/device/transitions';
import { ActionButton } from '../../shared/action-button';
import { StatusLine } from '../../shared/status-line';
import { TrendChart } from './trend-chart';

const NAMES: Record<Range, string> = { 30: '30 jours', 90: '3 mois', 365: '1 an' };

@Component({
  selector: 'app-trends-panel',
  imports: [ActionButton, RouterLink, StatusLine, TrendChart],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'trends' },
  template: `
    @for (p of points(); track p.key) {
      <app-status-line tone="bad" [text]="p.title + '. ' + p.why" />
      <a class="text-link start" [routerLink]="['/applis', app().id, 'metrics', 'regler']" [queryParams]="{ voir: p.key }"
        >Comprendre et régler</a
      >
    }
    <div class="tabs glide" role="group" aria-label="Période">
      @for (r of ranges; track r) {
        <button type="button" class="tab" [class.on]="r === range()" [attr.aria-pressed]="r === range()" (click)="range.set(r)">
          {{ names[r] }}
        </button>
      }
    </div>
    @if (days.error()) {
      <p role="alert">Les mesures n’ont pas pu être chargées.</p>
      <app-action-button
        label="Réessayer"
        busy="Nouvel essai…"
        done="Rechargé"
        icon="refresh"
        [state]="retry.step()"
        (click)="retry.ask()"
      />
    } @else if (!shown()) {
      <p class="sr-only" role="status">Chargement…</p>
      <div class="trend-grid" aria-hidden="true">
        <div class="panel ghost"></div>
        <div class="panel ghost"></div>
      </div>
    } @else if (trends().length) {
      <div class="trend-grid">
        @for (t of trends(); track t.id) {
          <app-trend-chart [trend]="t" />
        }
      </div>
    } @else {
      <p>Aucun relevé sur cette période.</p>
    }
  `,
})
export class TrendsPanel {
  private readonly store = inject(DashboardStore);
  readonly app = input.required<AppView>();
  protected readonly ranges = RANGES;
  protected readonly names = NAMES;
  protected readonly range = signal<Range>(30);
  protected readonly points = computed(() => this.app().points.filter((p) => p.rubric === 'metrics'));
  private readonly id = computed(() => this.app().id);
  protected readonly days = httpResource<DayView[]>(() => `/api/apps/${this.id()}/history?days=${this.range()}`);
  protected readonly retry = new Reload(this.days);
  /** Les derniers relevés reçus et leur période : ils restent affichés tant que les suivants ne sont pas là. */
  protected readonly shown = signal<{ id: string; range: Range; days: DayView[] } | null>(null);
  protected readonly trends = computed(() => {
    const shown = this.shown();
    return shown ? trendsOf(this.app(), shown.days, shown.range, this.store.now()) : [];
  });

  constructor() {
    const doc = inject(DOCUMENT);
    const view = inject(ApplicationRef);
    const kept = inject(Kept);
    effect(() => {
      const id = this.id();
      const range = this.range();
      const received = this.days.hasValue() ? this.days.value() : undefined;
      if (received) kept.keepHistory(id, range, received);
      const days = received ?? kept.history(id, range);
      const before = untracked(this.shown);
      if (!days) {
        if (before && before.id !== id) this.shown.set(null);
        return;
      }
      const next = { id, range, days };
      if (before ? before.id === id && before.range === range : !received) {
        this.shown.set(next);
        return;
      }
      queueMicrotask(() => {
        morph(doc, 'swap', () => {
          // On a pu changer d'avis pendant l'attente.
          if (this.id() === id && this.range() === range) this.shown.set(next);
          view.tick();
        });
      });
    });
    // Un nouveau rapport ou un nouveau jour : les courbes suivent, comme l'en-tête.
    const fresh = computed(() => `${this.app().id} ${this.app().reportAt ?? ''} ${Math.floor(this.store.now() / 86_400_000)}`);
    let seen: string | undefined;
    effect(() => {
      const next = fresh();
      if (seen !== undefined && seen !== next) untracked(() => this.days.reload());
      seen = next;
    });
  }
}
