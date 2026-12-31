import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { AppView } from '@contract';
import { linksOf } from '../core/links';
import { Icon } from './icon';

/** Un bouton par adresse de l'appli : son site, son espace d'exploitation… */
@Component({
  selector: 'app-links',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'actions' },
  template: `
    @for (l of links(); track l.url) {
      <a class="button" [href]="l.url" target="_blank" rel="noreferrer"
        ><app-icon name="open" />{{ l.name }}<span class="sr-only"> de {{ app().name }} (nouvel onglet)</span></a
      >
    }
  `,
})
export class AppLinks {
  readonly app = input.required<AppView>();
  /** Adresse déjà proposée à côté : elle n'est pas répétée. */
  readonly except = input<string>();
  protected readonly links = computed(() => linksOf(this.app()).filter((l) => l.url !== this.except()));
}
