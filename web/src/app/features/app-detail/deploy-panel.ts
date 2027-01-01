import { HttpErrorResponse } from '@angular/common/http';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { form, FormField, pattern, maxLength, required, submit, validate } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import type { AppView, DeployAccess } from '@contract';
import { deploySteps, printsIn, SECRET, windowLines } from '../../core/reading/deploys';
import { formatWhen } from '../../core/reading/format';
import { Action } from '../../core/state/action';
import { DashboardStore } from '../../core/state/dashboard-store';
import { ActionButton } from '../../shared/action-button';
import { Command } from '../../shared/command';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { Icon } from '../../shared/icon';
import { StatusLine } from '../../shared/status-line';
import { DeployCommands } from './deploy-commands';

interface Draft {
  name: string;
  prints: string;
}

/** Les déploiements d'un serveur : ce qu'il reste à régler, qui peut en annoncer, et les derniers. */
@Component({
  selector: 'app-deploy-panel',
  imports: [ActionButton, Command, ConfirmDialog, DeployCommands, FormField, Icon, RouterLink, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './deploy-panel.html',
})
export class DeployPanel {
  private readonly store = inject(DashboardStore);
  readonly app = input.required<AppView>();
  protected readonly secret = SECRET;

  private readonly appId = computed(() => this.app().id);
  protected readonly steps = computed(() => deploySteps(this.app(), this.store.now()));
  protected readonly left = computed(() => this.steps().some((s) => !s.done));
  protected readonly windows = computed(() => windowLines(this.app(), this.store.now()));
  /** Les accès qui ont annoncé un des derniers déploiements. */
  protected readonly used = computed(() => new Set(this.app().deploys.windows.map((w) => w.accessId)));
  protected readonly when = (iso: string) => formatWhen(iso, this.store.now());

  /** Le jeton qui vient d'être créé, oublié dès qu'on passe à une autre appli. */
  protected readonly fresh = linkedSignal<string, { id: number; name: string; token: string } | null>({
    source: this.appId,
    computation: () => null,
  });
  protected readonly editingId = linkedSignal<string, number | null>({ source: this.appId, computation: () => null });
  protected readonly editing = computed(() => this.app().deploys.accesses.find((a) => a.id === this.editingId()) ?? null);
  protected readonly model = linkedSignal<string, Draft>({
    // Une actualisation ne doit pas effacer la saisie en cours.
    source: () => `${this.appId()} ${this.editing()?.id ?? ''}`,
    computation: () => untracked(() => this.initial()),
  });
  protected readonly fields = form(this.model, (r) => {
    required(r.name, { message: 'Donne un nom, par exemple celui de l’appli.' });
    maxLength(r.name, 40, { message: '40 caractères au plus.' });
    pattern(r.name, /^\s*[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u, {
      message: 'Seulement des lettres, des chiffres, des espaces, des points et des tirets.',
    });
    validate(r.prints, ({ value }) => {
      const n = printsIn(value()).length;
      if (n > 5) return { kind: 'prints', message: '5 clés au plus.' };
      return n ? undefined : { kind: 'prints', message: 'Colle l’empreinte : « SHA256: » suivi de 43 caractères.' };
    });
  });
  protected readonly sending = new Action();
  /** Ce qui a raté sur un accès, et ce que le formulaire s'est vu refuser : chacun se dit à sa place. */
  protected readonly failure = signal('');
  protected readonly refused = signal('');

  private readonly notice = viewChild<ElementRef<HTMLElement>>('token');

  constructor() {
    // Le formulaire est en bas, le jeton en haut, et il ne se montre qu'une fois : on y va.
    afterRenderEffect(() => {
      if (!this.fresh()) return;
      const notice = this.notice()?.nativeElement;
      notice?.focus({ preventScroll: true });
      notice?.scrollIntoView({ block: 'center' });
    });
  }

  private initial(): Draft {
    const a = this.editing();
    return a ? { name: a.name, prints: a.prints.join('\n') } : { name: '', prints: '' };
  }

  protected edit(access: DeployAccess): void {
    this.editingId.set(access.id);
    this.fields.name().focusBoundControl();
  }

  protected async renew(access: DeployAccess): Promise<void> {
    await this.try(async () => {
      const { token } = await this.store.renewDeploy(this.appId(), access.id);
      this.fresh.set({ id: access.id, name: access.name, token });
    });
  }

  protected async remove(access: DeployAccess): Promise<void> {
    await this.try(async () => {
      await this.store.removeDeploy(this.appId(), access.id);
      if (this.fresh()?.id === access.id) this.fresh.set(null);
    });
  }

  private async try(work: () => Promise<void>): Promise<void> {
    this.failure.set('');
    try {
      await work();
    } catch {
      this.failure.set('L’action n’a pas abouti. Réessaie dans un instant.');
    }
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    this.refused.set('');
    const result = { kept: false };
    const kept = await this.sending.run(async () => {
      await submit(this.fields, async () => {
        const draft = this.model();
        const input = { name: draft.name.trim(), prints: printsIn(draft.prints) };
        const known = this.editing();
        try {
          if (known) await this.store.updateDeploy(this.appId(), known.id, input);
          else this.fresh.set({ name: input.name, ...(await this.store.addDeploy(this.appId(), input)) });
          result.kept = true;
        } catch (e) {
          const why = e instanceof HttpErrorResponse && e.status < 500 ? (e.error as { error?: string } | null)?.error : undefined;
          this.refused.set(`Rien n’est enregistré. ${why ?? 'Réessaie dans un instant.'}`);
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
