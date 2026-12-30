import { ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';

/** « C'est fait », avec de quoi noter ce qui a été constaté. Entrée suffit : la note est facultative. */
@Component({
  selector: 'app-proof-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog class="dialog" [attr.aria-label]="'C’est fait : ' + title()">
      <h2>{{ title() }}</h2>
      <form class="form" (submit)="accept($event)">
        <div>
          <label [for]="field">Une précision ? (facultatif)</label>
          <input #note type="text" maxlength="200" autocomplete="off" placeholder="4 minutes, rien de perdu" [id]="field" />
          <p class="muted">Gardée avec la date, et reprise dans le bilan du mois. Aucune donnée personnelle.</p>
        </div>
        <div class="actions">
          <button type="submit" class="button primary">C’est fait</button>
          <button type="button" class="button" (click)="dialog.close()">Annuler</button>
        </div>
      </form>
    </dialog>
  `,
})
export class ProofDialog {
  private static count = 0;
  protected readonly field = `proof-note-${String(ProofDialog.count++)}`;
  readonly title = input.required<string>();
  /** La note, ou `null`. */
  readonly done = output<string | null>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly note = viewChild.required<ElementRef<HTMLInputElement>>('note');

  /** Après un refus, la note reste à corriger. */
  open(): void {
    this.dialog().nativeElement.showModal();
  }

  clear(): void {
    this.note().nativeElement.value = '';
  }

  protected accept(event: Event): void {
    event.preventDefault();
    this.dialog().nativeElement.close();
    this.done.emit(this.note().nativeElement.value.trim() || null);
  }
}
