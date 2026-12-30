/** Une échéance est un jour, pas une heure. 8 h UTC : le matin en Europe, jamais en pleine nuit. */
const HOUR = 'T08:00:00.000Z';

export const dueAt = (day: string): number => Date.parse(day + HOUR);
export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** « Plus tard » : dans une semaine, à partir d'aujourd'hui. */
export const nextWeek = (now: number): number => dueAt(dayOf(now + 7 * 86_400_000));

/** Le même jour, `months` mois plus tard. Le 31 devient le dernier jour d'un mois plus court. */
export function nextDue(now: number, months: number): number {
  const d = new Date(now);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0));
  last.setUTCDate(Math.min(d.getUTCDate(), last.getUTCDate()));
  return dueAt(dayOf(last.getTime()));
}
