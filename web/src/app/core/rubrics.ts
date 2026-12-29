import type { AppView, Client, Feature, Job, Metric, Rubric } from '@contract';
import type { Glyph } from '../shared/icon';
import { formatDay, formatDecimal, formatDuration, formatNumber, formatSize, formatUptime, formatWhen, plural } from './format';

/** Traduit le rapport d'une appli en rubriques, puis en lignes à afficher. Fonctions pures. */

export interface RubricView {
  id: Rubric;
  label: string;
  icon: Glyph;
  value: string;
  note: string;
  /** Nombre de points à régler dans cette rubrique. */
  bad: number;
  /** Ce qui cloche, à dire à la place de la valeur. */
  alert: string;
}

export interface Fact {
  label: string;
  value: string;
}

export interface Item {
  key: string;
  title: string;
  sub: string;
  value: string;
  bad: boolean;
  message?: string;
  gauges?: { label: string; used: number; max: number }[];
  facts: Fact[];
  /** Derniers passages d'une tâche, du plus récent au plus ancien. */
  runs?: { at: string; when: string; state: string; tone: 'good' | 'bad' | 'none'; duration: string }[];
}

const isBad = (app: AppView, rubric: Rubric, key: string) => app.points.some((p) => p.rubric === rubric && p.key === key);
/** Les tâches de l'appli, puis les scripts planifiés de son serveur. */
const jobsOf = (app: AppView): Job[] => [...(app.report?.jobs ?? []), ...app.scripts];
const whyOf = (app: AppView, rubric: Rubric, key: string) =>
  app.points
    .filter((p) => p.rubric === rubric && p.key === key)
    .map((p) => `${p.title}. ${p.why}`)
    .join(' ');

export function formatMetric(value: number, unit: Metric['unit']): string {
  if (unit === 'bytes') return formatSize(value);
  return unit === 'percent' ? `${formatDecimal(value)}\u00a0%` : formatDecimal(value);
}

export function rubricsOf(app: AppView, now: number): RubricView[] {
  const r = app.report;
  const out: Omit<RubricView, 'bad' | 'alert'>[] = [];
  if (r?.clients) {
    const bad = r.clients.items.filter((c) => c.status.level !== 'ok').length;
    out.push({
      id: 'clients',
      label: r.clients.label,
      icon: 'clients',
      value: formatNumber(r.clients.items.length),
      note: bad ? `${formatNumber(bad)} à regarder` : 'Rien à signaler',
    });
  }
  const jobs = jobsOf(app);
  if (r?.jobs || jobs.length) {
    const failed = jobs.filter((j) => j.state === 'failed').length;
    const late = jobs.filter((j) => isLate(app, j)).length;
    const unknown = jobs.filter((j) => j.state === 'unknown').length;
    out.push({
      id: 'jobs',
      label: 'Tâches',
      icon: 'jobs',
      value: failed
        ? plural(failed, 'en échec', 'en échec')
        : late
          ? plural(late, 'en retard', 'en retard')
          : unknown
            ? plural(unknown, 'sans nouvelles', 'sans nouvelles')
            : 'Tout est passé',
      note: plural(jobs.length, 'tâche suivie', 'tâches suivies'),
    });
  }
  if (r?.features) {
    const off = r.features.filter((f) => f.state === 'off').length;
    const pilot = r.features.filter((f) => f.state === 'pilot').length;
    out.push({
      id: 'features',
      label: 'Fonctions',
      icon: 'features',
      value: off ? plural(off, 'coupée', 'coupées') : 'Toutes actives',
      note: pilot
        ? `${formatNumber(pilot)} en pilote sur ${formatNumber(r.features.length)}`
        : plural(r.features.length, 'fonction', 'fonctions'),
    });
  }
  out.push({
    id: 'health',
    label: 'Santé',
    icon: 'health',
    value: app.uptime === null ? 'Pas encore mesurée' : formatUptime(app.uptime),
    note: app.uptime === null ? '' : 'de disponibilité sur 30 jours',
  });
  const [first] = r?.metrics ?? [];
  // Même sans mesure dans le dernier rapport : les relevés passés restent consultables.
  if (r || app.uptime !== null)
    out.push({
      id: 'metrics',
      label: 'Mesures',
      icon: 'metrics',
      value: first ? `${first.label} : ${formatMetric(first.value, first.unit)}` : app.activity ? 'Fréquentation' : 'Historique',
      note: '',
    });
  if (r) {
    const since = app.versions[0]?.since;
    out.push({
      id: 'versions',
      label: 'Versions',
      icon: 'versions',
      value: r.version,
      note: since ? `Vue le ${formatDay(since, now)}` : '',
    });
  }
  out.push({
    id: 'link',
    label: 'Rapports',
    icon: 'link',
    value: app.hasKey ? 'Clé active' : 'Aucune clé',
    note: app.reportAt ? `Rapport ${formatWhen(app.reportAt, now).toLowerCase()}` : 'Aucun rapport reçu',
  });
  return out.map((v) => {
    const bad = app.points.filter((p) => p.rubric === v.id).length;
    const alert = !bad ? '' : v.id === 'jobs' ? v.value : v.id === 'clients' ? v.note : plural(bad, 'point à régler', 'points à régler');
    return { ...v, bad, alert };
  });
}

export function itemsOf(app: AppView, rubric: Rubric, now: number): Item[] {
  const r = app.report;
  switch (rubric) {
    case 'clients':
      return (r?.clients?.items ?? []).map(clientItem);
    case 'jobs':
      return jobsOf(app).map((j) => jobItem(app, j, now));
    case 'features':
      return (r?.features ?? []).map(featureItem);
    case 'health':
      return healthItems(app, now);
    case 'metrics':
      return (r?.metrics ?? []).map((m) => ({
        key: m.id,
        title: m.label,
        sub: '',
        value: formatMetric(m.value, m.unit),
        bad: false,
        facts: [],
      }));
    case 'versions':
      return app.versions.map((v, i) => ({
        key: v.since,
        title: v.version,
        sub: `Vue pour la première fois : ${formatWhen(v.since, now)}`,
        value: i === 0 ? 'En ligne' : '',
        bad: false,
        facts: [
          { label: 'État', value: i === 0 ? 'En ligne' : 'Remplacée' },
          { label: 'Première apparition', value: formatWhen(v.since, now) },
        ],
      }));
    case 'link':
      return [];
  }
}

function clientItem(c: Client): Item {
  return {
    key: c.id,
    title: c.name,
    sub: c.status.label,
    value: c.facts?.[0]?.value ?? '',
    bad: c.status.level !== 'ok',
    ...(c.note ? { message: c.note } : {}),
    gauges: c.gauges ?? [],
    facts: c.facts ?? [],
  };
}

const JOB_STATE: Record<Job['state'], string> = {
  ok: 'Terminée',
  failed: 'En échec',
  running: 'En cours',
  never: 'Jamais lancée',
  suspended: 'Suspendue',
  unknown: 'Sans nouvelles',
};

const RUN_TONE = { ok: 'good', failed: 'bad', running: 'none' } as const;

const UNKNOWN_JOB = 'L’appli ne sait pas quand cette tâche est passée. C’est normal juste après un redémarrage.';

/** Vigie attend un passage qui ne vient pas : c'est le serveur qui en juge. */
const isLate = (app: AppView, j: Job) => j.state !== 'failed' && isBad(app, 'jobs', j.id);

function jobItem(app: AppView, j: Job, now: number): Item {
  const late = isLate(app, j);
  const point = app.points.find((p) => p.rubric === 'jobs' && p.key === j.id);
  const message = point?.why ?? j.detail ?? (j.state === 'unknown' ? UNKNOWN_JOB : undefined);
  return {
    key: j.id,
    title: j.label,
    sub: late ? 'En retard' : (j.detail ?? JOB_STATE[j.state]),
    value: j.lastAt ? formatWhen(j.lastAt, now) : '',
    bad: late || j.state === 'failed',
    ...(message ? { message } : {}),
    facts: [
      { label: 'État', value: JOB_STATE[j.state] },
      { label: 'Dernier passage', value: j.lastAt ? formatWhen(j.lastAt, now) : j.state === 'unknown' ? 'Inconnu' : 'Jamais' },
      ...(j.durationMs === undefined ? [] : [{ label: 'Durée', value: formatDuration(j.durationMs) }]),
      ...(j.failedStep ? [{ label: 'Étape en échec', value: j.failedStep }] : []),
      ...(j.counts
        ? [
            { label: 'Lus', value: formatNumber(j.counts.read) },
            { label: 'Écrits', value: formatNumber(j.counts.written) },
            { label: 'Ignorés', value: formatNumber(j.counts.skipped) },
          ]
        : []),
      ...(j.nextAt ? [{ label: late ? 'Passage attendu' : 'Prochain passage', value: formatWhen(j.nextAt, now) }] : []),
    ],
    runs: (j.runs ?? []).map((r) => ({
      at: r.at,
      when: formatWhen(r.at, now),
      state: JOB_STATE[r.state],
      tone: RUN_TONE[r.state],
      duration: r.durationMs === undefined ? '' : formatDuration(r.durationMs),
    })),
  };
}

const FEATURE_STATE: Record<Feature['state'], string> = { on: 'Active', pilot: 'En pilote', off: 'Coupée' };

function featureItem(f: Feature): Item {
  return {
    key: f.id,
    title: f.label,
    sub: f.detail ?? '',
    value: FEATURE_STATE[f.state],
    bad: false,
    ...(f.detail ? { message: f.detail } : {}),
    facts: [{ label: 'État', value: FEATURE_STATE[f.state] }],
  };
}

function healthItems(app: AppView, now: number): Item[] {
  const out: Item[] = [];
  const b = app.report?.backup;
  if (app.healthUrl) {
    const p = app.probe;
    const bad = isBad(app, 'health', 'probe');
    out.push({
      key: 'probe',
      title: 'Disponibilité',
      sub: !p ? 'Premier contrôle dans les 5 minutes' : p.ok ? 'Répond' : 'Ne répond plus',
      value: app.uptime === null ? '' : formatUptime(app.uptime),
      bad,
      ...(bad ? { message: whyOf(app, 'health', 'probe') } : {}),
      facts: [
        ...(p ? [{ label: 'Dernier contrôle', value: formatWhen(p.at, now) }] : []),
        ...(p?.ok ? [{ label: 'Temps de réponse', value: `${formatNumber(p.ms)} ms` }] : []),
        ...(app.uptime === null ? [] : [{ label: 'Sur 30 jours', value: formatUptime(app.uptime) }]),
        ...app.outages.map((o) => ({
          label: `Coupure, ${formatWhen(o.from, now)}`,
          value: o.to ? duration(Date.parse(o.to) - Date.parse(o.from)) : 'En cours',
        })),
      ],
    });
  }
  if (b) {
    const bad = isBad(app, 'health', 'backup');
    out.push({
      key: 'backup',
      title: 'Sauvegardes',
      sub: b.lastAt ? formatWhen(b.lastAt, now) : 'Aucune',
      value: b.sizeBytes === undefined ? '' : formatSize(b.sizeBytes),
      bad,
      ...(bad ? { message: whyOf(app, 'health', 'backup') } : {}),
      facts: [
        { label: 'Dernière', value: b.lastAt ? formatWhen(b.lastAt, now) : 'Aucune' },
        ...(b.sizeBytes === undefined ? [] : [{ label: 'Taille', value: formatSize(b.sizeBytes) }]),
        { label: 'Copie hors du serveur', value: b.remoteOk ? 'Oui' : 'Non' },
        ...(b.restoreTestedAt
          ? [
              {
                label: 'Restauration testée',
                value: `${formatDay(b.restoreTestedAt, now)}, ${b.restoreOk === false ? 'ratée' : 'réussie'}`,
              },
            ]
          : []),
      ],
    });
  }
  for (const c of app.report?.checks ?? [])
    out.push({
      key: `check:${c.id}`,
      title: c.label,
      sub: c.value,
      value: '',
      bad: c.level !== 'ok',
      facts: [{ label: 'Dernier état', value: c.value }],
    });
  return out;
}

function duration(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

/** Une phrase par état, la même partout. */
export function statusLine(app: AppView): string {
  switch (app.status) {
    case 'ok':
      return 'Tout va bien';
    case 'waiting':
      return 'En attente du premier rapport';
    case 'down':
      return 'Ne répond plus';
    case 'silent':
      return 'Plus de nouvelles';
    case 'attention':
      return plural(app.points.length, 'point à régler', 'points à régler');
  }
}

export const statusTone = (app: AppView): 'good' | 'none' | 'bad' =>
  app.status === 'ok' ? 'good' : app.status === 'waiting' ? 'none' : 'bad';

export function headline(apps: AppView[]): string {
  if (!apps.length) return 'Ajoute ta première appli';
  const named = (list: AppView[], one: (n: string) => string, many: string) =>
    list.length === 1 && list[0] ? one(list[0].name) : `${list.length} ${many}`;
  const down = apps.filter((a) => a.status === 'down');
  if (down.length) return named(down, (n) => `${n} ne répond plus`, 'applis ne répondent plus');
  const silent = apps.filter((a) => a.status === 'silent');
  if (silent.length) return named(silent, (n) => `Plus de nouvelles de ${n}`, 'applis ne donnent plus de nouvelles');
  const points = apps.reduce((n, a) => n + a.points.length, 0);
  if (points) return plural(points, 'point à régler', 'points à régler');
  return apps.every((a) => a.status === 'waiting') ? 'En attente du premier rapport' : 'Tout va bien';
}
