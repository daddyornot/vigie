import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { AppView } from '@contract';
import { Action } from '../../core/state/action';
import { DashboardStore } from '../../core/state/dashboard-store';
import { formatWhen } from '../../core/reading/format';
import { ActionButton } from '../../shared/action-button';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { KeyNotice } from '../../shared/key-notice';
import { StatusLine } from '../../shared/status-line';

@Component({
  selector: 'app-link-panel',
  imports: [ActionButton, ConfirmDialog, KeyNotice, RouterLink, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './link-panel.html',
})
export class LinkPanel {
  private readonly store = inject(DashboardStore);
  private readonly router = inject(Router);
  readonly app = input.required<AppView>();

  /** Oubliée dès qu'on passe à une autre appli. */
  protected readonly newKey = linkedSignal<string, string>({
    source: () => this.app().id,
    // Sans cette comparaison, chaque actualisation effacerait la clé avant qu'elle soit copiée.
    computation: (id, previous) => (previous?.source === id ? previous.value : ''),
  });
  protected readonly renewing = new Action();
  protected readonly revoking = new Action();
  protected readonly removing = new Action();
  protected readonly busy = computed(() => [this.renewing, this.revoking, this.removing].some((a) => a.step() === 'busy'));
  protected readonly failure = signal('');
  protected readonly problems = computed(() => this.app().points.filter((p) => p.rubric === 'link'));
  protected readonly when = (iso: string | null) => (iso ? formatWhen(iso, this.store.now()) : 'Jamais');

  protected renew(): Promise<void> {
    return this.run(this.renewing, async () => {
      const { key } = await this.store.renewKey(this.app().id);
      this.newKey.set(key);
    });
  }

  protected revoke(): Promise<void> {
    return this.run(this.revoking, async () => {
      await this.store.revokeKey(this.app().id);
      this.newKey.set('');
    });
  }

  protected remove(): Promise<void> {
    return this.run(this.removing, async () => {
      await this.store.remove(this.app().id);
      await this.router.navigateByUrl('/');
    });
  }

  private async run(action: Action, work: () => Promise<void>): Promise<void> {
    this.failure.set('');
    if (!(await action.run(work))) this.failure.set('L’action n’a pas abouti. Réessaie dans un instant.');
  }
}
