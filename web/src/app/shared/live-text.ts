import { ChangeDetectionStrategy, Component, input, linkedSignal } from '@angular/core';

/** Un texte qui change sous tes yeux : le nouveau monte à sa place. Rien ne bouge au premier affichage. */
@Component({
  selector: 'app-live-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'live-text' },
  template: `<span [class.changed]="changes() > 0" [class.again]="changes() % 2 === 0">{{ text() }}</span>`,
})
export class LiveText {
  readonly text = input.required<string>();
  protected readonly changes = linkedSignal<string, number>({
    source: this.text,
    computation: (_, previous) => (previous ? previous.value + 1 : 0),
  });
}
