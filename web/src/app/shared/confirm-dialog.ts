import { ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';

@Component({
  selector: 'app-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog class="dialog" aria-labelledby="confirm-title">
      <h2 id="confirm-title">{{ question() }}</h2>
      <p>{{ effect() }}</p>
      <div class="actions">
        <button type="button" class="button primary" (click)="accept()">{{ action() }}</button>
        <button type="button" class="button" (click)="dialog.close()">Annuler</button>
      </div>
    </dialog>
  `,
})
export class ConfirmDialog {
  readonly question = input.required<string>();
  readonly effect = input.required<string>();
  readonly action = input.required<string>();
  readonly confirmed = output();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(): void {
    this.dialog().nativeElement.showModal();
  }

  protected accept(): void {
    this.dialog().nativeElement.close();
    this.confirmed.emit();
  }
}
