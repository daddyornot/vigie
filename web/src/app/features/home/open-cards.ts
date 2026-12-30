import { Service, signal } from '@angular/core';
import type { AppView } from '@contract';

const KEY = 'vigie.cards';

/** Toutes les cartes sont fermées, sauf celles que tu ouvres : cet appareil les retient. */
@Service()
export class OpenCards {
  private readonly chosen = signal<Record<string, boolean>>(read());

  isOpen(app: AppView): boolean {
    return this.chosen()[app.id] ?? false;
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
