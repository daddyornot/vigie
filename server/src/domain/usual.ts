/** Jours terminés sur lesquels se fait la comparaison. */
export const USUAL_DAYS = 14;
const MIN_DAYS = 5;

/**
 * L'activité d'un jour ordinaire, ou `null` s'il est trop tôt pour le dire. La valeur du milieu, pas la moyenne : un jour de
 * pointe ou de panne ne change pas ce qui est habituel.
 */
export function usualOf(counts: number[]): number | null {
  if (counts.length < MIN_DAYS) return null;
  const sorted = counts.toSorted((a, b) => a - b);
  const half = sorted.length / 2;
  return Math.round(((sorted[Math.ceil(half) - 1] ?? 0) + (sorted[Math.floor(half)] ?? 0)) / 2);
}
