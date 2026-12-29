import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal, untracked } from '@angular/core';
import { form, FormField, maxLength, pattern, required, submit } from '@angular/forms/signals';
import { COLORS, ICONS, type AppInput, type AppView, type Color } from '@contract';
import { DashboardStore } from '../core/dashboard-store';
import { AppDisc } from './app-disc';
import { Icon } from './icon';
import { StatusLine } from './status-line';

/** Nom, couleur, icône et adresse d'une appli, avec leur aperçu. Sert à l'ajout comme à la modification. */
@Component({
  selector: 'app-app-form',
  imports: [AppDisc, FormField, Icon, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app-form.html',
})
export class AppForm {
  private readonly store = inject(DashboardStore);
  /** Appli à modifier. Absente pour un ajout. */
  readonly app = input<AppView>();
  readonly action = input.required<string>();
  readonly failed = input.required<string>();
  readonly save = input.required<(value: AppInput) => Promise<void>>();

  protected readonly colors = COLORS;
  protected readonly icons = ICONS;

  /** Rempli une fois par appli : une actualisation ne doit pas effacer la saisie en cours. */
  protected readonly model = linkedSignal<string | undefined, AppInput & { healthUrl: string }>({
    source: () => this.app()?.id,
    computation: (id, previous) => (previous && previous.source === id ? previous.value : untracked(() => this.initial())),
  });
  protected readonly fields = form(this.model, (app) => {
    required(app.name, { message: 'Donne un nom à l’appli.' });
    pattern(app.name, /\S/, { message: 'Donne un nom à l’appli.' });
    maxLength(app.name, 40, { message: '40 caractères au plus.' });
    pattern(app.healthUrl, /^https:\/\/[^\s/]+\.[^\s]+$/, { message: 'L’adresse doit commencer par https://' });
  });
  protected readonly name = computed(() => this.model().name.trim() || 'Sans nom');
  protected readonly failure = signal('');

  private initial(): AppInput & { healthUrl: string } {
    const app = this.app();
    return app
      ? { name: app.name, color: app.color, icon: app.icon, healthUrl: app.healthUrl ?? '' }
      : { name: '', color: COLORS.find((c) => !this.taken(c)) ?? COLORS[0], icon: 'tasse', healthUrl: '' };
  }

  protected taken(color: Color): boolean {
    return this.store.apps().some((a) => a.color === color && a.id !== this.app()?.id);
  }

  protected send(event: Event): void {
    event.preventDefault();
    this.failure.set('');
    void submit(this.fields, async () => {
      const m = this.model();
      try {
        await this.save()({ ...m, name: m.name.trim(), healthUrl: m.healthUrl.trim() || null });
      } catch {
        this.failure.set(this.failed());
      }
    });
  }
}
