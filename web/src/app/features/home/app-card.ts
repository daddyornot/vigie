import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AppView } from '@contract';
import { DashboardStore } from '../../core/state/dashboard-store';
import { formatHour, formatNumber } from '../../core/reading/format';
import { activityLine } from '../../core/reading/pace';
import { newsLine, rubricsOf, statusLine, statusTone } from '../../core/reading/rubrics';
import { AppDisc } from '../../shared/app-disc';
import { AppLinks } from '../../shared/app-links';
import { EnvTag } from '../../shared/env-tag';
import { Fold } from '../../shared/fold';
import { Icon } from '../../shared/icon';
import { StatusLine } from '../../shared/status-line';

@Component({
  selector: 'app-card',
  imports: [AppDisc, AppLinks, EnvTag, Fold, Icon, RouterLink, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class]': '"card tint-" + app().color',
    '[class.open]': 'open()',
    '[class.staging]': 'app().env === "staging"',
    '[attr.data-app]': 'app().id',
  },
  templateUrl: './app-card.html',
})
export class AppCard {
  private readonly store = inject(DashboardStore);
  readonly app = input.required<AppView>();
  readonly open = input.required<boolean>();
  /** Dire « Staging » sur la carte, quand aucun titre ne le dit déjà au-dessus. */
  readonly tagged = input(true);
  readonly toggled = output();

  protected readonly rubrics = computed(() => rubricsOf(this.app(), this.store.now()));
  protected readonly status = computed(() => statusLine(this.app()));
  protected readonly tone = computed(() => statusTone(this.app()));
  protected readonly summary = computed(() => {
    return newsLine(this.app(), (at) => this.store.since(at));
  });
  /** Heure survolée ou touchée : la légende donne alors sa valeur. */
  protected readonly hour = signal<number | null>(null);
  /** Au doigt, la valeur reste affichée une fois le doigt levé. */
  protected leave(event: PointerEvent): void {
    if (event.pointerType !== 'touch') this.hour.set(null);
  }
  protected readonly chart = computed(() => {
    const a = this.app().activity;
    if (!a) return null;
    const top = Math.max(1, ...a.hours);
    const last = a.hours.length - 1;
    const hourAt = (i: number) => formatHour(this.store.now() - (last - i) * 3_600_000);
    const sum = a.hours.reduce((x, y) => x + y, 0);
    // Sans nouvelles, un creux ne dit rien de l'appli : pas de comparaison.
    const fresh = this.app().status === 'ok' || this.app().status === 'attention';
    return {
      ...activityLine(a.label, sum, a.usual, fresh),
      bars: a.hours.map((h, i) => ({
        height: (h / top) * 100,
        when: i === last ? 'Heure en cours' : `Vers ${hourAt(i)}`,
        count: `${formatNumber(h)} ${a.label}`,
      })),
      ticks: [hourAt(0), hourAt(6), hourAt(12), hourAt(18)],
    };
  });
}
