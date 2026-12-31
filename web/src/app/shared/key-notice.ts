import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Action } from '../core/state/action';
import { ActionButton } from './action-button';

/** Montre une nouvelle clé, une seule fois, prête à coller. Elle n'est enregistrée nulle part ici. */
@Component({
  selector: 'app-key-notice',
  imports: [ActionButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel key" aria-labelledby="key-title">
      <h2 id="key-title">Copie ces deux lignes maintenant</h2>
      <p>La clé ne sera plus jamais affichée. Mets ces lignes dans les réglages du serveur de l’appli, jamais dans son code.</p>
      <code class="secret">{{ lines() }}</code>
      <app-action-button label="Copier" busy="Copie…" done="Copié" icon="copy" [primary]="true" [state]="copying.step()" (click)="copy()" />
      <p role="status">{{ message() }}</p>
    </section>
  `,
})
export class KeyNotice {
  private readonly origin = inject(DOCUMENT).location.origin;
  readonly key = input.required<string>();
  protected readonly lines = computed(() => `VIGIE_URL=${this.origin}\nVIGIE_KEY=${this.key()}`);
  protected readonly copying = new Action();
  protected readonly message = signal('');

  protected async copy(): Promise<void> {
    const ok = await this.copying.run(() => navigator.clipboard.writeText(this.lines()));
    this.message.set(ok ? 'C’est dans ton presse-papiers.' : 'La copie a échoué. Sélectionne les lignes et copie-les à la main.');
  }
}
