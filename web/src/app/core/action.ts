import { effect, signal, type Signal } from '@angular/core';

export type Step = 'idle' | 'busy' | 'done' | 'failed';

/** Le temps de lire « fait » ou « échec » avant que le bouton redevienne prêt. */
const SHOWN = { done: 1800, failed: 2600 };

/** Où en est une action, de la demande au résultat. Un `app-action-button` le montre. */
export class Action {
  private readonly current = signal<Step>('idle');
  private timer: ReturnType<typeof setTimeout> | undefined;
  readonly step = this.current.asReadonly();

  /** Vrai si l'action a réussi. Une demande pendant qu'elle est en cours est ignorée. */
  async run(work: () => Promise<unknown>): Promise<boolean> {
    if (this.current() === 'busy') return false;
    clearTimeout(this.timer);
    this.current.set('busy');
    let end: 'done' | 'failed' = 'done';
    try {
      await work();
    } catch {
      end = 'failed';
    }
    this.current.set(end);
    this.timer = setTimeout(() => {
      this.current.set('idle');
    }, SHOWN[end]);
    return end === 'done';
  }
}

export interface Source {
  isLoading: Signal<boolean>;
  error: Signal<unknown>;
  reload(): unknown;
}

/** Recharge à la demande et suit le résultat. Les actualisations automatiques ne font pas bouger le bouton. */
export class Reload extends Action {
  private ended: ((ok: boolean) => void) | undefined;

  constructor(private readonly source: Source) {
    super();
    effect(() => {
      const failed = Boolean(source.error());
      if (!source.isLoading()) this.ended?.(!failed);
    });
  }

  ask(): void {
    void this.run(async () => {
      const result = new Promise<boolean>((resolve) => (this.ended = resolve));
      this.source.reload();
      if (!(await result)) throw new Error('Rechargement impossible');
    });
  }
}

/** Laisse voir la réussite avant de changer d'écran. Sans animation, on n'attend pas. */
export function seen(): Promise<void> {
  const moves = 'matchMedia' in globalThis && matchMedia('(prefers-reduced-motion: no-preference)').matches;
  return moves ? new Promise((done) => setTimeout(done, 750)) : Promise.resolve();
}
