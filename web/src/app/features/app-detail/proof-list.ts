import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { AppView } from '@contract';
import { DashboardStore } from '../../core/state/dashboard-store';
import { formatDay } from '../../core/reading/format';
import { ConfirmDialog } from '../../shared/confirm-dialog';

/** Ce qui a été fait, avec la date et la note : la preuve qu'on s'en occupe. */
@Component({
  selector: 'app-proof-list',
  imports: [ConfirmDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (proofs().length) {
      <h2 id="proofs">Déjà fait</h2>
      <ul class="panel log" aria-labelledby="proofs">
        @for (p of proofs(); track p.id) {
          <li>
            <span class="stack">
              <strong>{{ p.title }}</strong>
              <small>{{ p.text }}</small>
            </span>
            <button type="button" class="button" (click)="ask.open()">
              Retirer<span class="sr-only"> {{ p.text }}</span>
            </button>
            <app-confirm-dialog
              #ask
              [question]="'Retirer cette preuve : ' + p.title + ' ?'"
              effect="Elle disparaîtra aussi du bilan du mois. À faire seulement si elle a été cochée par erreur."
              action="Retirer la preuve"
              (confirmed)="remove(p.id)"
            />
          </li>
        }
      </ul>
    }
    @if (failure()) {
      <p role="alert">{{ failure() }}</p>
    }
  `,
  host: { class: 'proofs' },
})
export class ProofList {
  private readonly store = inject(DashboardStore);
  readonly app = input.required<AppView>();
  protected readonly failure = signal('');
  protected readonly proofs = computed(() =>
    this.app().proofs.map((p) => ({
      id: p.id,
      title: p.title,
      text: [`Fait le ${formatDay(p.at, this.store.now())}`, p.note].filter(Boolean).join(' : '),
    })),
  );

  protected async remove(id: number): Promise<void> {
    this.failure.set('');
    try {
      await this.store.removeProof(this.app().id, id);
    } catch {
      this.failure.set('La preuve n’a pas été retirée. Réessaie dans un instant.');
    }
  }
}
