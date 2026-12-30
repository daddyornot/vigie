import { PAGE_RUBRICS, type AppView, type Rubric } from '@contract';

export interface Link {
  name: string;
  url: string;
}

/** Le site, puis les autres adresses de l'appli. */
export function linksOf(app: AppView): Link[] {
  // La racine du site contrôlé, pas l'adresse technique du contrôle.
  const site = app.healthUrl && URL.canParse(app.healthUrl) ? [{ name: 'Site', url: new URL(app.healthUrl).origin }] : [];
  return [...site, ...app.places.map(({ name, url }) => ({ name, url }))];
}

/** Là où on va le plus souvent : l'espace d'exploitation, sinon le site. */
export function mainLinkOf(app: AppView): Link | null {
  return app.places.find((p) => p.ops) ?? linksOf(app)[0] ?? null;
}

/** Où régler cette rubrique : la page indiquée par l'appli, sinon l'accueil de son espace d'exploitation. */
export function fixLinkOf(app: AppView, rubric: Rubric): Link | null {
  const ops = app.places.find((p) => p.ops);
  const known = PAGE_RUBRICS.find((r) => r === rubric);
  if (!ops || !known) return null;
  const page = app.report?.pages?.[known];
  const url = page ? new URL(page, ops.url) : null;
  // L'appli ne choisit que la page, jamais le site.
  return { name: ops.name, url: url?.origin === new URL(ops.url).origin ? url.href : ops.url };
}
