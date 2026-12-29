import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Se déplie et se replie à la hauteur de son contenu. Replié, il est hors de portée du clavier et des lecteurs d'écran. */
@Component({
  selector: 'app-fold',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'fold', '[class.open]': 'open()', '[inert]': '!open()' },
  template: `<div class="fold-in"><ng-content /></div>`,
})
export class Fold {
  readonly open = input.required<boolean>();
}
