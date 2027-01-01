import { Service } from '@angular/core';
import type { AppView } from '@contract';
import { Remembered } from '../../core/device/remembered';

/** Toutes les cartes sont fermées, sauf celles que tu ouvres : cet appareil les retient. */
@Service()
export class OpenCards {
  private readonly open = new Remembered('vigie.cards');

  isOpen(app: AppView): boolean {
    return this.open.get(app.id);
  }

  toggle(app: AppView): void {
    this.open.set(app.id, !this.isOpen(app));
  }
}
