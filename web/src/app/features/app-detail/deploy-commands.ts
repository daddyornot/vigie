import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ciGuide, CIS, type Ci } from '../../core/reading/deploys';
import { Command } from '../../shared/command';

/** Ce qu'il faut coller dans la CI, et où. Le jeton n'y est jamais écrit : la commande le lit dans un secret. */
@Component({
  selector: 'app-deploy-commands',
  imports: [Command],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ci' },
  template: `
    <div class="actions" role="group" aria-label="Ta CI">
      @for (c of cis; track c.id) {
        <button type="button" class="button" [class.primary]="ci() === c.id" [attr.aria-pressed]="ci() === c.id" (click)="ci.set(c.id)">
          {{ c.name }}
        </button>
      }
    </div>
    <ol>
      <li>
        <p><strong>Range le jeton.</strong> {{ guide().places.secret }}</p>
      </li>
      <li>
        <p><strong>Ouvre la fenêtre.</strong> {{ guide().places.open }}</p>
        <app-command [text]="guide().open" />
      </li>
      <li>
        <p><strong>Ferme-la.</strong> {{ guide().places.close }}</p>
        <app-command [text]="guide().close" />
      </li>
    </ol>
    <p class="muted">
      Si Vigie ne répond pas, ton déploiement continue. Tu recevras peut-être une alerte à tort. La fenêtre dure 15 minutes : si ton
      déploiement est plus long, change « minutes », 60 au plus.
    </p>
  `,
})
export class DeployCommands {
  /** Le nom de l'accès : il sert de libellé. */
  readonly name = input.required<string>();
  private readonly origin = inject(DOCUMENT).location.origin;
  protected readonly cis = CIS;
  protected readonly ci = signal<Ci>('github');
  protected readonly guide = computed(() => ciGuide(this.ci(), this.origin, this.name()));
}
