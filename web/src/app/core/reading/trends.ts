import type { AppView, DayView, Metric } from '@contract';
import { formatDay, formatDecimal, formatNumber, formatUptime, plural } from './format';
import { formatMetric } from './rubrics';

/** Transforme les relevés du serveur en courbes prêtes à afficher. Fonctions pures. */

const DAY = 86_400_000;
export const RANGES = [30, 90, 365] as const;
export type Range = (typeof RANGES)[number];

export interface TrendPoint {
  /** Hauteur entre 0 et 1, `null` quand rien n'a été relevé. */
  height: number | null;
  when: string;
  text: string;
  bad: boolean;
  /** Jour ou semaine pas encore terminés : le total va encore monter. */
  partial?: boolean;
}

export interface Trend {
  id: string;
  title: string;
  kind: 'line' | 'bars' | 'strip';
  /** Valeur la plus parlante, en grand. */
  value: string;
  note: string;
  top: string;
  points: TrendPoint[];
}

/** Au-delà de 90 jours, une valeur par semaine : une par jour serait illisible. */
function buckets(days: DayView[], range: Range, now: number): { when: string; days: DayView[] }[] {
  const size = range > 90 ? 7 : 1;
  const today = Math.floor(now / DAY);
  const count = Math.floor(range / size);
  const out = Array.from({ length: count }, (_, i) => {
    const first = new Date((today - (count - i) * size + 1) * DAY + DAY / 2).toISOString();
    return { when: size > 1 ? `Semaine du ${formatDay(first, now)}` : formatDay(first, now), days: [] as DayView[] };
  });
  for (const d of days) {
    const i = count - 1 - Math.floor((today - Date.parse(d.day) / DAY) / size);
    out[i]?.days.push(d);
  }
  return out;
}

/** De 7 % à 12 %, on gagne 5 points, pas 5 %. */
const formatGap = (gap: number, unit: Metric['unit']) =>
  unit === 'percent' ? `${formatDecimal(gap)} ${gap >= 2 ? 'points' : 'point'}` : formatMetric(gap, unit);

export function trendsOf(app: AppView, days: DayView[], range: Range, now: number): Trend[] {
  const slots = buckets(days, range, now);
  const out: Trend[] = [];

  const visits = slots.map((s) => s.days.reduce<number | null>((n, d) => (d.activity === null ? n : (n ?? 0) + d.activity), null));
  if (visits.some((v) => v !== null)) {
    const top = Math.max(1, ...visits.map((v) => v ?? 0));
    const label = app.activity?.label ?? 'visites';
    out.push({
      id: 'activity',
      title: 'Fréquentation',
      kind: 'bars',
      value: `${formatNumber(visits.reduce<number>((n, v) => n + (v ?? 0), 0))} ${label}`,
      note: 'sur la période',
      top: formatNumber(top),
      points: slots.map((s, i) => {
        const v = visits[i] ?? null;
        return {
          height: v === null ? null : v / top,
          when: s.when,
          text: v === null ? 'pas de relevé' : `${formatNumber(v)} ${label}${i === slots.length - 1 ? ', en cours' : ''}`,
          bad: false,
          partial: i === slots.length - 1,
        };
      }),
    });
  }

  // Les mesures du dernier rapport d'abord, puis celles que l'appli n'envoie plus.
  const ids = new Set([...(app.report?.metrics ?? []).map((m) => m.id), ...days.flatMap((d) => Object.keys(d.metrics))]);
  for (const id of ids) {
    const values = slots.map((s) => s.days.flatMap((d) => d.metrics[id] ?? []).at(-1) ?? null);
    const known = values.filter((v) => v !== null);
    const [first, last] = [known[0], known.at(-1)];
    if (!first || !last) continue;
    // Un pourcentage se lit sur 100 : un disque à 12 % ne doit pas paraître plein.
    const top = last.unit === 'percent' ? Math.max(100, ...known.map((v) => v.value)) : Math.max(1, ...known.map((v) => v.value));
    const gap = last.value - first.value;
    const lastSlot = values.findLastIndex((v) => v !== null);
    const change = gap ? `${gap > 0 ? '+' : '−'}${formatGap(Math.abs(gap), last.unit)} sur la période` : 'stable sur la période';
    out.push({
      id: `metric:${id}`,
      title: last.label,
      kind: 'line',
      value: formatMetric(last.value, last.unit),
      // Une valeur ancienne ne doit pas passer pour celle d'aujourd'hui.
      note: lastSlot === slots.length - 1 ? change : `dernier relevé : ${(slots[lastSlot]?.when ?? '').toLowerCase()}`,
      top: formatMetric(top, last.unit),
      points: slots.map((s, i) => {
        const v = values[i];
        return { height: v ? v.value / top : null, when: s.when, text: v ? formatMetric(v.value, v.unit) : 'pas de relevé', bad: false };
      }),
    });
  }

  const probes = slots.map((s) => {
    const seen = s.days.flatMap((d) => d.probes ?? []);
    const total = seen.reduce((n, p) => n + p.total, 0);
    return total ? seen.reduce((n, p) => n + p.good, 0) / total : null;
  });
  const checked = slots.flatMap((s) => s.days).flatMap((d) => d.probes ?? []);
  const total = checked.reduce((n, p) => n + p.total, 0);
  if (total) {
    const cut = checked.filter((p) => p.good < p.total).length;
    out.push({
      id: 'uptime',
      title: 'Disponibilité',
      kind: 'strip',
      value: formatUptime(checked.reduce((n, p) => n + p.good, 0) / total),
      note: cut ? plural(cut, 'jour avec une coupure', 'jours avec une coupure') : 'aucune coupure relevée',
      top: '100\u00a0%',
      points: slots.map((s, i) => {
        const v = probes[i] ?? null;
        return { height: v, when: s.when, text: v === null ? 'pas de contrôle' : formatUptime(v), bad: v !== null && v < 1 };
      }),
    });
  }
  return out;
}

/** Tracé en morceaux : un jour sans relevé coupe la courbe au lieu d'être inventé. */
export function linePath(points: TrendPoint[]): string {
  const step = 100 / points.length;
  let pen = 'M';
  return points
    .map((p, i) => {
      if (p.height === null) {
        pen = 'M';
        return '';
      }
      const x = ((i + 0.5) * step).toFixed(2);
      const y = ((1 - p.height) * 100).toFixed(2);
      // Un point isolé reste visible : un trait de longueur nulle à bouts ronds.
      const to = `${pen}${x} ${y}${pen === 'M' ? `L${x} ${y}` : ''}`;
      pen = 'L';
      return to;
    })
    .join('');
}
