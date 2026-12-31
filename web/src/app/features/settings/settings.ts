import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AppView } from '@contract';
import { DashboardStore } from '../../core/state/dashboard-store';
import { formatDay, plural } from '../../core/reading/format';
import { ThemeChoice, THEMES, type Theme } from '../../core/device/theme';
import { AppDisc } from '../../shared/app-disc';
import { EnvTag } from '../../shared/env-tag';
import { Icon } from '../../shared/icon';
import { NotificationPanel } from './notification-panel';

const NAMES: Record<Theme, string> = { auto: 'Comme l’appareil', light: 'Clair', dark: 'Sombre' };

function addresses(app: AppView): string {
  const more = app.places.filter((p) => p.watched).length;
  if (!app.healthUrl) return more ? plural(more, 'adresse contrôlée', 'adresses contrôlées') : 'Aucune adresse contrôlée';
  return more ? `${app.healthUrl} et ${plural(more, 'autre', 'autres')}` : app.healthUrl;
}

@Component({
  selector: 'app-settings',
  imports: [AppDisc, EnvTag, Icon, NotificationPanel, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.html',
})
export class Settings {
  private readonly store = inject(DashboardStore);
  protected readonly choice = inject(ThemeChoice);
  protected readonly themes = THEMES;
  protected readonly names = NAMES;
  protected readonly rows = computed(() =>
    this.store.apps().map((app) => ({
      app,
      address: addresses(app),
      key: app.hasKey
        ? `Clé créée le ${app.keyAt ? formatDay(app.keyAt, this.store.now()) : '?'}`
        : 'Aucune clé : ses rapports sont refusés',
    })),
  );
}
