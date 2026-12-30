import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DashboardStore } from '../../core/dashboard-store';
import { formatDay } from '../../core/format';
import { ThemeChoice, THEMES, type Theme } from '../../core/theme';
import { AppDisc } from '../../shared/app-disc';
import { EnvTag } from '../../shared/env-tag';
import { Icon } from '../../shared/icon';
import { NotificationPanel } from './notification-panel';

const NAMES: Record<Theme, string> = { auto: 'Comme l’appareil', light: 'Clair', dark: 'Sombre' };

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
      address: app.healthUrl ?? 'Aucune adresse contrôlée',
      key: app.hasKey
        ? `Clé créée le ${app.keyAt ? formatDay(app.keyAt, this.store.now()) : '?'}`
        : 'Aucune clé : ses rapports sont refusés',
    })),
  );
}
