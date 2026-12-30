/** Types échangés entre les applis, le serveur et l'écran. Aucun code ici : seulement des formes. */

export type Level = 'ok' | 'warn' | 'bad';

// ---------- Ce qu'une appli envoie ----------

export interface Check {
  id: string;
  label: string;
  level: Level;
  value: string;
  /** Ce que ce contrôle vérifie. Un texte fixe. */
  description?: string;
  /** Temps mis par le contrôle. */
  ms?: number;
  facts?: { label: string; value: string }[];
}

export interface Backup {
  lastAt: string | null;
  /** Au-delà de cet âge, la sauvegarde est en retard. */
  maxAgeHours: number;
  remoteOk: boolean;
  sizeBytes?: number;
  restoreTestedAt?: string;
  restoreOk?: boolean;
}

export interface Job {
  id: string;
  label: string;
  /** `unknown` : l'appli ne sait pas, par exemple après un redémarrage. À ne pas confondre avec `never`. */
  state: 'ok' | 'failed' | 'running' | 'never' | 'suspended' | 'unknown';
  detail?: string;
  /** À quoi sert la tâche. Un texte fixe. */
  description?: string;
  lastAt?: string;
  nextAt?: string;
  /** Durée du dernier passage. */
  durationMs?: number;
  /** Éléments traités au dernier passage. */
  counts?: { read: number; written: number; skipped: number };
  /** Étape où le dernier passage s'est arrêté. */
  failedStep?: string;
  /** Derniers passages, du plus récent au plus ancien. */
  runs?: JobRun[];
}

export interface JobRun {
  at: string;
  state: 'ok' | 'failed' | 'running';
  durationMs?: number;
}

export interface Feature {
  id: string;
  label: string;
  state: 'on' | 'pilot' | 'off';
  /** Ce qui explique l'état du moment, par exemple « Ouverte à 2 clubs ». */
  detail?: string;
  /** Ce que la fonction change pour les visiteurs. Un texte fixe. */
  description?: string;
  /** Nom de la famille où la ranger, par exemple « Paiements ». */
  group?: string;
  /** Dernier changement connu de l'appli. Sans lui, Vigie se fie à ses propres relevés. */
  since?: string;
}

export interface Client {
  id: string;
  name: string;
  status: { label: string; level: Level };
  note?: string;
  gauges?: { label: string; used: number; max: number }[];
  facts?: { label: string; value: string }[];
}

/** Un nombre à suivre dans le temps. Vigie en garde la dernière valeur de chaque jour, sous cet identifiant. */
export interface Metric {
  id: string;
  label: string;
  value: number;
  unit: 'count' | 'percent' | 'bytes';
}

export interface Report {
  v: 1;
  version: string;
  checks?: Check[];
  backup?: Backup;
  jobs?: Job[];
  features?: Feature[];
  /** Pour les applis qui ont des clients à gérer. `label` est leur nom au pluriel, par exemple « Clubs ». */
  clients?: { label: string; items: Client[] };
  metrics?: Metric[];
  /** Usage depuis le rapport précédent, par exemple 12 « pages vues ». */
  activity?: { label: string; count: number };
}

// ---------- Ce que l'écran reçoit ----------

export type AppStatus = 'ok' | 'attention' | 'down' | 'silent' | 'waiting';
export type Rubric = 'clients' | 'jobs' | 'features' | 'health' | 'metrics' | 'versions' | 'link';

export const COLORS = ['terre', 'miel', 'rose', 'sauge', 'ciel', 'lilas', 'menthe', 'corail', 'ardoise'] as const;
export type Color = (typeof COLORS)[number];

export const ICONS = ['lune', 'raquette', 'flacon', 'tasse', 'feuille', 'route', 'photo', 'facture'] as const;
export type IconName = (typeof ICONS)[number];

export const ENVS = ['production', 'staging'] as const;
export type Env = (typeof ENVS)[number];

export interface AppInput {
  name: string;
  color: Color;
  icon: IconName;
  healthUrl: string | null;
  /** Absent : production à l'ajout, inchangé à la modification. */
  env?: Env;
}

export interface Point {
  appId: string;
  rubric: Rubric;
  key: string;
  title: string;
  why: string;
  /** 3 : l'appli est touchée ; 2 : à régler vite ; 1 : à surveiller. */
  weight: 1 | 2 | 3;
}

export interface AppView extends AppInput {
  id: string;
  env: Env;
  status: AppStatus;
  points: Point[];
  report: Report | null;
  /** Scripts planifiés suivis à part du rapport, par `vigie run`. */
  scripts: Job[];
  reportAt: string | null;
  refusal: { at: string; why: string } | null;
  /** Champs du dernier rapport que Vigie ne connaît pas. Leur contenu n'est pas gardé. */
  ignored: string[];
  hasKey: boolean;
  keyAt: string | null;
  probe: { at: string; ok: boolean; ms: number } | null;
  /** Part des contrôles réussis sur 30 jours, entre 0 et 1. */
  uptime: number | null;
  outages: { from: string; to: string | null }[];
  /** 24 valeurs, de la plus ancienne heure à l'heure en cours. */
  activity: { label: string; hours: number[] } | null;
  versions: { version: string; since: string }[];
  /** Derniers changements d'état relevés par Vigie, du plus récent au plus ancien. */
  changes: StateChange[];
}

export interface StateChange {
  /** « feature: » ou « check: », puis l'identifiant du rapport. */
  item: string;
  state: Feature['state'] | Level;
  at: string;
}

/** Le relevé d'un jour (UTC). Un jour sans aucune donnée est absent de la liste. */
export interface DayView {
  /** Par exemple « 2026-12-24 ». */
  day: string;
  metrics: Record<string, Omit<Metric, 'id'>>;
  /** Total du jour, `null` si l'appli n'en envoie pas. */
  activity: number | null;
  /** Contrôles externes du jour, `null` s'il n'y en a pas eu. */
  probes: { total: number; good: number } | null;
}

export interface State {
  now: string;
  apps: AppView[];
}

export interface LogEntry {
  id: number;
  at: string;
  appId: string | null;
  appName: string | null;
  text: string;
}

/** Les canaux et ce qu'il faut saisir pour les régler. Les valeurs déjà réglées ne sont jamais envoyées à l'écran. */
export interface Notifications {
  /** Noms des canaux qui préviennent. */
  channels: string[];
  setups: ChannelSetup[];
  /** Faux si le serveur n'a pas de quoi protéger un réglage : il faut relancer la mise en ligne. */
  canSave: boolean;
}

export interface ChannelSetup {
  id: string;
  name: string;
  help: string;
  link?: { url: string; label: string };
  fields: ChannelField[];
  /** `here` : réglé dans Vigie. `server` : réglé chez l'hébergeur. `broken` : illisible, à refaire. `null` : pas réglé. */
  set: 'here' | 'server' | 'broken' | null;
}

export interface ChannelField {
  name: string;
  label: string;
  placeholder: string;
  optional?: boolean;
}

/** Réglé, ou une adresse à ouvrir avant de redemander. */
export type Connection = { done: true } | { done: false; open: string };

export interface Delivery {
  channel: string;
  /** `null` si le message est parti. */
  error: string | null;
}
