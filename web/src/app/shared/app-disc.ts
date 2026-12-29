import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import type { AppView, Color, IconName } from '@contract';
import { DashboardStore } from '../core/dashboard-store';
import { Icon } from './icon';

/** Au bout de ce délai sans rapport, Vigie dit « Plus de nouvelles » (server/src/domain/status.ts). */
const SILENT_AFTER = 15 * 60_000;

/**
 * La pastille d'une appli : sa couleur et son icône. Avec `live`, un anneau se vide depuis le dernier rapport et se
 * remplit à chaque nouveau : vide, l'appli est muette. L'âge exact est toujours écrit à côté.
 */
@Component({
  selector: 'app-disc',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': '"disc tint-" + app().color', '[style.view-transition-name]': 'live() ? "disc-" + live()?.id : null' },
  template: `
    <app-icon [name]="app().icon" />
    @if (live()) {
      <svg class="ring" viewBox="0 0 56 56" aria-hidden="true" [class.unknown]="left() === null">
        <circle class="rail" cx="28" cy="28" r="26" pathLength="100" />
        <circle class="left" cx="28" cy="28" r="26" pathLength="100" [style.stroke-dashoffset]="100 - (left() ?? 0) * 100" />
      </svg>
      @if (beats()) {
        <span class="ripple" [class.again]="beats() % 2 === 0"></span>
      }
    }
  `,
})
export class AppDisc {
  private readonly store = inject(DashboardStore);
  readonly app = input.required<{ color: Color; icon: IconName }>();
  /** L'appli dont suivre les nouvelles. Une seule pastille `live` par appli et par écran : elle relie les écrans entre eux. */
  readonly live = input<AppView>();

  /** Part du délai restante, `null` quand Vigie ne sait pas. */
  protected readonly left = computed(() => {
    const at = this.live()?.reportAt;
    if (!at || this.store.error()) return null;
    return Math.min(1, Math.max(0, 1 - (this.store.clock() - Date.parse(at)) / SILENT_AFTER));
  });
  protected readonly beats = linkedSignal<{ id: string | undefined; at: string | null | undefined }, number>({
    source: () => ({ id: this.live()?.id, at: this.live()?.reportAt }),
    computation: (now, previous) => {
      if (!previous || previous.source.id !== now.id) return 0;
      return previous.value + (previous.source.at === now.at ? 0 : 1);
    },
  });
}
