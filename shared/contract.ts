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
  /** Quand l'appli a démarré. Vigie y voit les redémarrages. */
  startedAt?: string;
  /** Ce qui fait tourner l'appli. Vigie prévient avant la fin des mises à jour de sécurité. */
  runtime?: { java?: string; springBoot?: string; starter?: string };
  /** Envoyé par `vigie server`. `expected` : combien de conteneurs et d'adresses internes doivent tourner. */
  server?: ServerReport;
  checks?: Check[];
  backup?: Backup;
  jobs?: Job[];
  features?: Feature[];
  /** Pour les applis qui ont des clients à gérer. `label` est leur nom au pluriel, par exemple « Clubs ». */
  clients?: { label: string; items: Client[] };
  metrics?: Metric[];
  /** Usage depuis le rapport précédent, par exemple 12 « pages vues ». */
  activity?: { label: string; count: number };
  /**
   * Où régler chaque rubrique dans l'espace d'exploitation. Seulement un chemin, comme « /exploitation/taches » : le site,
   * lui, se règle dans Vigie. Une clé volée ne peut donc mener nulle part ailleurs.
   */
  pages?: Partial<Record<PageRubric, string>>;
}

/** Un champ absent veut dire que le script ne sait pas, jamais que tout va bien. */
export interface ServerReport {
  script?: string;
  expected?: number;
  /** `next` : un noyau plus récent, installé mais pas démarré. `spare` : celui qui reste si le prochain ne démarre pas. */
  kernel?: { running: string; next?: string | null; spare?: string | null };
  /** Place prise dans /boot, en %. */
  bootDisk?: number;
  deploy?: Signal;
  maintenance?: Signal;
  /** Des paquets s'installent en ce moment. */
  installing?: boolean;
  /** Un redémarrage est attendu. `security` : vérifié sur le serveur, un de ces paquets vient du dépôt de sécurité. */
  needs?: { since?: string; packages?: string[]; security?: boolean };
}

export interface Signal {
  active: boolean;
  since?: string;
}

export const PAGE_RUBRICS = ['clients', 'jobs', 'features', 'health'] as const;
export type PageRubric = (typeof PAGE_RUBRICS)[number];

// ---------- Ce que l'écran reçoit ----------

export type AppStatus = 'ok' | 'attention' | 'down' | 'silent' | 'waiting';
export type Rubric = 'clients' | 'jobs' | 'features' | 'health' | 'metrics' | 'versions' | 'reminders' | 'link';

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
  /** L'adresse principale. Si elle ne répond plus, l'appli est en panne. */
  healthUrl: string | null;
  /** Absent : production à l'ajout, inchangé à la modification. */
  env?: Env;
  /** Les autres adresses, dans l'ordre. Absent : inchangées. */
  places?: PlaceInput[];
  /** Pour un serveur : ce qu'il faut faire avant et après l'avoir redémarré. Absent : inchangé. */
  rebootSteps?: string | null;
  /** Pour un serveur : minutes laissées à ses conteneurs pour repartir. Absent : inchangé. */
  bootMinutes?: number;
  /** Pour un serveur : minutes sans nouvelles avant de dire qu'il n'est pas revenu. Absent : inchangé. */
  returnMinutes?: number;
  /** Pour un serveur : de quoi remplir sa page « Redémarrage ». Absent : inchangé. */
  rebootPlan?: RebootPlan;
}

export const REBOOT_COMMANDS = ['backup', 'maintenanceOn', 'reboot', 'check', 'maintenanceOff', 'restore'] as const;
export type RebootCommand = (typeof REBOOT_COMMANDS)[number];

/** Réglé par la personne. Vigie affiche ces commandes, elle n'en lance aucune et n'en invente pas. */
export interface RebootPlan {
  /** Identifiants des applis qui tournent sur ce serveur. */
  hosts: string[];
  /** Sauvegardes à regarder : l'identifiant d'une appli, ou « appli/tâche ». */
  backups: string[];
  /** Vigie elle-même tourne sur ce serveur : elle s'éteindra avec lui. */
  self: boolean;
  /** `null` : pas réglée. */
  commands: Record<RebootCommand, string | null>;
  /** Ce que la commande de contrôle doit montrer. */
  expected: string | null;
  /** La console de l'hébergeur. */
  console: string | null;
}

/** `ok` est vérifié, `no` bloque, `hand` est inconnu, `old` était déjà en panne avant. */
export type RebootState = 'ok' | 'no' | 'hand' | 'old';
export interface RebootCheck {
  id: string;
  state: RebootState;
  label: string;
  text: string;
}
export type RebootCase = 'deploy' | 'broken' | 'backup' | 'long' | 'library' | 'kernel' | 'unknown';

/** Tout ce que Vigie sait dire d'un redémarrage : avant, pendant, après. */
export interface RebootView {
  /** `null` : aucun redémarrage attendu. */
  need: {
    since: string | null;
    packages: string[];
    priority: { level: 'soon' | 'week' | 'calm'; label: string; why: string };
    /** Vrai seulement si c'est vérifié. */
    security: boolean;
  } | null;
  kernel: { running: string; next?: string | null; spare?: string | null } | null;
  /** Les situations reconnues, de la plus bloquante à la plus ordinaire. */
  cases: RebootCase[];
  verdict: { state: RebootState; title: string; why: string };
  checks: RebootCheck[];
  tip: string;
  /** Un redémarrage annoncé. `late` : le délai est passé sans nouvelles. */
  asked: { at: string; until: string; late: boolean; told: boolean } | null;
  /** Le dernier redémarrage, comparé à l'état d'avant. Gardé un jour. */
  after: { at: string; over: boolean; verdict: RebootView['verdict']; rows: RebootCheck[]; maintenance: 'on' | 'off' | 'unknown' } | null;
}

/** Une version plus récente du script « vigie ». Vigie donne la commande, elle ne la lance jamais. */
export interface ScriptUpdate {
  version: string;
  /** Une faille est corrigée depuis la version du serveur. */
  security: boolean;
  command: string;
  notes: string;
}

export interface ServerView {
  /** `null` : un script d'avant les numéros de version. */
  script: string | null;
  update: ScriptUpdate | null;
  /** Vigie n'arrive plus à savoir quelle est la dernière version. */
  unsure: boolean;
  /** Un redémarrage pas encore annoncé. `over` : le délai est passé et un rapport est arrivé depuis. */
  boot: { at: string; until: string; over: boolean } | null;
}

/** Une autre adresse de l'appli : espace d'exploitation, administration… */
export interface PlaceInput {
  name: string;
  url: string;
  /** Vigie l'ouvre toutes les 5 minutes. Sinon, ce n'est qu'un lien. */
  watched: boolean;
  /** L'espace d'exploitation, où mènent les points à régler. Un seul par appli. */
  ops: boolean;
}

export interface PlaceView extends PlaceInput {
  id: string;
  /** `gated` : une page de connexion ou un renvoi a répondu. Vigie ne voit pas ce qu'il y a derrière. */
  probe: { at: string; ok: boolean; gated: boolean; ms: number } | null;
}

/** Ce qui est à refaire de temps en temps, par exemple tester une restauration. */
export interface ReminderInput {
  title: string;
  everyMonths: number;
  /** Prochaine échéance, par exemple « 2026-12-24 ». */
  dueOn: string;
}

export interface ReminderView extends ReminderInput {
  id: number;
  doneAt: string | null;
}

/** Un rappel fait, gardé comme preuve. */
export interface ProofView {
  id: number;
  title: string;
  at: string;
  /** Ce qui a été constaté, par exemple « 4 minutes, rien de perdu ». */
  note: string | null;
}

/** Ce qui a réglé un problème, gardé pour la prochaine fois. */
export interface NoteView {
  id: number;
  /** La rubrique puis la clé du point, par exemple « jobs/factures ». */
  item: string;
  at: string;
  text: string;
}

/** Ce que Vigie voit d'une adresse avant de la surveiller. */
export type Look = { ok: true; url: string; name: string; ms: number; certificateTo: string | null } | { ok: false; why: string };

/** Les faits d'un mois (UTC) pour une appli. */
export interface MonthView {
  /** Par exemple « 2026-12 ». */
  month: string;
  /** Contrôles externes, `null` s'il n'y en a pas eu. `days` : nombre de jours contrôlés, `since` : le premier. */
  probes: { total: number; good: number; days: number; since: string } | null;
  /** Coupures de l'adresse principale (`name` à null) et des autres. */
  outages: { name: string | null; from: string; to: string | null }[];
  /** Suivi des sauvegardes, `null` si l'appli n'en parle pas ce mois-là. `since` : depuis quand, si c'est en cours de mois. */
  backup: { since: string | null; troubles: { from: string; to: string | null }[] } | null;
  proofs: ProofView[];
  versions: { version: string; since: string }[];
  activity: { label: string; count: number } | null;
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
  places: PlaceView[];
  reminders: ReminderView[];
  /** Ce qui a été fait, du plus récent au plus ancien. */
  proofs: ProofView[];
  /** Ce qui a déjà réglé un problème, du plus récent au plus ancien. */
  notes: NoteView[];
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
  /** Dates du certificat de l'adresse principale, `null` si Vigie n'a pas pu les lire. */
  certificate: { from: string; to: string } | null;
  /** Redémarrages des 6 dernières heures, sans compter ceux d'une nouvelle version. */
  restarts: number;
  rebootSteps: string | null;
  bootMinutes: number;
  returnMinutes: number;
  rebootPlan: RebootPlan;
  /** `null` si ce n'est pas un serveur. */
  reboot: RebootView | null;
  /** `null` si ce n'est pas un serveur suivi par `vigie server`. */
  server: ServerView | null;
  /** Part des contrôles réussis sur 30 jours, entre 0 et 1. */
  uptime: number | null;
  outages: { from: string; to: string | null }[];
  /** 24 valeurs, de la plus ancienne heure à l'heure en cours. `usual` : le total d'un jour ordinaire, `null` si trop tôt. */
  activity: { label: string; hours: number[]; usual?: number | null } | null;
  versions: { version: string; since: string }[];
  /** Derniers changements d'état relevés par Vigie, du plus récent au plus ancien. */
  changes: StateChange[];
}

export interface StateChange {
  /** « feature: » ou « check: » puis l'identifiant du rapport, « place: » puis celui de l'adresse, ou « backup ». */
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
  /** Appareils qui reçoivent les notifications : une empreinte de chacun, jamais son adresse. */
  devices: string[];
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
