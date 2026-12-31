const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const dayYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const isoDay = new Intl.DateTimeFormat('en-CA');
const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 2 });
const decimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat('fr-FR');

const dayNumber = (ms: number) => Date.parse(isoDay.format(ms)) / 86_400_000;

/** « Aujourd'hui, 14:00 », « Hier, 3:15 », « 20 déc., 8:00 ». À l'heure de l'appareil. */
export function formatWhen(iso: string, now: number): string {
  const at = Date.parse(iso);
  const gap = dayNumber(at) - dayNumber(now);
  const near = { '-1': 'Hier', '0': 'Aujourd’hui', '1': 'Demain' }[String(gap)];
  return `${near ?? formatDay(iso, now)}, ${time.format(at)}`;
}

export function formatDay(iso: string, now: number): string {
  const at = Date.parse(iso);
  return (Math.abs(now - at) > 300 * 86_400_000 ? dayYear : day).format(at);
}

/** Jours entiers d'ici à ce jour, à l'heure de l'appareil. */
export const daysUntil = (iso: string, now: number): number => dayNumber(Date.parse(iso)) - dayNumber(now);

/** « il y a 3 min » tant que c'est du jour même, sinon la date. */
export function formatAgo(iso: string, now: number): string {
  const min = Math.floor((now - Date.parse(iso)) / 60_000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  if (min < 24 * 60) return `il y a ${Math.floor(min / 60)} h`;
  return `le ${formatWhen(iso, now)}`.replace(/^le Hier/, 'hier');
}

/** « Aujourd’hui », « Hier », « 20 déc. ». */
export const formatDayName = (iso: string, now: number): string => formatWhen(iso, now).split(',')[0] ?? '';

/** L'heure ronde : « 20 h ». */
export const formatHour = (ms: number): string => `${Number(time.format(ms).slice(0, 2))}\u00a0h`;

export const formatTime = (iso: string): string => time.format(Date.parse(iso));
export const formatDecimal = (n: number): string => decimal.format(n);
export const formatNumber = (n: number): string => integer.format(n);

/** Arrondi vers le bas : une panne, même brève, ne s'affiche jamais « 100 % ». */
export const formatUptime = (ratio: number): string => percent.format(Math.floor(ratio * 10_000) / 10_000);

export function formatSize(bytes: number): string {
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n >= 10 || i === 0 ? integer.format(Math.round(n)) : decimal.format(n)}\u00a0${units[i] ?? 'o'}`;
}

/** « 0,8 s », « 14 s », « 1 min 13 s », « 2 h 05 min ». */
export function formatDuration(ms: number): string {
  if (ms < 10_000) return `${decimal.format(ms / 1000)}\u00a0s`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}\u00a0s`;
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min${s % 60 ? ` ${s % 60} s` : ''}`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

export const plural = (n: number, one: string, many: string): string => `${formatNumber(n)} ${n > 1 ? many : one}`;

/** Pour chercher sans se soucier des accents ni des majuscules. */
export const fold = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, ' ');
