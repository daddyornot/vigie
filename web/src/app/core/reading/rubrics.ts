import type { AppView, Check, Client, Feature, Job, Level, Metric, PlaceView, Rubric, StateChange } from '@contract';
import type { Glyph } from '../../shared/icon';
import { formatAgo, formatDay, formatDecimal, formatDuration, formatNumber, formatSize, formatUptime, formatWhen, plural } from './format';
import { labelOf } from './env';
import type { Link } from './links';
import { median, rhythmOf } from './rhythm';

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
  /** L'état, avec son icône. Sans lui, la fiche montre `sub`. */
  state?: { text: string; tone: Tone; icon?: Glyph };
  /** À quoi sert cette ligne : un texte fixe, qui ne dit rien de l'état. */
  about?: string;
  message?: string;
  /** `text` remplace « 5 sur 6 ». */
  gauges?: { label: string; used: number; max: number; text?: string }[];
  facts: Fact[];
  /** Ce qui s'est passé, du plus récent au plus ancien. */
  history?: { title: string; rows: { when: string; state: string; tone: Tone; duration: string }[] };
  /** Derniers passages d'une tâche, du plus ancien au plus récent : hauteur selon la durée, de 0 à 100. */
  beats?: { height: number; tone: Tone }[];
  /** Titre sous lequel ranger la ligne quand la liste est longue. */
  group?: string;
  /** Sa propre adresse, à la place de celle de l'espace d'exploitation. */
  open?: Link;
  /** À lancer soi-même sur le serveur. */
  commands?: string[];
  /** La rubrique qui en montre l'évolution. */
  trend?: boolean;
}

export type Tone = 'good' | 'bad' | 'none';

export interface Section {
  title: string;
  /** Ce qui demande un geste. */
  bad: boolean;
  items: Item[];
}

/** En dessous, tout se lit d'un coup d'œil : des titres gêneraient. */
const GROUP_FROM = 8;

/** Ce qui cloche d'abord, puis les groupes dans l'ordre des lignes. */
export function sectionsOf(items: Item[]): Section[] {
  const bad = items.filter((i) => i.bad);
  const rest = items.filter((i) => !i.bad);
  const titles = [...new Set(rest.map((i) => i.group ?? ''))];
  if (items.length < GROUP_FROM || titles.length < 2) return items.length ? [{ title: '', bad: false, items: [...bad, ...rest] }] : [];
  return [
    ...(bad.length ? [{ title: 'À régler', bad: true, items: bad }] : []),
    ...titles.map((title) => ({ title, bad: false, items: rest.filter((i) => (i.group ?? '') === title) })),
  ];
}

/** Même délai que le serveur : au-delà, c'est le contrôle externe qui ne passe plus. */
const isStale = (at: string, now: number) => now - Date.parse(at) > 20 * 60_000;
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
    const late = jobs.filter((j) => isLate(app, j, now)).length;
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
  // Déjà triés : le premier est le plus proche.
  const [next] = app.reminders;
  out.push({
    id: 'reminders',
    label: 'Rappels',
    icon: 'reminders',
    value: next ? formatDay(`${next.dueOn}T12:00:00Z`, now) : 'Aucun',
    note: next ? next.title : '',
  });
  out.push({
    id: 'link',
    label: 'Rapports',
    icon: 'link',
    value: app.hasKey ? 'Clé active' : 'Aucune clé',
    note: app.reportAt ? `Rapport ${formatWhen(app.reportAt, now).toLowerCase()}` : 'Aucun rapport reçu',
  });
  return out.map((v) => {
    const bad = app.points.filter((p) => p.rubric === v.id).length;
    const alert = !bad
      ? ''
      : v.id === 'jobs'
        ? v.value
        : v.id === 'clients'
          ? v.note
          : v.id === 'reminders'
            ? `${formatNumber(bad)} à faire`
            : plural(bad, 'point à régler', 'points à régler');
    return { ...v, bad, alert };
  });
}

export function itemsOf(app: AppView, rubric: Rubric, now: number): Item[] {
  const r = app.report;
  switch (rubric) {
    case 'clients':
      return (r?.clients?.items ?? []).map(clientItem);
    case 'jobs':
      return jobItems(app, now);
    case 'features':
      return featureItems(app, now);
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
    case 'reminders':
      return app.reminders.map((m) => ({
        key: `reminder:${m.id}`,
        title: m.title,
        sub: '',
        value: '',
        bad: isBad(app, 'reminders', `reminder:${m.id}`),
        facts: [],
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
const isLate = (app: AppView, j: Job, now: number) =>
  j.state !== 'failed' && j.state !== 'running' && Date.parse(j.nextAt ?? '') < now && isBad(app, 'jobs', j.id);

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Les groupes, du plus fréquent au plus rare. */
const JOB_GROUPS = [
  'Plusieurs fois par heure',
  'Plusieurs fois par jour',
  'Chaque jour',
  'Moins souvent',
  'Sans horaire connu',
  'Suspendues',
] as const;

function jobItems(app: AppView, now: number): Item[] {
  return jobsOf(app)
    .map((j) => {
      const rhythm = rhythmOf(j);
      const group = j.state === 'suspended' ? 'Suspendues' : (rhythm?.group ?? 'Sans horaire connu');
      return { item: jobItem(app, j, rhythm?.text, group, now), rank: JOB_GROUPS.findIndex((g) => g === group), order: rhythm?.order ?? 0 };
    })
    .sort((x, y) => x.rank - y.rank || x.order - y.order)
    .map((x) => x.item);
}

function jobItem(app: AppView, j: Job, rhythm: string | undefined, group: string, now: number): Item {
  const late = isLate(app, j, now);
  const bad = j.state === 'failed' || isBad(app, 'jobs', j.id);
  const point = app.points.find((p) => p.rubric === 'jobs' && p.key === j.id);
  const message = point?.why ?? j.detail ?? (j.state === 'unknown' ? UNKNOWN_JOB : undefined);
  const state = late ? 'En retard' : bad && j.state !== 'failed' ? 'Trop longue' : JOB_STATE[j.state];
  // « Terminée » est le cas normal : répété sur chaque ligne, il cacherait les autres.
  const told = j.state === 'suspended' && j.detail;
  const sub = [bad || j.state !== 'ok' || !(rhythm ?? j.detail) ? (told ? '' : state) : '', told ? '' : rhythm, j.detail]
    .filter(Boolean)
    .join('. ');
  const runs = j.runs ?? [];
  const longest = Math.max(1, ...runs.map((r) => r.durationMs ?? 0));
  const failures = runs.filter((r) => r.state === 'failed').length;
  const usual = runs.length > 2 ? median(runs.flatMap((r) => r.durationMs ?? [])) : null;
  return {
    key: j.id,
    title: j.label,
    sub,
    value: j.lastAt ? capital(formatAgo(j.lastAt, now)) : '',
    bad,
    state: { text: state, tone: bad ? 'bad' : j.state === 'ok' ? 'good' : 'none' },
    group,
    ...(j.description ? { about: j.description } : {}),
    ...(message ? { message } : {}),
    facts: [
      ...(rhythm ? [{ label: 'Rythme', value: rhythm }] : []),
      { label: 'Dernier passage', value: j.lastAt ? formatWhen(j.lastAt, now) : j.state === 'unknown' ? 'Inconnu' : 'Jamais' },
      ...(j.nextAt ? [{ label: late ? 'Passage attendu' : 'Prochain passage', value: formatWhen(j.nextAt, now) }] : []),
      ...(j.durationMs === undefined ? [] : [{ label: 'Durée', value: formatDuration(j.durationMs) }]),
      ...(usual === null ? [] : [{ label: 'Durée habituelle', value: formatDuration(usual) }]),
      ...(j.failedStep ? [{ label: 'Étape en échec', value: j.failedStep }] : []),
      ...(j.counts
        ? [
            { label: 'Lus', value: formatNumber(j.counts.read) },
            { label: 'Écrits', value: formatNumber(j.counts.written) },
            { label: 'Ignorés', value: formatNumber(j.counts.skipped) },
          ]
        : []),
    ],
    ...(runs.length
      ? {
          beats: runs.toReversed().map((r) => ({ height: Math.max(18, ((r.durationMs ?? 0) / longest) * 100), tone: RUN_TONE[r.state] })),
          history: {
            title: failures ? `Derniers passages, dont ${plural(failures, 'échec', 'échecs')}` : 'Derniers passages',
            rows: runs.map((r) => ({
              when: formatWhen(r.at, now),
              state: JOB_STATE[r.state],
              tone: RUN_TONE[r.state],
              duration: r.durationMs === undefined ? '' : formatDuration(r.durationMs),
            })),
          },
        }
      : {}),
  };
}

const changesOf = (app: AppView, item: string): StateChange[] => app.changes.filter((c) => c.item === item);

/**
 * Depuis quand l'état dure. Le tout premier relevé ne dit pas quand il a commencé : « au moins » le précise.
 */
const sinceOf = (at: string, sure: boolean, now: number): string =>
  `${sure ? 'Depuis' : 'Au moins depuis'} ${formatWhen(at, now)
    .toLowerCase()
    .replace(/^(?=\d)/, 'le ')}`;

const FEATURE_STATE = {
  on: { text: 'Active', tone: 'good' },
  pilot: { text: 'En pilote', tone: 'none', icon: 'clients' },
  off: { text: 'Coupée', tone: 'none', icon: 'stop' },
} as const satisfies Record<Feature['state'], Item['state']>;

const OTHERS = 'Autres fonctions';

/** « Avis : invitations » se range sous « Avis » quand plusieurs fonctions commencent ainsi. */
function familyOf(f: Feature, all: Feature[]): string {
  if (f.group) return f.group;
  const prefix = (x: Feature) => x.group ?? x.label.split(' : ')[0] ?? '';
  return all.filter((x) => prefix(x) === prefix(f)).length > 1 ? prefix(f) : OTHERS;
}

function featureItems(app: AppView, now: number): Item[] {
  const all = app.report?.features ?? [];
  const rank = (i: Item) => (i.group === 'Coupées' ? 0 : i.group === 'En pilote' ? 1 : i.group === OTHERS ? 3 : 2);
  return all
    .map((f) => featureItem(app, f, f.state === 'off' ? 'Coupées' : f.state === 'pilot' ? 'En pilote' : familyOf(f, all), now))
    .sort((x, y) => rank(x) - rank(y));
}

function featureItem(app: AppView, f: Feature, group: string, now: number): Item {
  const changes = changesOf(app, `feature:${f.id}`);
  const at = f.since ?? changes[0]?.at;
  const sure = f.since !== undefined || changes.length > 1;
  const since = at ? sinceOf(at, sure, now) : '';
  return {
    key: f.id,
    title: f.label,
    sub: f.detail ?? f.description ?? (sure ? since : ''),
    value: '',
    bad: false,
    state: FEATURE_STATE[f.state],
    group,
    ...(f.description ? { about: f.description } : {}),
    ...(f.detail ? { message: f.detail } : {}),
    facts: [...(since ? [{ label: FEATURE_STATE[f.state].text, value: since }] : []), { label: 'Nom dans l’appli', value: f.id }],
    ...(changes.length > 1
      ? {
          history: {
            title: 'Derniers changements',
            rows: changes.map((c) => {
              const { text, tone } = FEATURE_STATE[c.state as Feature['state']];
              return { when: formatWhen(c.at, now), state: text, tone, duration: '' };
            }),
          },
        }
      : {}),
  };
}

const LEVEL = {
  ok: { text: 'En ordre', tone: 'good' },
  warn: { text: 'À surveiller', tone: 'bad' },
  bad: { text: 'En panne', tone: 'bad' },
} as const satisfies Record<Level, Item['state']>;

/** Les moments où un contrôle n'était pas en ordre, avec leur durée. */
function troublesOf(changes: StateChange[], now: number): NonNullable<Item['history']>['rows'] {
  return changes.flatMap((c, i) => {
    if (c.state === 'ok') return [];
    const end = changes[i - 1];
    return [
      {
        when: formatWhen(c.at, now),
        state: LEVEL[c.state as Level].text,
        tone: 'bad' as const,
        duration: end ? duration(Date.parse(end.at) - Date.parse(c.at)) : 'En cours',
      },
    ];
  });
}

/** Ce qui peut encore repartir juste après un redémarrage du serveur. Comme côté serveur. */
const STARTING = ['containers', 'internal'];

/** Le script posé sur le serveur : sa version, et de quoi le mettre à jour soi-même. */
function scriptItem(app: AppView): Item[] {
  const s = app.server;
  if (!s) return [];
  const bad = isBad(app, 'health', 'script');
  return [
    {
      key: 'script',
      title: 'Script vigie',
      sub: s.unsure ? 'Vigie n’arrive plus à savoir s’il est à jour' : '',
      value: s.script ?? 'Sans numéro',
      bad,
      about: 'Ce qui envoie l’état du serveur. Vigie ne le met jamais à jour toute seule.',
      ...(bad ? { message: whyOf(app, 'health', 'script') } : {}),
      ...(s.update
        ? {
            commands: [s.update.command, 'vigie version'],
            open: { name: `ce qui change dans la ${s.update.version}`, url: s.update.notes },
          }
        : {}),
      facts: [
        { label: 'Version', value: s.script ?? 'Sans numéro, donc ancienne' },
        ...(s.update ? [{ label: 'Dernière version', value: s.update.version }] : []),
      ],
    },
  ];
}

/** Visible seulement quand elle est active : le reste du temps, il n'y a rien à en dire. */
function maintenanceItem(app: AppView): Item[] {
  if (!app.report?.server?.maintenance?.active) return [];
  const why = whyOf(app, 'health', 'maintenance');
  return [
    {
      key: 'maintenance',
      title: 'Maintenance',
      sub: why || 'Active en ce moment',
      value: '',
      bad: isBad(app, 'health', 'maintenance'),
      about: 'Le serveur dit que sa page de maintenance est active. Tes visiteurs la voient à la place de tes sites.',
      facts: [{ label: 'État', value: 'Active' }],
    },
  ];
}

function checkItem(app: AppView, c: Check, now: number): Item {
  // Le serveur dit lui-même depuis quand il attend : nos relevés, plus récents, le contrediraient.
  const changes = c.id === 'reboot' && app.server ? [] : changesOf(app, `check:${c.id}`);
  const troubles = troublesOf(changes, now);
  const since = changes[0] ? sinceOf(changes[0].at, changes.length > 1, now) : '';
  const first = changes.at(-1);
  // Une mesure en % de même identifiant est la même chose, suivie dans le temps.
  const metric = app.report?.metrics?.find((m) => m.id === c.id && m.unit === 'percent');
  const booting = STARTING.includes(c.id) && c.level !== 'ok' && app.server?.boot?.over === false;
  const speed = c.ms === undefined ? '' : `${formatNumber(c.ms)} ms`;
  return {
    key: `check:${c.id}`,
    title: c.label,
    sub: speed && c.level === 'ok' && c.value === 'Répond' ? `Répond en ${speed}` : c.value,
    value: '',
    bad: c.level !== 'ok',
    state: booting ? { text: 'Démarre peut-être encore', tone: 'bad' } : LEVEL[c.level],
    ...(c.description ? { about: c.description } : {}),
    ...(metric
      ? { gauges: [{ label: metric.label, used: metric.value, max: 100, text: formatMetric(metric.value, metric.unit) }], trend: true }
      : {}),
    facts: [
      // La jauge dit déjà la valeur.
      ...(metric && c.level === 'ok' ? [] : [{ label: 'Résultat', value: c.value }]),
      ...(speed ? [{ label: 'Temps de réponse', value: speed }] : []),
      ...(c.facts ?? []),
      ...(since ? [{ label: LEVEL[c.level].text, value: since }] : []),
      ...(app.reportAt ? [{ label: 'Dernier contrôle', value: formatWhen(app.reportAt, now) }] : []),
      ...(first && !troubles.length ? [{ label: 'Incidents', value: `Aucun depuis le ${formatDay(first.at, now)}` }] : []),
    ],
    ...(troubles.length ? { history: { title: 'Incidents relevés', rows: troubles } } : {}),
  };
}

function placeItem(app: AppView, place: PlaceView, now: number): Item {
  const p = place.probe;
  const key = `place:${place.id}`;
  // Contrôle arrêté : le point « probe » le dit déjà, et cette réponse n'est plus sûre.
  const stale = p !== null && isStale(p.at, now);
  const bad = isBad(app, 'health', key);
  const changes = changesOf(app, key);
  const troubles = troublesOf(changes, now);
  const first = changes.at(-1);
  const speed = p?.ok ? `${formatNumber(p.ms)} ms` : '';
  const state: Item['state'] = !p
    ? undefined
    : bad
      ? LEVEL.bad
      : stale
        ? { text: 'À vérifier', tone: 'bad' }
        : p.gated
          ? { text: 'Connexion demandée', tone: 'none', icon: 'key' }
          : LEVEL.ok;
  return {
    key,
    title: place.name,
    sub: !p ? 'Premier contrôle dans les 5 minutes' : p.ok ? `Répond en ${speed}` : 'Ne répond plus',
    value: '',
    bad,
    ...(state ? { state } : {}),
    about: place.ops ? 'L’espace d’exploitation de l’appli.' : 'Une autre adresse de l’appli.',
    ...(bad
      ? { message: whyOf(app, 'health', key) }
      : p?.gated && !stale
        ? { message: 'Une page de connexion ou un renvoi répond. Vigie ne voit pas ce qu’il y a derrière.' }
        : {}),
    open: { name: place.name, url: place.url },
    facts: [
      ...(p ? [{ label: 'Dernier contrôle', value: formatWhen(p.at, now) }] : []),
      ...(speed ? [{ label: 'Temps de réponse', value: speed }] : []),
      ...(first && !troubles.length ? [{ label: 'Coupures', value: `Aucune depuis le ${formatDay(first.at, now)}` }] : []),
    ],
    ...(troubles.length ? { history: { title: 'Dernières coupures', rows: troubles } } : {}),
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
      sub: [
        !p ? 'Premier contrôle dans les 5 minutes' : p.ok ? `Répond en ${formatNumber(p.ms)} ms` : 'Ne répond plus',
        app.uptime === null ? '' : `${formatUptime(app.uptime)} sur 30 jours`,
      ]
        .filter(Boolean)
        .join('. '),
      value: '',
      bad,
      ...(p ? { state: bad ? { text: p.ok ? 'À vérifier' : 'En panne', tone: 'bad' as const } : LEVEL.ok } : {}),
      about: 'Vigie ouvre l’adresse de l’appli de l’extérieur, comme un visiteur, toutes les 5 minutes.',
      ...(bad ? { message: whyOf(app, 'health', 'probe') } : {}),
      facts: [
        ...(p ? [{ label: 'Dernier contrôle', value: formatWhen(p.at, now) }] : []),
        ...(p?.ok ? [{ label: 'Temps de réponse', value: `${formatNumber(p.ms)} ms` }] : []),
        ...(app.uptime === null ? [] : [{ label: 'Sur 30 jours', value: formatUptime(app.uptime) }]),
        ...(app.uptime !== null && !app.outages.length ? [{ label: 'Coupures', value: 'Aucune récente' }] : []),
      ],
      ...(app.outages.length
        ? {
            history: {
              title: 'Dernières coupures',
              rows: app.outages.map((o) => ({
                when: formatWhen(o.from, now),
                state: 'En panne',
                tone: 'bad' as const,
                duration: o.to ? duration(Date.parse(o.to) - Date.parse(o.from)) : 'En cours',
              })),
            },
          }
        : {}),
      trend: true,
    });
  }
  const c = app.certificate;
  if (app.healthUrl && c) {
    const bad = isBad(app, 'health', 'certificate');
    const until = formatDay(c.to, now);
    out.push({
      key: 'certificate',
      title: 'Certificat',
      sub: Date.parse(c.to) > now ? `Valable jusqu’au ${until}` : `Expiré le ${until}`,
      value: '',
      bad,
      state: bad ? { text: 'À renouveler', tone: 'bad' } : LEVEL.ok,
      about: 'Il prouve aux navigateurs que le site est bien le tien. Sans lui, ils bloquent la page. Vigie relit sa date chaque jour.',
      ...(bad ? { message: whyOf(app, 'health', 'certificate') } : {}),
      facts: [
        { label: 'Valable depuis', value: formatDay(c.from, now) },
        { label: 'Valable jusqu’au', value: until },
      ],
    });
  }
  out.push(...app.places.filter((p) => p.watched).map((p) => placeItem(app, p, now)));
  if (b) {
    const bad = isBad(app, 'health', 'backup');
    const size = b.sizeBytes === undefined ? '' : formatSize(b.sizeBytes);
    out.push({
      key: 'backup',
      title: 'Sauvegardes',
      sub: b.lastAt ? [formatWhen(b.lastAt, now), size, b.remoteOk ? 'copiée hors du serveur' : ''].filter(Boolean).join(', ') : 'Aucune',
      value: '',
      bad,
      state: bad ? { text: 'À régler', tone: 'bad' } : LEVEL.ok,
      ...(bad ? { message: whyOf(app, 'health', 'backup') } : {}),
      facts: [
        { label: 'Dernière', value: b.lastAt ? formatWhen(b.lastAt, now) : 'Aucune' },
        { label: 'Attendue', value: `Toutes les ${formatDecimal(b.maxAgeHours)} h` },
        ...(size ? [{ label: 'Taille', value: size }] : []),
        { label: 'Copie hors du serveur', value: b.remoteOk ? 'Oui' : 'Non' },
        ...(b.restoreTestedAt
          ? [
              {
                label: 'Restauration testée',
                value: `${formatDay(b.restoreTestedAt, now)}, ${b.restoreOk === false ? 'ratée' : 'réussie'}`,
              },
            ]
          : [{ label: 'Restauration testée', value: 'Pas indiqué' }]),
      ],
    });
  }
  const startedAt = app.report?.startedAt;
  if (startedAt) {
    const bad = isBad(app, 'health', 'restarts');
    const boot = app.server?.boot;
    const waits = boot && !boot.over ? `Vigie attend jusqu’à ${formatWhen(boot.until, now).toLowerCase()} que tout reparte` : '';
    out.push({
      key: 'restarts',
      title: 'Dernier démarrage',
      sub: waits,
      value: capital(formatAgo(startedAt, now)),
      bad,
      about: app.server
        ? 'Un serveur qui redémarre sans raison manque souvent de mémoire, ou son hébergeur a eu une panne.'
        : 'Une appli qui redémarre sans raison manque souvent de mémoire, ou plante.',
      ...(bad ? { message: whyOf(app, 'health', 'restarts') } : {}),
      facts: [
        { label: app.server ? 'Démarré' : 'Démarrée', value: formatWhen(startedAt, now) },
        ...(app.report?.checks?.find((c) => app.server && c.id === 'uptime')?.facts ?? []),
        { label: 'Redémarrages en 6 h', value: app.restarts ? String(app.restarts) : 'Aucun' },
      ],
    });
  }
  for (const [key, title, version] of [
    ['java', 'Java', app.report?.runtime?.java],
    ['springBoot', 'Spring Boot', app.report?.runtime?.springBoot],
  ] as const) {
    if (!version) continue;
    const bad = isBad(app, 'health', `support:${key}`);
    out.push({
      key: `support:${key}`,
      title,
      sub: '',
      value: version,
      bad,
      about: 'La version qui fait tourner l’appli. Vigie prévient avant la fin de ses mises à jour de sécurité.',
      ...(bad ? { message: whyOf(app, 'health', `support:${key}`) } : {}),
      facts: [
        { label: 'Version', value: version },
        ...(key === 'springBoot' && app.report?.runtime?.starter ? [{ label: 'Starter Vigie', value: app.report.runtime.starter }] : []),
      ],
    });
  }
  // « Dernier démarrage » dit déjà ce que dit « En marche ».
  const checks = (app.report?.checks ?? []).filter((c) => !(app.server && startedAt && c.id === 'uptime'));
  return [...out, ...maintenanceItem(app), ...scriptItem(app), ...checks.map((c) => checkItem(app, c, now))];
}

/** Une phrase au-dessus de la liste : ce qu'elle dit en gros, et le prochain fait à attendre. */
export function summaryOf(app: AppView, rubric: Rubric, now: number): string {
  const r = app.report;
  if (rubric === 'jobs') {
    const jobs = jobsOf(app);
    const next = jobs
      .filter((j) => j.nextAt && j.state !== 'suspended' && Date.parse(j.nextAt) > now)
      .sort((x, y) => Date.parse(x.nextAt ?? '') - Date.parse(y.nextAt ?? ''))[0];
    const count = jobs.length ? `${plural(jobs.length, 'tâche', 'tâches')}.` : '';
    return next?.nextAt ? `${count} Prochaine : ${next.label}, ${formatWhen(next.nextAt, now).toLowerCase()}.` : count;
  }
  if (rubric === 'features' && r?.features?.length) {
    const count = (state: Feature['state']) => r.features?.filter((f) => f.state === state).length ?? 0;
    const parts = [
      plural(count('on'), 'active', 'actives'),
      ...(count('pilot') ? [`${formatNumber(count('pilot'))} en pilote`] : []),
      ...(count('off') ? [plural(count('off'), 'coupée', 'coupées')] : []),
    ];
    const last = app.changes.find((c) => c.item.startsWith('feature:') && changesOf(app, c.item).length > 1);
    const label = r.features.find((f) => `feature:${f.id}` === last?.item)?.label;
    return `${plural(r.features.length, 'fonction', 'fonctions')} : ${parts.join(', ')}.${last && label ? ` Dernier changement : ${label}, ${formatWhen(last.at, now).toLowerCase()}.` : ''}`;
  }
  if (rubric === 'health') {
    const items = healthItems(app, now);
    const bad = app.points.filter((p) => p.rubric === 'health').length;
    if (!items.length || (!r && !app.probe && !app.places.some((p) => p.probe))) return '';
    // Derrière une page de connexion, ou pas encore vérifié : on ne sait pas si c'est en ordre.
    const sure = app.places.every((p) => !p.watched || (p.probe?.ok && !p.probe.gated));
    const age = app.reportAt ? ` Dernier rapport ${formatAgo(app.reportAt, now)}.` : '';
    return `${plural(items.length, 'contrôle', 'contrôles')}, ${bad ? `dont ${formatNumber(bad)} à régler` : sure ? 'tous en ordre' : 'aucun à régler'}${app.status === 'silent' ? ' au dernier rapport' : ''}.${age}`;
  }
  return '';
}

function duration(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

/** Une phrase par état, la même partout. */
export function statusLine(app: AppView): string {
  switch (app.status) {
    case 'ok':
      return app.reportAt ? 'Tout va bien' : 'Le site répond';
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

/** De quand datent les nouvelles : du rapport, ou du contrôle externe pour une appli sans rapport. */
export function newsLine(app: AppView, since: (iso: string) => string): string {
  if (app.reportAt) return `Rapport ${since(app.reportAt)}`;
  return app.probe ? `Contrôlée ${since(app.probe.at)}` : 'Aucun rapport reçu';
}

export const statusTone = (app: AppView): 'good' | 'none' | 'bad' =>
  app.status === 'ok' ? 'good' : app.status === 'waiting' ? 'none' : 'bad';

export function headline(apps: AppView[]): string {
  if (!apps.length) return 'Ajoute ta première appli';
  const named = (list: AppView[], one: (n: string) => string, many: string) =>
    list.length === 1 && list[0] ? one(labelOf(list[0])) : `${list.length} ${many}`;
  const down = apps.filter((a) => a.status === 'down');
  if (down.length) return named(down, (n) => `${n} ne répond plus`, 'applis ne répondent plus');
  const silent = apps.filter((a) => a.status === 'silent');
  if (silent.length) return named(silent, (n) => `Plus de nouvelles de ${n}`, 'applis ne donnent plus de nouvelles');
  const points = apps.reduce((n, a) => n + a.points.length, 0);
  if (points) {
    const staging = apps.every((a) => !a.points.length || a.env === 'staging');
    return `${plural(points, 'point à régler', 'points à régler')}${staging ? ' en staging' : ''}`;
  }
  const ok = apps.filter((a) => a.status === 'ok');
  if (!ok.length) return 'En attente du premier rapport';
  // « Tout va bien » engage : il faut le rapport de chaque appli, pas seulement un site qui répond.
  if (ok.every((a) => a.reportAt)) return 'Tout va bien';
  return ok.some((a) => a.reportAt) ? 'Rien à régler' : ok.length > 1 ? 'Tes sites répondent' : 'Ton site répond';
}
