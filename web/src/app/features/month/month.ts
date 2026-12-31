import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DOCUMENT, effect, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import type { MonthView } from '@contract';
import { Action } from '../../core/state/action';
import { DashboardStore } from '../../core/state/dashboard-store';
import { billOf, billText, isMonth, monthOf, nameOfMonth, shiftMonth, usualMonth } from '../../core/reading/month';
import { ActionButton } from '../../shared/action-button';
import { AppDisc } from '../../shared/app-disc';
import { Icon } from '../../shared/icon';

/** Le bilan d'un mois : une page à relire, à imprimer en PDF ou à copier dans un message. */
@Component({
  selector: 'app-month',
  imports: [ActionButton, AppDisc, Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './month.html',
})
export class Month {
  protected readonly store = inject(DashboardStore);
  private readonly document = inject(DOCUMENT);
  /** Lus dans l'adresse : /applis/:id/bilan?mois=2026-12 */
  readonly id = input.required<string>();
  readonly mois = input<string>();

  protected readonly app = computed(() => this.store.app(this.id()));
  protected readonly month = computed(() => {
    const asked = this.mois();
    return isMonth(asked) ? asked : usualMonth(this.store.now());
  });
  protected readonly before = computed(() => this.neighbour(-1));
  protected readonly after = computed(() => (this.month() < monthOf(this.store.now()) ? this.neighbour(1) : null));
  protected readonly data = httpResource<MonthView>(() => (this.app() ? `/api/apps/${this.id()}/month/${this.month()}` : undefined));
  protected readonly bill = computed(() => {
    const app = this.app();
    return app && this.data.hasValue() ? billOf(app, this.data.value(), this.store.now()) : null;
  });
  protected readonly copying = new Action();
  protected readonly message = signal('');

  constructor() {
    // Le titre de la page devient le nom du fichier PDF.
    const title = inject(Title);
    effect(() => {
      title.setTitle(this.bill()?.title ?? 'Bilan du mois, Vigie');
    });
  }

  private neighbour(by: number): { month: string; name: string } {
    const month = shiftMonth(this.month(), by);
    return { month, name: nameOfMonth(month) };
  }

  protected print(): void {
    this.document.defaultView?.print();
  }

  protected async copy(): Promise<void> {
    const bill = this.bill();
    if (!bill) return;
    const ok = await this.copying.run(() => navigator.clipboard.writeText(billText(bill)));
    this.message.set(ok ? 'Le texte est dans ton presse-papiers.' : 'La copie a échoué. Imprime la page, ou réessaie.');
  }
}
