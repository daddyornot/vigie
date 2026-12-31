import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Look } from '@contract';
import { Action, seen } from '../../core/state/action';
import { DashboardStore, NewKey } from '../../core/state/dashboard-store';
import { formatDay, formatNumber } from '../../core/reading/format';
import { addressOf, envOf, lookFor } from '../../core/state/new-app';
import { ActionButton } from '../../shared/action-button';
import { KeyNotice } from '../../shared/key-notice';
import { StatusLine } from '../../shared/status-line';

type Added = NewKey & { look: Look & { ok: true } };

/** Une adresse, et l'appli est surveillée. Vigie devine le reste, à ajuster plus tard. */
@Component({
  selector: 'app-quick-add',
  imports: [ActionButton, KeyNotice, RouterLink, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quick-add.html',
})
export class QuickAdd {
  private readonly store = inject(DashboardStore);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  protected readonly adding = new Action();
  protected readonly failure = signal('');
  protected readonly added = signal<Added | null>(null);

  protected speed(look: Added['look']): string {
    return `Le site répond en ${formatNumber(look.ms)} ms`;
  }

  protected certificate(look: Added['look']): string {
    return look.certificateTo ? `Certificat valable jusqu’au ${formatDay(look.certificateTo, this.store.now())}` : '';
  }

  protected async watch(event: Event): Promise<void> {
    event.preventDefault();
    if (this.adding.step() === 'busy' || this.added()) return;
    this.failure.set('');
    const result: { added?: Added } = {};
    const ok = await this.adding.run(async () => {
      try {
        result.added = await this.add(this.field()?.nativeElement.value ?? '');
      } catch (e) {
        this.failure.set(e instanceof Refused ? e.message : 'L’appli n’a pas été ajoutée. Réessaie dans un instant.');
        throw e;
      }
    });
    if (!ok || !result.added) {
      this.field()?.nativeElement.focus();
      return;
    }
    await seen();
    this.added.set(result.added);
  }

  private async add(typed: string): Promise<Added> {
    const url = addressOf(typed);
    if (!url) throw new Refused('Colle l’adresse de ton appli, par exemple https://monsite.fr');
    const look = await this.store.look(url);
    if (!look.ok) throw new Refused(look.why);
    const apps = this.store.apps();
    const same = apps.find((a) => a.healthUrl === look.url);
    if (same) throw new Refused(`Cette adresse est déjà surveillée : ${same.name}.`);
    const made = await this.store.add({ name: look.name, ...lookFor(apps), healthUrl: look.url, env: envOf(look.url), places: [] });
    // Déjà ajoutée : un premier contrôle raté se refera tout seul dans les 5 minutes.
    await this.store.check(made.id).catch(() => undefined);
    return { ...made, look };
  }
}

/** Un refus à montrer tel quel. */
class Refused extends Error {}
