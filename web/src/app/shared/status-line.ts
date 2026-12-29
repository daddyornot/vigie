import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from './icon';
import { LiveText } from './live-text';

/** Un état : toujours une icône et des mots, jamais la couleur seule. */
@Component({
  selector: 'app-status-line',
  imports: [Icon, LiveText],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'status', '[class.bad]': 'tone() === "bad"', '[class.good]': 'tone() === "good"' },
  template: `
    @if (tone() !== 'none') {
      <app-icon [name]="tone() === 'bad' ? 'alert' : 'check'" />
    }
    <app-live-text [text]="text()" />
  `,
})
export class StatusLine {
  readonly tone = input.required<'good' | 'bad' | 'none'>();
  readonly text = input.required<string>();
}
