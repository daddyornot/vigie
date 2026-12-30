import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatNumber } from '../../core/format';
import type { Item } from '../../core/rubrics';
import { StatusLine } from '../../shared/status-line';

@Component({
  selector: 'app-item-sheet',
  imports: [RouterLink, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel sheet" aria-labelledby="sheet-title">
      <a class="button close" routerLink="." [queryParams]="{}">Fermer</a>
      <h2 id="sheet-title">{{ item().title }}</h2>
      @if (item().state; as s) {
        <app-status-line [tone]="s.tone" [text]="s.text" [icon]="s.icon" />
      } @else if (item().sub) {
        <app-status-line [tone]="item().bad ? 'bad' : 'none'" [text]="item().sub" />
      }
      @if (item().about) {
        <p>{{ item().about }}</p>
      }
      @if (item().message && (item().state || item().message !== item().sub)) {
        <p>{{ item().message }}</p>
      }
      @for (g of item().gauges ?? []; track g.label) {
        <div class="gauge" [class.over]="g.used > g.max">
          <p>
            <span>{{ g.label }}</span><span>{{ g.text ?? number(g.used) + ' sur ' + number(g.max) }}</span>
          </p>
          <div class="track" aria-hidden="true"><i [style.width.%]="g.max ? (g.used / g.max) * 100 : 0"></i></div>
        </div>
      }
      <dl class="facts">
        @for (f of item().facts; track f.label) {
          <div>
            <dt>{{ f.label }}</dt>
            <dd>{{ f.value }}</dd>
          </div>
        }
      </dl>
      @if (item().trend) {
        <a class="text-link start" [routerLink]="['/applis', app(), 'metrics']">Voir l’évolution</a>
      }
      @if (item().history; as h) {
        <h3>{{ h.title }}</h3>
        <ul class="runs">
          @for (r of h.rows; track $index) {
            <li>
              <app-status-line [tone]="r.tone" [text]="r.state" />
              <span>{{ r.when }}</span>
              <span>{{ r.duration }}</span>
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class ItemSheet {
  readonly item = input.required<Item>();
  /** Identifiant de l'appli. */
  readonly app = input.required<string>();
  protected readonly number = formatNumber;
}
