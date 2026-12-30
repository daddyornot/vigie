/** Le remplissage d'un jour, en pourcentage. Plusieurs jours forment une tendance. */
export interface Fill {
  day: number;
  value: number;
}
export interface Forecast {
  id: string;
  label: string;
  /** Jours avant d'être plein, au rythme actuel. */
  days: number;
}

/** Les mesures en pourcentage qui se remplissent. Les autres, un taux de réussite par exemple, n'ont pas de « plein ». */
export const FILLS = ['disk', 'memory'] as const;
/** Jours lus, aujourd'hui compris. */
export const FORECAST_DAYS = 15;

const MIN_DAYS = 5;
/** Une baisse plus forte que cela est un nettoyage ou un redémarrage : la tendance repart de là. */
const DROP = 5;
/** En dessous, une hausse n'est que du bruit, et il reste de toute façon de la place. */
const MIN_RISE = 4;
const MIN_LEVEL = 50;
/** À quel point les jours doivent tenir sur une droite, de 0 à 1. */
const MIN_FIT = 0.85;

/**
 * Dans combien de jours ce sera plein, ou `null` sans tendance nette. Seuls les jours terminés comptent, pour que la réponse
 * ne change qu'une fois par jour : une alerte qui va et vient ne serait plus lue.
 */
export function daysToFull(fills: Fill[], today: number): number | null {
  const sorted = [...fills].sort((a, b) => a.day - b.day);
  const lastDrop = sorted.findLastIndex((f, i) => i > 0 && f.value < (sorted[i - 1]?.value ?? 0) - DROP);
  const run = sorted.slice(Math.max(0, lastDrop)).filter((f) => f.day < today);
  const [first, last] = [run[0], run.at(-1)];
  if (!first || !last || run.length < MIN_DAYS || last.day < today - 1) return null;
  if (last.value < MIN_LEVEL || last.value - first.value < MIN_RISE) return null;

  const mean = (of: (f: Fill) => number) => run.reduce((n, f) => n + of(f), 0) / run.length;
  const [x, y] = [mean((f) => f.day), mean((f) => f.value)];
  const xy = mean((f) => (f.day - x) * (f.value - y));
  const xx = mean((f) => (f.day - x) ** 2);
  const yy = mean((f) => (f.value - y) ** 2);
  if (xy <= 0 || xy ** 2 / (xx * yy) < MIN_FIT) return null;
  return Math.max(0, Math.floor((100 - last.value) / (xy / xx)));
}
