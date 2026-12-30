import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon, type Glyph } from './icon';
import { LiveText } from './live-text';

/** Un état : toujours une icône et des mots, jamais la couleur seule. */
@Component({
  selector: 'app-status-line',
  imports: [Icon, LiveText],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'status', '[class.bad]': 'tone() === "bad"', '[class.good]': 'tone() === "good"' },
  template: `
    @if (glyph(); as g) {
      <app-icon [name]="g" />
    }
    <app-live-text [text]="text()" />
  `,
})
export class StatusLine {
  readonly tone = input.required<'good' | 'bad' | 'none'>();
  readonly text = input.required<string>();
  /** Remplace l'icône du ton. */
  readonly icon = input<Glyph>();
  protected readonly glyph = computed(() => this.icon() ?? ({ bad: 'alert', good: 'check', none: null } as const)[this.tone()]);
}
