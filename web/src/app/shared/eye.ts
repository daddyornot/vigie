import { ChangeDetectionStrategy, Component, input, linkedSignal } from '@angular/core';

export type Look = 'calm' | 'points' | 'alarm' | 'waiting' | 'unsure' | 'scan';

/**
 * L'œil de Vigie. Il redit en image ce que le titre dit en mots, jamais autre chose :
 * calm, il veille ; points, il regarde la liste ; alarm, grand ouvert ; waiting, à demi ouvert ; unsure, fermé ; scan, il cherche.
 */
@Component({
  selector: 'app-eye',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': '"eye " + look()', 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 48 32" [class.blink-a]="blinks() % 2 === 1" [class.blink-b]="blinks() > 0 && blinks() % 2 === 0">
      <path class="lids" d="M2 16C8 6 15 1.500 24 1.500S40 6 46 16C40 26 33 30.500 24 30.500S8 26 2 16z" />
      <circle class="pupil" cx="24" cy="16" r="6.500" />
      <path class="shut" d="M4 15C16 23 32 23 44 15" />
    </svg>
  `,
})
export class Eye {
  readonly look = input.required<Look>();
  /** Cligne une fois quand cette valeur change : des nouvelles viennent d'arriver. */
  readonly beat = input<unknown>();
  protected readonly blinks = linkedSignal<unknown, number>({
    source: this.beat,
    computation: (_, previous) => (previous ? previous.value + 1 : 0),
  });
}
