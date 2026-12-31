import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import type { Point } from '@contract';
import { begunAt, cluesOf } from '../../core/guide/clues';
import { walk, type Passed } from '../../core/guide/guide';
import { playbookOf, type Step } from '../../core/guide/playbooks';
import { labelOf } from '../../core/reading/env';
import { formatWhen } from '../../core/reading/format';
import { fixLinkOf } from '../../core/reading/links';
import { Action } from '../../core/state/action';
import { DashboardStore } from '../../core/state/dashboard-store';
import { ActionButton } from '../../shared/action-button';
import { AppDisc } from '../../shared/app-disc';
import { Command } from '../../shared/command';
import { EnvTag } from '../../shared/env-tag';
import { Icon } from '../../shared/icon';
import { StatusLine } from '../../shared/status-line';

/** Un problème, de « que se passe-t-il ? » à « c'est réglé ». Vigie montre et guide ; c'est toi qui agis. */
@Component({
  selector: 'app-guide',
  imports: [ActionButton, AppDisc, Command, EnvTag, Icon, NgTemplateOutlet, RouterLink, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'tint()' },
  templateUrl: './guide.html',
})
export class Guide {
  private readonly store = inject(DashboardStore);
  /** Lus dans l'adresse : /applis/:id/:rubric/regler?voir=clé */
  readonly id = input.required<string>();
  readonly rubric = input.required<string>();
  readonly voir = input<string>();

  protected readonly app = computed(() => this.store.app(this.id()));
  protected readonly tint = computed(() => {
    const app = this.app();
    return app ? `tinted tint-${app.color} ${app.env}` : '';
  });
  protected readonly name = computed(() => {
    const app = this.app();
    return app ? labelOf(app) : '';
  });
  private readonly item = computed(() => `${this.rubric()}/${this.voir() ?? ''}`);
  private readonly live = computed(() => this.app()?.points.find((p) => p.rubric === this.rubric() && p.key === this.voir()));
  /** Réglé, le point disparaît : la page garde ce qu'elle en savait, pour le dire et noter ce qui a marché. */
  protected readonly point = linkedSignal<{ of: string; live: Point | undefined }, Point | undefined>({
    source: () => ({ of: `${this.id()} ${this.item()}`, live: this.live() }),
    computation: ({ of, live }, before) => live ?? (before?.source.of === of ? before.value : undefined),
  });
  /** Des données qui ne se chargent plus, ou une appli muette, ne prouvent pas que c'est réglé. */
  protected readonly solved = computed(() => !!this.point() && !this.live() && !this.store.error() && this.app()?.status !== 'silent');

  protected readonly begun = computed(() => {
    const [app, point] = [this.app(), this.point()];
    const at = app && point && this.live() ? begunAt(app, point) : null;
    return at ? `Depuis : ${formatWhen(at, this.store.now()).toLowerCase()}` : '';
  });
  private readonly before = computed(() => {
    const [app, point] = [this.app(), this.point()];
    return app && point ? cluesOf(app, point, this.store.apps(), this.store.now()) : [];
  });
  protected readonly clues = computed(() => this.before().map((c) => ({ text: c.text, when: formatWhen(c.at, this.store.now()) })));
  protected readonly notes = computed(() =>
    (this.app()?.notes ?? [])
      .filter((n) => n.item === this.item())
      .map((n) => ({ id: n.id, text: n.text, when: formatWhen(n.at, this.store.now()) })),
  );

  /** Tes réponses, oubliées en changeant de problème. */
  private readonly answers = linkedSignal<string, ReadonlyMap<string, boolean>>({ source: this.item, computation: () => new Map() });
  protected readonly way = computed(() => {
    const [app, point] = [this.app(), this.point()];
    if (!app || !point) return { passed: [], step: null, advice: null };
    const context = { app, point, clues: this.before(), fix: fixLinkOf(app, point.rubric), now: this.store.now() };
    return walk(playbookOf(context), this.answers());
  });

  /** Un serveur suivi par le script : il n'écoute pas les demandes de nouvelles. */
  protected readonly server = computed(() => !!this.app()?.report?.checks?.some((c) => c.id === 'uptime'));
  protected readonly checking = new Action();
  private readonly askedAt = signal(0);
  protected readonly verdict = computed(() => {
    const app = this.app();
    const asked = this.askedAt();
    if (this.checking.step() === 'busy') return 'Réponse en moins d’une minute.';
    if (this.checking.step() === 'failed' || this.store.asked()?.step === 'failed')
      return 'La demande n’est pas partie. Réessaie dans un instant.';
    if (!asked || !app) return 'Quand tu penses avoir fini, demande à Vigie de regarder à nouveau.';
    const news = [this.voir() === 'probe' || this.voir()?.startsWith('place:') ? null : app.reportAt, app.probe?.at].find(Boolean);
    return news && Date.parse(news) >= asked
      ? 'Le problème est toujours là.'
      : 'Pas encore de nouvelles. Vigie regardera au prochain rapport.';
  });

  protected readonly note = linkedSignal({ source: this.item, computation: () => '' });
  protected readonly saving = new Action();
  protected readonly failure = signal('');

  constructor() {
    const title = inject(Title);
    effect(() => {
      title.setTitle(`${this.point()?.title ?? 'Rien à régler'}, Vigie`);
    });
  }

  protected answer(step: Step, yes: boolean): void {
    this.answers.update((all) => new Map(all).set(step.question, yes));
  }

  /** Revient à cette question. Si Vigie y avait répondu, l'autre réponse est la seule qui change quelque chose. */
  protected correct({ step, answer, because }: Passed): void {
    this.answers.update((all) => {
      const next = new Map(all);
      if (because) next.set(step.question, !answer);
      else next.delete(step.question);
      return next;
    });
  }

  protected check(): void {
    if (this.checking.step() === 'busy') return;
    this.askedAt.set(this.store.clock());
    void this.checking.run(async () => {
      if (!(await this.store.askNews())) throw new Error('Demande non partie');
    });
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const text = this.note().trim();
    this.failure.set('');
    if (!text) return;
    if (await this.saving.run(() => this.store.addNote(this.id(), this.item(), text))) this.note.set('');
    else this.failure.set('Rien n’est enregistré. La note ne doit contenir aucune donnée personnelle.');
  }

  protected async forget(id: number): Promise<void> {
    this.failure.set('');
    try {
      await this.store.removeNote(this.id(), id);
    } catch {
      this.failure.set('La note n’a pas été retirée. Réessaie dans un instant.');
    }
  }
}
