import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AppStatus } from '@contract';
import { DashboardStore } from '../../core/dashboard-store';
import { plural } from '../../core/format';
import { headline } from '../../core/rubrics';
import { PointList } from '../../shared/point-list';
import { AppCard } from './app-card';
import { OpenCards } from './open-cards';

const ORDER: Record<AppStatus, number> = { down: 0, silent: 1, attention: 2, ok: 3, waiting: 4 };
const SHOWN = 4;

@Component({
  selector: 'app-home',
  imports: [AppCard, PointList, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.html',
})
export class Home {
  protected readonly store = inject(DashboardStore);
  protected readonly cards = inject(OpenCards);
  protected readonly title = computed(() => headline(this.store.apps()));
  /** Ce que le titre couvre, et de quand datent les nouvelles. */
  protected readonly scope = computed(() => {
    const apps = this.store.apps();
    const latest = apps
      .flatMap((a) => a.reportAt ?? [])
      .sort()
      .at(-1);
    if (!latest) return '';
    const touched = apps.filter((a) => a.points.length).length;
    const where = touched ? `Sur ${touched} ${touched > 1 ? 'applis' : 'appli'} parmi ${apps.length}. ` : '';
    return `${where}Dernier rapport ${this.store.since(latest)}.`;
  });
  protected readonly urgent = computed(() => this.store.points().slice(0, SHOWN));
  protected readonly more = computed(() => {
    const n = this.store.points().length;
    return n > SHOWN ? `Voir les ${plural(n, 'point', 'points')} à régler` : '';
  });
  /** Les applis qui ont besoin de toi d'abord ; à égalité, l'ordre d'ajout. */
  protected readonly apps = computed(() => this.store.apps().toSorted((a, b) => ORDER[a.status] - ORDER[b.status]));
}
