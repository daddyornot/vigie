import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { AppInput } from '@contract';
import { DashboardStore } from '../../core/state/dashboard-store';
import { labelOf } from '../../core/reading/env';
import { AppForm } from '../../shared/app-form';

@Component({
  selector: 'app-edit-app',
  imports: [AppForm, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      @if (app(); as a) {
        <h1>Modifier {{ label(a) }}</h1>
        <app-app-form
          action="Enregistrer"
          done="Enregistré"
          failed="Rien n’a été modifié. Vérifie les champs et réessaie."
          [app]="a"
          [save]="update"
          (saved)="leave()"
        >
          <a class="button" [routerLink]="['/applis', a.id]">Annuler</a>
        </app-app-form>
      } @else {
        <h1>Appli introuvable</h1>
        <p>Elle a peut-être été retirée.</p>
        <a class="button start" routerLink="/">Revenir à l’accueil</a>
      }
    </div>
  `,
})
export class EditApp {
  private readonly store = inject(DashboardStore);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  protected readonly app = computed(() => this.store.app(this.id()));

  protected readonly label = labelOf;

  protected readonly update = async (value: AppInput): Promise<void> => {
    await this.store.update(this.id(), value);
  };

  protected leave(): void {
    void this.router.navigate(['/applis', this.id(), 'link']);
  }
}
