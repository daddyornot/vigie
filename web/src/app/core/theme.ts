import { DOCUMENT, inject, Service, signal } from '@angular/core';

export const THEMES = ['auto', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

const KEY = 'vigie.theme';

/** Clair, sombre, ou comme l'appareil. Retenu sur cet appareil seulement. */
@Service()
export class ThemeChoice {
  private readonly root = inject(DOCUMENT).documentElement;
  private readonly chosen = signal<Theme>(read());
  readonly theme = this.chosen.asReadonly();

  constructor() {
    this.root.dataset['theme'] = this.chosen();
  }

  choose(theme: Theme): void {
    this.chosen.set(theme);
    const apply = () => {
      this.root.dataset['theme'] = theme;
    };
    // Un fondu plutôt qu'un éclair, là où le navigateur sait faire.
    const doc = this.root.ownerDocument;
    if ('startViewTransition' in doc) doc.startViewTransition(apply);
    else apply();
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // Stockage plein ou bloqué : le choix tient jusqu'à la fermeture de la page.
    }
  }
}

function read(): Theme {
  try {
    return THEMES.find((t) => t === localStorage.getItem(KEY)) ?? 'auto';
  } catch {
    return 'auto';
  }
}
