import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { copyOf, phaseOf, rescuesOf, situationOf, STATE, stepsOf } from '../../core/guide/reboot';
import { labelOf } from '../../core/reading/env';
import { Action } from '../../core/state/action';
import { DashboardStore } from '../../core/state/dashboard-store';
import { ActionButton } from '../../shared/action-button';
import { AppDisc } from '../../shared/app-disc';
import { Command } from '../../shared/command';
import { EnvTag } from '../../shared/env-tag';
import { Icon } from '../../shared/icon';
import { StatusLine } from '../../shared/status-line';

/** Redémarrer un serveur, du feu vert au retour. Vigie montre, attend et compare ; c'est toi qui redémarres. */
@Component({
  selector: 'app-reboot',
  imports: [ActionButton, AppDisc, Command, EnvTag, Icon, NgTemplateOutlet, RouterLink, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'tint()' },
  templateUrl: './reboot.html',
})
export class Reboot {
  private readonly store = inject(DashboardStore);
  readonly id = input.required<string>();

  protected readonly app = computed(() => this.store.app(this.id()));
  protected readonly tint = computed(() => {
    const app = this.app();
    return app ? `tinted tint-${app.color} ${app.env}` : '';
  });
  protected readonly label = labelOf;
  protected readonly state = STATE;
  protected readonly phase = computed(() => {
    const r = this.app()?.reboot;
    return r ? phaseOf(r) : 'before';
  });
  protected readonly verdict = computed(() => {
    const r = this.app()?.reboot;
    return this.phase() === 'after' ? r?.after?.verdict : r?.verdict;
  });
  protected readonly facts = computed(() => {
    const app = this.app();
    return app ? situationOf(app, this.store.clock()) : [];
  });
  protected readonly steps = computed(() => {
    const app = this.app();
    return app ? stepsOf(app) : [];
  });
  protected readonly rescues = computed(() => {
    const app = this.app();
    return app ? rescuesOf(app) : [];
  });
  /** Déjà ouvert quand c'est le cas vécu : on ne cherche pas au pire moment. */
  protected readonly urgent = computed(() =>
    this.phase() === 'lost' ? 'unreachable' : this.phase() === 'after' && this.verdict()?.state === 'no' ? 'service' : null,
  );
  protected readonly maintenanceOff = computed(() => {
    const app = this.app();
    const state = app?.reboot?.after?.maintenance;
    const command = app?.rebootPlan.commands.maintenanceOff ?? null;
    return state === 'on' || (state === 'unknown' && command) ? { sure: state === 'on', command } : null;
  });
  protected readonly fresh = computed(() => {
    const at = this.app()?.reportAt;
    return at ? `Rapport ${this.store.since(at)}` : 'Aucun rapport reçu';
  });
  protected readonly asking = new Action();
  protected readonly copying = new Action();
  protected readonly failure = signal('');

  constructor() {
    const title = inject(Title);
    effect(() => {
      title.setTitle(`Redémarrage, ${this.app()?.name ?? 'serveur'}, Vigie`);
    });
  }

  protected async ask(on: boolean): Promise<void> {
    this.failure.set('');
    if (!(await this.asking.run(() => this.store.askReboot(this.id(), on))))
      this.failure.set('Vigie n’a rien retenu. Réessaie dans un instant.');
  }

  protected copy(): void {
    const app = this.app();
    if (app) void this.copying.run(() => navigator.clipboard.writeText(copyOf(app, this.store.clock())));
  }
}
