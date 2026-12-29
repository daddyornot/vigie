import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import type { AppView, DayView } from '@contract';
import { DashboardStore } from '../../core/dashboard-store';
import { RANGES, trendsOf, type Range } from '../../core/trends';
import { TrendChart } from './trend-chart';

const NAMES: Record<Range, string> = { 30: '30 jours', 90: '3 mois', 365: '1 an' };

@Component({
  selector: 'app-trends-panel',
  imports: [TrendChart],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'trends' },
  template: `
    <div class="tabs" role="group" aria-label="Période">
      @for (r of ranges; track r) {
        <button type="button" class="tab" [class.on]="r === range()" [attr.aria-pressed]="r === range()" (click)="range.set(r)">
          {{ names[r] }}
        </button>
      }
    </div>
    @if (days.error()) {
      <p role="alert">Les mesures n’ont pas pu être chargées.</p>
      <button type="button" class="button start" (click)="days.reload()">Réessayer</button>
    } @else if (!days.hasValue()) {
      <p role="status">Chargement…</p>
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
  private readonly id = computed(() => this.app().id);
  protected readonly days = httpResource<DayView[]>(() => `/api/apps/${this.id()}/history?days=${this.range()}`);
  protected readonly trends = computed(() =>
    this.days.hasValue() ? trendsOf(this.app(), this.days.value(), this.range(), this.store.now()) : [],
  );

  constructor() {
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
