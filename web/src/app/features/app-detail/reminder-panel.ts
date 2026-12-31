import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal, untracked } from '@angular/core';
import { form, FormField, maxLength, pattern, required, submit } from '@angular/forms/signals';
import type { AppView, ReminderView } from '@contract';
import { Action } from '../../core/state/action';
import { DashboardStore } from '../../core/state/dashboard-store';
import { IDEAS, RHYTHMS, rhythmName } from '../../core/reading/reminders';
import { ActionButton } from '../../shared/action-button';
import { ProofList } from './proof-list';
import { ReminderRow } from './reminder-row';

/** Le rythme en texte : c'est ce que rend un bouton radio. */
interface Draft {
  title: string;
  everyMonths: string;
  dueOn: string;
}

/** Les rappels d'une appli, et de quoi en ajouter ou en changer un. */
@Component({
  selector: 'app-reminder-panel',
  imports: [ActionButton, FormField, ProofList, ReminderRow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reminder-panel.html',
})
export class ReminderPanel {
  private readonly store = inject(DashboardStore);
  readonly app = input.required<AppView>();

  protected readonly rhythms = RHYTHMS.map((m) => ({ value: String(m), name: rhythmName(m) }));
  private readonly appId = computed(() => this.app().id);
  protected readonly editingId = linkedSignal<string, number | null>({ source: this.appId, computation: () => null });
  /** Le rappel en cours de modification. Sans lui, ou s'il vient d'être retiré, le formulaire en ajoute un. */
  protected readonly editing = computed(() => this.app().reminders.find((r) => r.id === this.editingId()) ?? null);
  protected readonly model = linkedSignal<string, Draft>({
    // Une actualisation ne doit pas effacer la saisie en cours.
    source: () => `${this.appId()} ${this.editing()?.id ?? ''}`,
    computation: () => untracked(() => this.initial()),
  });
  protected readonly fields = form(this.model, (r) => {
    required(r.title, { message: 'Dis ce qu’il faut faire.' });
    pattern(r.title, /\S/, { message: 'Dis ce qu’il faut faire.' });
    maxLength(r.title, 80, { message: '80 caractères au plus.' });
    required(r.dueOn, { message: 'Choisis une date.' });
  });
  protected readonly ideas = computed(() => IDEAS.filter((i) => !this.app().reminders.some((r) => r.title === i.title)));
  protected readonly sending = new Action();
  protected readonly failure = signal('');

  private initial(): Draft {
    const r = this.editing();
    if (r) return { title: r.title, everyMonths: String(r.everyMonths), dueOn: r.dueOn };
    return { title: '', everyMonths: '12', dueOn: new Date(this.store.now() + 30 * 86_400_000).toISOString().slice(0, 10) };
  }

  /** Le formulaire est sous la liste : on y va. */
  protected edit(reminder: ReminderView): void {
    this.editingId.set(reminder.id);
    this.fields.title().focusBoundControl();
  }

  protected use(idea: (typeof IDEAS)[number]): void {
    this.model.update((m) => ({ ...m, title: idea.title, everyMonths: String(idea.everyMonths) }));
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    this.failure.set('');
    const result = { kept: false };
    const kept = await this.sending.run(async () => {
      await submit(this.fields, async () => {
        const { title, everyMonths, dueOn } = this.model();
        const input = { title: title.trim(), everyMonths: Number(everyMonths), dueOn };
        const known = this.editing();
        try {
          await (known ? this.store.updateReminder(this.appId(), known.id, input) : this.store.addReminder(this.appId(), input));
          result.kept = true;
        } catch (e) {
          // Le serveur explique ce qu'il refuse. Sans réponse de sa part, la saisie n'y est pour rien.
          const why = e instanceof HttpErrorResponse && e.status < 500 ? (e.error as { error?: string } | null)?.error : undefined;
          this.failure.set(`Rien n’est enregistré. ${why ?? 'Réessaie dans un instant.'}`);
        }
      });
      if (!result.kept) throw new Error('Rien n’est enregistré');
    });
    if (!kept) {
      this.fields().errorSummary()[0]?.fieldTree().focusBoundControl();
      return;
    }
    this.editingId.set(null);
    this.fields().reset(this.initial());
  }
}
