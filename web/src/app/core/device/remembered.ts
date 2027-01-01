import { signal } from '@angular/core';

/** Des choix oui ou non, retenus sur cet appareil. */
export class Remembered {
  private readonly chosen;

  constructor(private readonly key: string) {
    this.chosen = signal<Record<string, boolean>>(read(key));
  }

  get(id: string): boolean {
    return this.chosen()[id] ?? false;
  }

  set(id: string, value: boolean): void {
    if (this.get(id) === value) return;
    this.chosen.update((c) => ({ ...c, [id]: value }));
    try {
      localStorage.setItem(this.key, JSON.stringify(this.chosen()));
    } catch {
      // Stockage plein ou bloqué : le choix tient jusqu'à la fermeture de la page.
    }
  }
}

function read(key: string): Record<string, boolean> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (typeof saved !== 'object' || saved === null) return {};
    return Object.fromEntries(Object.entries(saved).filter((e): e is [string, boolean] => typeof e[1] === 'boolean'));
  } catch {
    return {};
  }
}
