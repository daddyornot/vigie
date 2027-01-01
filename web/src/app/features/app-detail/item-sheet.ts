import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Rubric } from '@contract';
import { formatNumber } from '../../core/reading/format';
import type { Link } from '../../core/reading/links';
import type { Item } from '../../core/reading/rubrics';
import { Command } from '../../shared/command';
import { Icon } from '../../shared/icon';
import { StatusLine } from '../../shared/status-line';

@Component({
  selector: 'app-item-sheet',
  imports: [Command, Icon, RouterLink, StatusLine],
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
      @if (item().key === 'check:reboot') {
        <a class="button primary start" [routerLink]="['/applis', app(), 'redemarrage']">Voir quoi faire</a>
      } @else if (item().bad) {
        <a class="button primary start" [routerLink]="['/applis', app(), rubric(), 'regler']" [queryParams]="{ voir: item().key }"
          >Comprendre et régler</a
        >
      }
      @if (item().open ?? fix(); as l) {
        <a class="button start" [href]="l.url" target="_blank" rel="noreferrer"
          ><app-icon name="open" />Ouvrir : {{ l.name }}<span class="sr-only"> (nouvel onglet)</span></a
        >
      }
      @if (item().commands; as commands) {
        <h3>À lancer sur le serveur</h3>
        <p class="muted">Rien ne s’installe si le fichier reçu n’est pas exactement celui publié. La seconde commande vérifie.</p>
        @for (c of commands; track c) {
          <app-command [text]="c" />
        }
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
  readonly rubric = input.required<Rubric>();
  /** Où agir, dans l'appli. */
  readonly fix = input<Link | null>(null);
  protected readonly number = formatNumber;
}
