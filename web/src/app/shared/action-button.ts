import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Step } from '../core/state/action';
import { Icon, type Glyph } from './icon';

/**
 * Un bouton qui dit où en est son action, par une image et des mots. Son icône devient un cercle qui tourne, puis se ferme
 * sur une coche ou une croix. Sa largeur ne bouge pas. L'état vient d'une `Action` ; le clic s'écoute avec (click).
 */
@Component({
  selector: 'app-action-button',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': '"action-button " + state()', '[class.compact]': 'compact()' },
  template: `
    <button
      [type]="type()"
      class="button"
      [class.primary]="primary()"
      [disabled]="disabled()"
      [attr.aria-disabled]="state() === 'busy' || null"
    >
      <span class="mark">
        <app-icon [name]="icon()" />
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle class="turn" cx="12" cy="12" r="10" pathLength="100" />
          <path class="tick" pathLength="100" d="M7.300 12.400l3.200 3.200 6.200-6.800" />
          <path class="cross" pathLength="100" d="M8.500 8.500l7 7M15.500 8.500l-7 7" />
        </svg>
      </span>
      <span class="states" [class.sr-only]="compact()">
        <span [class.shown]="state() === 'idle'" [class.past]="state() !== 'idle'">{{ label() }}</span>
        <span [class.shown]="state() === 'busy'" [class.past]="state() === 'done' || state() === 'failed'">{{ busy() }}</span>
        <span [class.shown]="state() === 'done'">{{ done() }}</span>
        <span [class.shown]="state() === 'failed'">{{ failed() }}</span>
      </span>
    </button>
  `,
})
export class ActionButton {
  readonly label = input.required<string>();
  readonly icon = input.required<Glyph>();
  readonly state = input.required<Step>();
  readonly busy = input('En cours…');
  readonly done = input('C’est fait');
  readonly failed = input('Échec');
  readonly primary = input(false);
  /** Une icône seule à l'écran ; les mots restent pour les lecteurs d'écran. */
  readonly compact = input(false);
  readonly disabled = input(false);
  readonly type = input<'button' | 'submit'>('button');
}
