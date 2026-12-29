import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AppStatus } from '@contract';
import { Reload } from '../../core/action';
import { DashboardStore } from '../../core/dashboard-store';
import { plural } from '../../core/format';
import { headline } from '../../core/rubrics';
import { ActionButton } from '../../shared/action-button';
import { Eye, type Look } from '../../shared/eye';
import { LiveText } from '../../shared/live-text';
import { PointList } from '../../shared/point-list';
import { AppCard } from './app-card';
import { OpenCards } from './open-cards';

const ORDER: Record<AppStatus, number> = { down: 0, silent: 1, attention: 2, ok: 3, waiting: 4 };
const SHOWN = 4;

@Component({
  selector: 'app-home',
  imports: [ActionButton, AppCard, Eye, LiveText, PointList, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.html',
})
export class Home {
  protected readonly store = inject(DashboardStore);
  protected readonly cards = inject(OpenCards);
  protected readonly title = computed(() => headline(this.store.apps()));
  /** Même ordre de gravité que le titre. Dans le doute, l'œil se ferme. */
  protected readonly look = computed((): Look => {
    const apps = this.store.apps();
    if (this.store.error()) return 'unsure';
    if (apps.some((a) => a.status === 'down')) return 'alarm';
    if (apps.some((a) => a.status === 'silent')) return 'unsure';
    if (apps.some((a) => a.points.length)) return 'points';
    return apps.some((a) => a.status === 'ok') ? 'calm' : 'waiting';
  });
  protected readonly refresh = new Reload(this.store);
  /** Ce que le titre couvre, et de quand datent les nouvelles. */
  protected readonly scope = computed(() => {
    const apps = this.store.apps();
    const latest = apps
      .flatMap((a) => a.reportAt ?? [])
      .sort()
      .at(-1);
    if (!latest) return '';
    const touched = apps.filter((a) => a.points.length).length;
    const where = touched ? `${touched} ${touched > 1 ? 'applis' : 'appli'} sur ${apps.length}. ` : '';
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
