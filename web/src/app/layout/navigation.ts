import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, viewChild } from '@angular/core';
import { isActive, Router, RouterLink } from '@angular/router';
import { DashboardStore } from '../core/state/dashboard-store';
import { AppDisc } from '../shared/app-disc';
import { EnvTag } from '../shared/env-tag';
import { Icon } from '../shared/icon';

@Component({
  selector: 'app-navigation',
  imports: [AppDisc, EnvTag, Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './navigation.html',
})
export class Navigation {
  protected readonly store = inject(DashboardStore);
  private readonly router = inject(Router);
  private readonly menu = viewChild.required<ElementRef<HTMLElement>>('menu');

  private readonly on = (path: string, paths: 'exact' | 'subset') =>
    isActive(path, this.router, { paths, queryParams: 'ignored', fragment: 'ignored', matrixParams: 'ignored' });
  protected readonly onHome = this.on('/', 'exact');
  /** La liste complète des points prolonge l'accueil. */
  protected readonly onPoints = this.on('/points', 'exact');
  protected readonly onApps = this.on('/applis', 'subset');
  protected readonly onJournal = this.on('/journal', 'exact');
  private readonly adding = this.on('/ajouter', 'subset');
  private readonly settings = this.on('/reglages', 'exact');
  protected readonly onSettings = computed(() => this.adding() || this.settings());
  protected readonly apps = computed(() => this.store.apps().toSorted((a, b) => Number(a.env === 'staging') - Number(b.env === 'staging')));
  protected readonly hasApps = computed(() => this.store.apps().length > 0);

  protected close(): void {
    this.menu().nativeElement.hidePopover();
  }
}
