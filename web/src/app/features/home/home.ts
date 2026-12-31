import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ENVS, type AppStatus } from '@contract';
import { Reload } from '../../core/state/action';
import { DashboardStore } from '../../core/state/dashboard-store';
import { ENV_NAME, labelOf } from '../../core/reading/env';
import { plural } from '../../core/reading/format';
import { upcomingOf } from '../../core/reading/reminders';
import { headline } from '../../core/reading/rubrics';
import { ActionButton } from '../../shared/action-button';
import { AppDisc } from '../../shared/app-disc';
import { Eye, type Look } from '../../shared/eye';
import { Icon } from '../../shared/icon';
import { LiveText } from '../../shared/live-text';
import { PointList } from '../../shared/point-list';
import { AppCard } from './app-card';
import { OpenCards } from './open-cards';

const ORDER: Record<AppStatus, number> = { down: 0, silent: 1, attention: 2, ok: 3, waiting: 4 };
const SHOWN = 4;

@Component({
  selector: 'app-home',
  imports: [ActionButton, AppCard, AppDisc, Eye, Icon, LiveText, PointList, RouterLink],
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
    const asked = this.store.asked();
    if (asked?.step === 'waiting') return 'Nouvelles demandées à tes applis. Réponse en moins d’une minute.';
    if (asked?.step === 'failed') return 'La demande n’est pas partie. Réessaie dans un instant.';
    if (asked?.total)
      return asked.answered === asked.total
        ? 'Toutes tes applis sont à jour.'
        : `${plural(asked.answered, 'appli', 'applis')} sur ${asked.total} à jour. Pas encore de réponse des autres.`;
    const apps = this.store.apps();
    const latest = apps
      .flatMap((a) => a.reportAt ?? [])
      .sort()
      .at(-1);
    if (!latest) return '';
    const touched = apps.filter((a) => a.points.length).length;
    const where = touched ? `${touched} ${touched > 1 ? 'applis concernées' : 'appli concernée'} sur ${apps.length}. ` : '';
    return `${where}Dernier rapport ${this.store.since(latest)}.`;
  });
  protected ask(): void {
    this.refresh.ask();
    void this.store.askNews();
  }

  protected readonly urgent = computed(() => this.store.points().slice(0, SHOWN));
  protected readonly more = computed(() => {
    const n = this.store.points().length;
    return n > SHOWN ? `Voir les ${plural(n, 'point', 'points')} à régler` : '';
  });
  protected readonly upcoming = computed(() =>
    upcomingOf(this.store.apps(), this.store.now()).map((u) => ({ ...u, label: labelOf(u.app) })),
  );
  /** Les applis qui ont besoin de toi d'abord ; à égalité, l'ordre d'ajout. */
  private readonly apps = computed(() => this.store.apps().toSorted((a, b) => ORDER[a.status] - ORDER[b.status]));
  /** La production d'abord. Sans staging, pas de titre : il n'y a rien à distinguer. */
  protected readonly groups = computed(() => {
    const apps = this.apps();
    if (apps.every((a) => a.env === 'production')) return apps.length ? [{ env: 'production' as const, title: '', apps }] : [];
    return ENVS.map((env) => ({ env, title: ENV_NAME[env], apps: apps.filter((a) => a.env === env) })).filter((g) => g.apps.length);
  });
}
