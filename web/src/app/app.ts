import { ChangeDetectionStrategy, Component, computed, DestroyRef, DOCUMENT, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Reload } from './core/state/action';
import { DashboardStore } from './core/state/dashboard-store';
import { formatWhen } from './core/reading/format';
import { Installed } from './core/device/installed';
import { sessionEnded } from './core/state/session';
import { ThisDevice } from './core/device/this-device';
import { ThemeChoice } from './core/device/theme';
import { Kept } from './core/state/kept';
import { ScrollMemory } from './core/device/scroll';
import { followTouch } from './core/device/transitions';
import { Navigation } from './layout/navigation';
import { NewsStrip } from './layout/news-strip';
import { Search } from './layout/search';
import { ActionButton } from './shared/action-button';
import { Eye } from './shared/eye';

const REFRESH_EVERY = 120_000;
const CLOCK_EVERY = 10_000;

@Component({
  selector: 'app-root',
  imports: [ActionButton, Eye, Navigation, NewsStrip, RouterOutlet, Search],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
})
export class App {
  protected readonly store = inject(DashboardStore);
  protected readonly ended = computed(() => sessionEnded(this.store.error()));
  protected readonly asOf = computed(() => formatWhen(new Date(this.store.now()).toISOString(), Date.now()).toLowerCase());
  protected readonly retry = new Reload(this.store);
  protected readonly installed = inject(Installed);
  private readonly document = inject(DOCUMENT);

  constructor() {
    // Applique dès l'ouverture le thème retenu.
    inject(ThemeChoice);
    followTouch(this.document);
    inject(ScrollMemory);
    this.installed.start();
    const kept = inject(Kept);
    const device = inject(ThisDevice);
    const later = setTimeout(() => {
      kept.fetchJournal();
      kept.fetchNotifications();
      void device.read();
    }, 1500);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(later);
    });
    // Rien ne part quand l'onglet est caché ; au retour, on actualise tout de suite.
    const refresh = () => {
      if (this.document.hidden) return;
      this.store.reload();
      this.installed.look();
    };
    const timer = setInterval(refresh, REFRESH_EVERY);
    const clock = setInterval(() => {
      if (!this.document.hidden) this.store.advance();
    }, CLOCK_EVERY);
    this.document.addEventListener('visibilitychange', refresh);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      clearInterval(clock);
      this.document.removeEventListener('visibilitychange', refresh);
    });
  }

  protected reload(): void {
    this.document.defaultView?.location.reload();
  }
}
