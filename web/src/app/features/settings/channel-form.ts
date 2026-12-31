import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import type { ChannelSetup, Connection } from '@contract';
import { firstValueFrom } from 'rxjs';
import { Action } from '../../core/state/action';
import { ActionButton } from '../../shared/action-button';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { Fold } from '../../shared/fold';
import { Icon } from '../../shared/icon';
import { StatusLine } from '../../shared/status-line';

/** Pendant qu'on appuie sur « Démarrer » ailleurs : un regard toutes les 3 secondes, 5 minutes au plus. */
const EVERY = 3000;
const LOOKS = 100;

const STATES = {
  here: { tone: 'good', text: 'Réglé' },
  server: { tone: 'good', text: 'Réglé chez l’hébergeur' },
  broken: { tone: 'bad', text: 'Illisible, à refaire' },
  none: { tone: 'none', text: 'Pas réglé' },
} as const;

/** Un canal : son état, et de quoi le régler. Ce qu'il faut saisir est décrit par le serveur. */
@Component({
  selector: 'app-channel-form',
  imports: [ActionButton, ConfirmDialog, Fold, FormField, Icon, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'channel' },
  template: `
    <div class="channel-head">
      <h3>{{ setup().name }}</h3>
      <app-status-line [tone]="state().tone" [text]="state().text" />
      <button type="button" class="button" [attr.aria-expanded]="open()" (click)="toggle()">
        {{ open() ? 'Fermer' : setup().set ? 'Changer' : 'Régler' }}<span class="sr-only"> {{ setup().name }}</span>
      </button>
    </div>
    <app-fold [open]="open()">
      <form class="form" novalidate (submit)="send($event)">
        <p>{{ setup().help }}</p>
        @if (setup().link; as link) {
          <a class="button start" [href]="link.url" target="_blank" rel="noreferrer"
            ><app-icon name="open" />{{ link.label }}<span class="sr-only"> (nouvel onglet)</span></a
          >
        }
        @for (f of setup().fields; track f.name) {
          <div>
            <label [for]="f.name">{{ f.label }}</label>
            <input
              [id]="f.name"
              type="text"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              [placeholder]="f.placeholder"
              [formField]="fields[f.name]!"
            />
          </div>
        }
        @if (waiting(); as address) {
          <div class="waiting" role="status">
            <p>Dernière étape : ouvre ton robot et appuie sur « Démarrer ». Vigie le verra toute seule.</p>
            <a class="button primary start" [href]="address" target="_blank" rel="noreferrer"
              ><app-icon name="send" />Ouvrir mon robot<span class="sr-only"> (nouvel onglet)</span></a
            >
          </div>
        } @else {
          <div class="actions">
            <app-action-button
              type="submit"
              label="Brancher"
              busy="Vérification…"
              done="Branché"
              icon="check"
              [primary]="true"
              [state]="sending.step()"
            />
            @if (setup().set === 'here' || setup().set === 'broken') {
              <button type="button" class="button" (click)="confirm.open()">Retirer</button>
            }
          </div>
        }
        @if (problem()) {
          <p class="error" role="alert">{{ problem() }}</p>
        }
      </form>
    </app-fold>
    <app-confirm-dialog
      #confirm
      [question]="'Retirer ' + setup().name + ' ?'"
      effect="Vigie oublie ce réglage. Tu pourras le refaire quand tu veux."
      action="Retirer"
      (confirmed)="remove()"
    />
  `,
})
export class ChannelForm {
  private readonly http = inject(HttpClient);
  readonly setup = input.required<ChannelSetup>();
  /** Le réglage a changé : la liste est à relire. */
  readonly changed = output();

  protected readonly state = computed(() => STATES[this.setup().set ?? 'none']);
  protected readonly open = signal(false);
  /** Adresse à ouvrir pour finir, tant qu'on attend. */
  protected readonly waiting = signal('');
  protected readonly problem = signal('');
  protected readonly sending = new Action();
  private readonly id = computed(() => this.setup().id);
  /** Vidé une fois réglé : une valeur enregistrée ne revient jamais à l'écran. */
  private readonly model = linkedSignal<string, Record<string, string>>({
    source: this.id,
    computation: () => untracked(() => this.empty()),
  });
  protected readonly fields = form(this.model);
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Change à chaque demande ou fermeture : une réponse d'une demande précédente ne compte plus. */
  private turn = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stop();
    });
  }

  private empty(): Record<string, string> {
    return Object.fromEntries(this.setup().fields.map((f) => [f.name, '']));
  }

  private stop(): void {
    this.turn++;
    clearTimeout(this.timer);
    this.waiting.set('');
  }

  protected toggle(): void {
    this.stop();
    this.problem.set('');
    this.open.update((o) => !o);
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.sending.step() === 'busy' || this.waiting()) return;
    this.stop();
    this.problem.set('');
    const turn = this.turn;
    await this.sending.run(() => this.ask(turn, LOOKS));
  }

  private async ask(turn: number, left: number): Promise<void> {
    let connection: Connection;
    try {
      connection = await firstValueFrom(this.http.put<Connection>(`/api/notifications/${this.id()}`, this.model()));
    } catch (e) {
      if (turn !== this.turn) return;
      const why = e instanceof HttpErrorResponse ? (e.error as { error?: string } | null)?.error : undefined;
      // Une coupure pendant l'attente n'arrête pas tout : sur un téléphone, on vient de changer d'appli.
      if (!why && this.waiting() && left > 0) {
        this.later(turn, left);
        return;
      }
      this.stop();
      this.problem.set(why ?? 'Vigie n’a pas pu vérifier. Réessaie.');
      throw e;
    }
    if (turn !== this.turn) return;
    if (connection.done) {
      this.stop();
      this.model.set(this.empty());
      this.open.set(false);
      this.changed.emit();
    } else if (left > 0) {
      this.waiting.set(connection.open);
      this.later(turn, left);
    } else {
      this.stop();
      this.problem.set('Vigie n’a pas vu « Démarrer ». Recommence quand tu veux.');
    }
  }

  private later(turn: number, left: number): void {
    this.timer = setTimeout(() => {
      this.ask(turn, left - 1).catch(() => undefined);
    }, EVERY);
  }

  protected async remove(): Promise<void> {
    try {
      await firstValueFrom(this.http.delete(`/api/notifications/${this.id()}`));
      this.stop();
      this.problem.set('');
      this.open.set(false);
      this.changed.emit();
    } catch {
      this.problem.set('Le réglage n’a pas pu être retiré. Réessaie.');
    }
  }
}
