import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Env } from '@contract';
import { ENV_NAME } from '../core/reading/env';
import { Icon } from './icon';

/** L'environnement d'une appli, en toutes lettres. */
@Component({
  selector: 'app-env-tag',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': '"env-tag " + env()' },
  template: `<app-icon [name]="env()" />{{ name() }}`,
})
export class EnvTag {
  readonly env = input.required<Env>();
  protected readonly name = computed(() => ENV_NAME[this.env()]);
}
