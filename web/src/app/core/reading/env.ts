import type { AppView, Env } from '@contract';
import { fold } from './format';

export const ENV_NAME: Record<Env, string> = { production: 'Production', staging: 'Staging' };

/** Le nom d'une appli hors de sa page. La production ne se précise pas : c'est le cas normal. */
export const labelOf = (app: Pick<AppView, 'name' | 'env'>): string =>
  app.env === 'staging' && !/staging/i.test(app.name) ? `${app.name} (staging)` : app.name;

const baseOf = (name: string) =>
  fold(name)
    .replace(/\b(staging|production|prod)\b/g, '')
    .replace(/[^a-z0-9]+/g, '');

/** La même appli dans l'autre environnement, reconnue à son nom. */
export const twinOf = (app: AppView, apps: AppView[]): AppView | undefined =>
  apps.find((a) => a.env !== app.env && baseOf(a.name) !== '' && baseOf(a.name) === baseOf(app.name));
