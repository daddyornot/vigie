import type { AppView, ReminderView } from '@contract';
import { daysUntil, formatDay } from './format';

/** Rythmes proposés, en mois. */
export const RHYTHMS = [1, 3, 6, 12, 24] as const;

export function rhythmName(months: number): string {
  if (months === 1) return 'Tous les mois';
  if (months === 12) return 'Tous les ans';
  return months % 12 ? `Tous les ${months} mois` : `Tous les ${months / 12} ans`;
}

/** Ce qui s'oublie le plus souvent. Des idées à ajuster, pas des obligations. */
export const IDEAS = [
  { title: 'Relire le registre des traitements', everyMonths: 12 },
  { title: 'Tester une restauration', everyMonths: 3 },
  { title: 'S’exercer à une fuite de données', everyMonths: 12 },
  { title: 'Changer les mots de passe et les clés', everyMonths: 12 },
] as const;

/** Midi : le même jour partout en Europe. */
export const noonOf = (r: ReminderView): string => `${r.dueOn}T12:00:00Z`;

const SOON = 30;

/** Les rappels du mois qui vient, le plus proche d'abord. Ceux à faire sont déjà dans les points à régler. */
export function upcomingOf(apps: AppView[], now: number): { app: AppView; reminder: ReminderView; when: string }[] {
  return apps
    .flatMap((app) => app.reminders.map((reminder) => ({ app, reminder, days: daysUntil(noonOf(reminder), now) })))
    .filter((r) => r.days <= SOON && !r.app.points.some((p) => p.key === `reminder:${r.reminder.id}`))
    .sort((a, b) => a.reminder.dueOn.localeCompare(b.reminder.dueOn))
    .map(({ app, reminder, days }) => {
      const day = formatDay(noonOf(reminder), now);
      return { app, reminder, when: days <= 0 ? 'Aujourd’hui' : days === 1 ? `Demain, ${day}` : `Dans ${days} jours, le ${day}` };
    });
}
