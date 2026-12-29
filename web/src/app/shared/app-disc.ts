import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Color, IconName } from '@contract';
import { Icon } from './icon';

/** La pastille d'une appli : sa couleur et son icône. */
@Component({
  selector: 'app-disc',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': '"disc tint-" + app().color' },
  template: `<app-icon [name]="app().icon" />`,
})
export class AppDisc {
  readonly app = input.required<{ color: Color; icon: IconName }>();
}
