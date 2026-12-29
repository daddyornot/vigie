import type { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';

/** L'écran, sans la rubrique ni la ligne ouverte : /applis/smash/jobs et /applis/smash/health sont le même. */
export function screenOf(route: ActivatedRouteSnapshot): string {
  let leaf = route;
  while (leaf.firstChild) leaf = leaf.firstChild;
  const path = leaf.pathFromRoot.flatMap((r) => r.url.map((u) => u.path));
  return (path[0] === 'applis' && path[2] !== 'modifier' ? path.slice(0, 2) : path).join('/');
}

/** Changer d'écran fond l'un dans l'autre. Dans un même écran, les composants bougent d'eux-mêmes. */
export function keepStill({ transition, from, to }: ViewTransitionInfo): void {
  if (screenOf(from) === screenOf(to)) transition.skipTransition();
}
