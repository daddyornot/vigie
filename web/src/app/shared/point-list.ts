import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Point } from '@contract';
import { DashboardStore } from '../core/state/dashboard-store';
import { labelOf } from '../core/reading/env';
import { AppDisc } from './app-disc';
import { Icon } from './icon';

const LEVELS = [
  { weight: 3, name: 'Appli touchée' },
  { weight: 2, name: 'À régler vite' },
  { weight: 1, name: 'À surveiller' },
];

@Component({
  selector: 'app-point-list',
  imports: [AppDisc, Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="levels">
      @for (l of levels(); track l.weight) {
        <div class="level" [class.hot]="l.weight > 1">
          <h2 class="part"><app-icon [name]="l.weight > 1 ? 'alert' : 'eye'" />{{ l.name }}</h2>
          <ul class="points">
            @for (p of l.rows; track p.appId + p.rubric + p.key + p.title) {
              <li>
                <a class="point" [routerLink]="['/applis', p.appId, p.rubric]" [queryParams]="p.rubric === 'link' ? {} : { voir: p.key }">
                  <app-disc [app]="p.app" />
                  <span class="stack">
                    <strong>{{ p.title }}</strong>
                    <small>{{ p.label }}. {{ p.why }}</small>
                  </span>
                  <app-icon class="chevron" name="chevron" />
                </a>
              </li>
            }
          </ul>
        </div>
      }
    </div>
  `,
})
export class PointList {
  private readonly store = inject(DashboardStore);
  readonly points = input.required<Point[]>();
  protected readonly rows = computed(() =>
    this.points().flatMap((p) => {
      const app = this.store.app(p.appId);
      return app ? [{ ...p, app, label: labelOf(app) }] : [];
    }),
  );
  /** Seulement les niveaux qui ont quelque chose, le plus grave d'abord. */
  protected readonly levels = computed(() =>
    LEVELS.map((l) => ({ ...l, rows: this.rows().filter((p) => p.weight === l.weight) })).filter((l) => l.rows.length),
  );
}
