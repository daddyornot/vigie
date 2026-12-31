import type { Job } from '@contract';
import { formatTime } from './format';

/** Le rythme d'une tâche, déduit de ses passages : l'appli n'a rien de plus à envoyer. */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' });
const dayOfMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric' });

export function median(values: number[]): number | null {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? null;
}

/** L'écart le plus courant entre deux passages : un passage relancé à la main ou un week-end sauté ne le change pas. */
export function cadenceOf(job: Job): number | null {
  const dates = [job.nextAt, job.lastAt, ...(job.runs ?? []).map((r) => r.at)].flatMap((d) => (d ? [Date.parse(d)] : []));
  const sorted = [...new Set(dates)].sort((a, b) => b - a);
  return median(sorted.slice(1).map((at, i) => (sorted[i] ?? at) - at));
}

export interface Rhythm {
  text: string;
  group: string;
  /** Range les tâches d'un même groupe : les plus fréquentes, puis l'heure de la journée. */
  order: number;
}

const every = (n: number, one: string, unit: string) => (n === 1 ? one : `Toutes les ${n} ${unit}`);

export function rhythmOf(job: Job): Rhythm | null {
  const ms = cadenceOf(job);
  const at = job.nextAt ?? job.lastAt;
  if (ms === null || !at) return null;
  if (ms < 55 * MIN) {
    const min = Math.round(ms / MIN);
    const text = min ? every(min, 'Chaque minute', 'min') : `Toutes les ${Math.max(1, Math.round(ms / 1000))} s`;
    return { text, group: 'Plusieurs fois par heure', order: ms };
  }
  if (ms < 20 * HOUR) return { text: every(Math.round(ms / HOUR), 'Chaque heure', 'h'), group: 'Plusieurs fois par jour', order: ms };
  const days = Math.round(ms / DAY);
  const when = new Date(at);
  if (days <= 1) return { text: `Chaque jour, ${formatTime(at)}`, group: 'Chaque jour', order: when.getHours() * 60 + when.getMinutes() };
  const text =
    days === 7
      ? `Chaque ${weekday.format(when)}, ${formatTime(at)}`
      : days >= 28 && days <= 31
        ? `Chaque mois, le ${dayOfMonth.format(when)}`
        : `Tous les ${days} jours`;
  return { text, group: 'Moins souvent', order: ms };
}
