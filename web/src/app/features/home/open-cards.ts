import { inject, Service, signal } from '@angular/core';
import type { AppView } from '@contract';
import { DashboardStore } from '../../core/dashboard-store';

const KEY = 'vigie.cards';
const OPEN_BY_DEFAULT = 2;

/** Retient sur cet appareil les cartes que tu as ouvertes ou fermées. */
@Service()
export class OpenCards {
  private readonly store = inject(DashboardStore);
  private readonly chosen = signal<Record<string, boolean>>(read());

  isOpen(app: AppView): boolean {
    const byDefault = () =>
      this.store
        .apps()
        .filter((a) => a.report)
        .slice(0, OPEN_BY_DEFAULT)
        .some((a) => a.id === app.id);
    return this.chosen()[app.id] ?? byDefault();
  }

  toggle(app: AppView): void {
    const open = !this.isOpen(app);
    this.chosen.update((c) => ({ ...c, [app.id]: open }));
    try {
      localStorage.setItem(KEY, JSON.stringify(this.chosen()));
    } catch {
      // Stockage plein ou bloqué : le choix tient jusqu'à la fermeture de la page.
    }
  }
}

function read(): Record<string, boolean> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof saved !== 'object' || saved === null) return {};
    return Object.fromEntries(Object.entries(saved).filter((e): e is [string, boolean] => typeof e[1] === 'boolean'));
  } catch {
    return {};
  }
}
