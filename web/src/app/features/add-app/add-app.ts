import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AppInput } from '@contract';
import { DashboardStore, NewKey } from '../../core/state/dashboard-store';
import { AppForm } from '../../shared/app-form';
import { KeyNotice } from '../../shared/key-notice';

@Component({
  selector: 'app-add-app',
  imports: [AppForm, KeyNotice, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './add-app.html',
})
export class AddApp {
  private readonly store = inject(DashboardStore);
  protected readonly created = signal<(NewKey & { name: string }) | null>(null);

  protected added: (NewKey & { name: string }) | null = null;

  protected readonly add = async (input: AppInput): Promise<void> => {
    this.added = { ...(await this.store.add(input)), name: input.name };
  };
}
