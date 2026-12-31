import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import type { AppView, ReminderView } from '@contract';
import { ProofDialog } from './proof-dialog';
import { Action } from '../../core/state/action';
import { DashboardStore } from '../../core/state/dashboard-store';
import { formatDay } from '../../core/reading/format';
import { noonOf, rhythmName } from '../../core/reading/reminders';
import { ActionButton } from '../../shared/action-button';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { StatusLine } from '../../shared/status-line';

/** Un rappel : quand il revient, et de quoi dire que c'est fait. */
@Component({
  selector: 'app-reminder-row',
  imports: [ActionButton, ConfirmDialog, ProofDialog, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'reminder' },
  template: `
    <span class="stack">
      <strong>{{ reminder().title }}</strong>
      @if (due(); as why) {
        <app-status-line tone="bad" [text]="why" />
      }
      <small>{{ when() }}</small>
      <small>{{ last() }}</small>
    </span>
    <span class="actions">
      <app-action-button
        icon="check"
        label="C’est fait"
        done="Noté"
        [primary]="!!due()"
        [state]="finishing.step()"
        (click)="proof.open()"
      />
      @if (due()) {
        <app-action-button icon="jobs" label="Dans une semaine" done="Repoussé" [state]="delaying.step()" (click)="delay()" />
      }
      <button type="button" class="button" (click)="edit.emit()">
        Modifier<span class="sr-only"> {{ reminder().title }}</span>
      </button>
      <button type="button" class="button" (click)="ask.open()">
        Retirer<span class="sr-only"> {{ reminder().title }}</span>
      </button>
    </span>
    @if (failure()) {
      <p role="alert">{{ failure() }}</p>
    }
    <app-proof-dialog #proof [title]="reminder().title" (done)="finish($event, proof)" />
    <app-confirm-dialog
      #ask
      [question]="'Retirer le rappel « ' + reminder().title + ' » ?'"
      effect="Vigie ne te le rappellera plus."
      action="Retirer le rappel"
      (confirmed)="remove()"
    />
  `,
})
export class ReminderRow {
  private readonly store = inject(DashboardStore);
  readonly app = input.required<AppView>();
  readonly reminder = input.required<ReminderView>();
  readonly edit = output();

  protected readonly finishing = new Action();
  protected readonly delaying = new Action();
  protected readonly failure = signal('');
  /** C'est le serveur qui juge l'échéance passée. */
  protected readonly due = computed(() => this.app().points.find((p) => p.key === `reminder:${this.reminder().id}`)?.why ?? '');
  protected readonly when = computed(() => {
    const r = this.reminder();
    return `${rhythmName(r.everyMonths)}, ${this.due() ? 'prévu' : 'prochaine fois'} le ${this.day(noonOf(r))}`;
  });
  protected readonly last = computed(() => {
    const { doneAt } = this.reminder();
    return doneAt ? `Fait le ${this.day(doneAt)}` : 'Jamais fait depuis son ajout';
  });

  private day(iso: string): string {
    return formatDay(iso, this.store.now());
  }

  protected async finish(note: string | null, dialog: ProofDialog): Promise<void> {
    await this.run(() => this.finishing.run(() => this.store.reminderDone(this.app().id, this.reminder().id, note)));
    if (!this.failure()) dialog.clear();
    else if (note) this.failure.set('Rien n’est enregistré. La note ne doit contenir aucune donnée personnelle.');
  }

  protected delay(): Promise<void> {
    return this.run(() => this.delaying.run(() => this.store.reminderLater(this.app().id, this.reminder().id)));
  }

  protected remove(): Promise<void> {
    return this.run(() =>
      this.store.removeReminder(this.app().id, this.reminder().id).then(
        () => true,
        () => false,
      ),
    );
  }

  private async run(work: () => Promise<boolean>): Promise<void> {
    if (this.finishing.step() === 'busy' || this.delaying.step() === 'busy') return;
    this.failure.set('');
    if (!(await work())) this.failure.set('L’action n’a pas abouti. Réessaie dans un instant.');
  }
}
