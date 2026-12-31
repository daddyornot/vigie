import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Action } from '../core/state/action';
import { ActionButton } from './action-button';

/** Une commande à lancer soi-même. Vigie la montre et la copie, jamais plus. */
@Component({
  selector: 'app-command',
  imports: [ActionButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <code>{{ text() }}</code>
    <app-action-button
      icon="copy"
      done="Copié"
      busy="Copie…"
      [label]="'Copier : ' + text()"
      [compact]="true"
      [state]="copying.step()"
      (click)="copy()"
    />
  `,
})
export class Command {
  readonly text = input.required<string>();
  protected readonly copying = new Action();

  protected copy(): void {
    void this.copying.run(() => navigator.clipboard.writeText(this.text()));
  }
}
