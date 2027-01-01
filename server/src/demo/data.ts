import type { AppInput, Job, ReminderInput, Report } from '../../../shared/contract.ts';
import { hashKey, newKey } from '../domain/keys.ts';
import { dayOf } from '../domain/reminder.ts';
import type { Store } from '../store/store.ts';

/** Données entièrement inventées, pour développer et montrer l'écran sans toucher aux vraies applis. */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Le même pour tous les rapports : un démarrage qui change serait un redémarrage. */
const STARTED = new Date(Date.now() - 9 * DAY).toISOString();

/** Une tâche d'une longue liste : son rythme, ses 5 derniers passages et une durée qui varie un peu. */
const routine = (now: number, id: string, label: string, every: number, ago: number, durationMs: number): Job => {
  const runs = [0, 1, 2, 3, 4].map((n) => ({
    at: new Date(now - ago - n * every).toISOString(),
    state: 'ok' as const,
    durationMs: Math.round(durationMs * (1 + 0.35 * Math.sin(n * 2 + label.length))),
  }));
  return {
    id,
    label,
    state: 'ok',
    lastAt: runs[0]?.at ?? '',
    nextAt: new Date(now - ago + every).toISOString(),
    durationMs: runs[0]?.durationMs ?? durationMs,
    runs,
  };
};

const boutique = (now: number): Report => {
  const at = (ms: number) => new Date(now - ms).toISOString();
  return {
    v: 1,
    version: '1.13.0',
    startedAt: STARTED,
    activity: { label: 'pages vues', count: 6 },
    backup: {
      lastAt: at(47 * MIN),
      maxAgeHours: 2,
      remoteOk: true,
      sizeBytes: 432_013_312,
      restoreTestedAt: at(23 * DAY),
      restoreOk: true,
    },
    checks: [
      {
        id: 'db',
        label: 'Base de données',
        level: 'ok',
        value: 'Répond',
        ms: 4,
        description: 'Commandes, comptes et stocks. Sans elle, la boutique est à l’arrêt.',
      },
      {
        id: 'disk',
        label: 'Disque',
        level: 'ok',
        value: '41 % utilisé',
        description: 'Place prise sur le disque du serveur.',
        facts: [{ label: 'Libre', value: '47 Go sur 80' }],
      },
      { id: 'accounts', label: 'Connexion des comptes', level: 'ok', value: 'Répond', ms: 38 },
      { id: 'stripe', label: 'Paiements Stripe', level: 'ok', value: 'Dernier message il y a 12 min' },
      { id: 'sendcloud', label: 'Livraison Sendcloud', level: 'ok', value: 'Répond' },
      { id: 'calendar', label: 'Agenda Google', level: 'ok', value: 'Synchronisé' },
      { id: 'mail', label: 'E-mails', level: 'warn', value: '2 refusés depuis ce matin' },
    ],
    metrics: [{ id: 'disk', label: 'Disque', value: 41, unit: 'percent' }],
    jobs: [
      {
        id: 'reminders',
        label: 'Rappels de rendez-vous',
        state: 'failed',
        detail: '10 envoyés, 2 refusés par la messagerie',
        lastAt: at(6 * HOUR),
        nextAt: at(-18 * HOUR),
        durationMs: 14_200,
        counts: { read: 12, written: 10, skipped: 2 },
        failedStep: 'envoi',
        runs: [
          { at: at(6 * HOUR), state: 'failed', durationMs: 14_200 },
          { at: at(30 * HOUR), state: 'ok', durationMs: 9_800 },
          { at: at(54 * HOUR), state: 'ok', durationMs: 10_100 },
        ],
      },
      {
        id: 'invoices',
        label: 'Rattrapage des factures',
        state: 'ok',
        detail: '3 factures produites',
        lastAt: at(8 * HOUR),
        nextAt: at(-16 * HOUR),
        durationMs: 73_000,
        counts: { read: 3, written: 3, skipped: 0 },
      },
      routine(now, 'stock', 'Libération des paniers abandonnés', 5 * MIN, 2 * MIN, 2_900),
      routine(now, 'mails', 'Envoi des mails groupés', 2 * MIN, MIN, 1_200),
      routine(now, 'orders', 'Nettoyage des commandes', 30 * MIN, 12 * MIN, 16_800),
      routine(now, 'shipping', 'Suivi des colis', HOUR, 25 * MIN, 5_900),
      routine(now, 'loyalty', 'Expiration des points de fidélité', DAY, 9 * HOUR, 11_200),
      routine(now, 'reviews', 'Invitations à laisser un avis', DAY, 3 * HOUR, 1_500),
      routine(now, 'tokens', 'Purge des accès expirés', 7 * DAY, 4 * DAY, 46_500),
      routine(now, 'monthly', 'Clôture comptable du mois', 30 * DAY, 18 * DAY, 8_000),
      {
        ...routine(now, 'accounting', 'Export comptable', DAY, 12 * HOUR, 1_900),
        description: 'Envoie les ventes de la veille au comptable.',
      },
      {
        id: 'stripe',
        label: 'Rapprochement avec Stripe',
        state: 'ok',
        detail: 'Aucun écart',
        lastAt: at(11 * HOUR),
        nextAt: at(-13 * HOUR),
      },
      { id: 'subscriptions', label: 'Suivi des abonnements', state: 'ok', lastAt: at(10 * HOUR), nextAt: at(-14 * HOUR) },
      { id: 'events', label: 'Rappels d’événements', state: 'suspended', detail: 'Suspendue à la main' },
    ],
    features: [
      {
        id: 'payments',
        label: 'Paiements par carte',
        group: 'Paiements',
        state: 'on',
        description: 'Coupée, la boutique ne propose plus que le virement.',
      },
      { id: 'invoice', label: 'Virement et chèque', group: 'Paiements', state: 'on', description: 'La commande attend le règlement.' },
      { id: 'promo', label: 'Codes promo', group: 'Paiements', state: 'on', description: 'Le champ « code » dans le panier.' },
      { id: 'loyalty', label: 'Échange de points de fidélité', state: 'on', since: at(12 * DAY) },
      { id: 'reviews-ask', label: 'Avis : invitations', state: 'on', description: 'Un e-mail 10 jours après la livraison.' },
      { id: 'reviews-show', label: 'Avis : affichage', state: 'on' },
      { id: 'signup', label: 'Création de comptes', state: 'on' },
      { id: 'downloads', label: 'Téléchargements', state: 'on' },
      {
        id: 'events',
        label: 'Événements et inscriptions',
        state: 'off',
        detail: 'Les inscriptions sont fermées. Celles déjà faites restent.',
        since: at(2 * DAY),
      },
    ],
  };
};

const FORMULES = { Petite: [3, 10], Moyenne: [6, 20], Grosse: [12, 40] } as const;

const club = (
  id: string,
  name: string,
  plan: keyof typeof FORMULES,
  teams: number,
  players: number,
  status = 'Actif',
  level: 'ok' | 'warn' | 'bad' = 'ok',
  note?: string,
) => ({
  id,
  name,
  status: { label: status, level },
  ...(note ? { note } : {}),
  gauges: [
    { label: 'Équipes', used: teams, max: FORMULES[plan][0] },
    { label: 'Joueurs individuels', used: players, max: FORMULES[plan][1] },
  ],
  facts: [
    { label: 'Formule', value: plan },
    { label: 'Dernière Journée', value: '20 déc.' },
  ],
});

const smash = (now: number): Report => {
  const at = (ms: number) => new Date(now - ms).toISOString();
  return {
    v: 1,
    version: '1.9.0',
    activity: { label: 'pages vues', count: 9 },
    pages: { clients: '/exploitation/clubs', health: '/exploitation/sante' },
    backup: {
      lastAt: at(12 * HOUR),
      maxAgeHours: 26,
      remoteOk: true,
      sizeBytes: 90_177_536,
      restoreTestedAt: at(3 * DAY),
      restoreOk: true,
    },
    checks: [
      { id: 'db', label: 'Base de données', level: 'ok', value: 'Répond', ms: 3 },
      { id: 'disk', label: 'Disque', level: 'ok', value: '12 % utilisé' },
      { id: 'live', label: 'Scores en direct', level: 'ok', value: '0 spectateur en ce moment' },
      { id: 'mail', label: 'E-mails', level: 'ok', value: 'Tous partis' },
    ],
    metrics: [
      { id: 'disk', label: 'Disque', value: 12, unit: 'percent' },
      { id: 'clubs', label: 'Clubs', value: 7, unit: 'count' },
    ],
    jobs: [
      { id: 'access', label: 'Nettoyage des accès expirés', state: 'ok', lastAt: at(9 * HOUR), nextAt: at(-15 * HOUR) },
      {
        id: 'players',
        label: 'Anonymisation des joueurs partis',
        state: 'ok',
        detail: 'Rien à faire',
        lastAt: at(9 * HOUR),
        nextAt: at(-15 * HOUR),
      },
    ],
    features: [
      { id: 'tournaments', label: 'Tournois', state: 'pilot', detail: 'Ouverte à 2 clubs pilotes' },
      { id: 'marker', label: 'Marqueur point par point', state: 'on' },
      { id: 'push', label: 'Notifications', state: 'on' },
    ],
    clients: {
      label: 'Clubs',
      items: [
        club('lac', 'Club du Lac', 'Moyenne', 5, 14),
        club('montclair', 'AS Montclair', 'Moyenne', 7, 16, 'Formule dépassée', 'warn', '7 Équipes pour 6 incluses.'),
        club('valmont', 'Club de Valmont', 'Petite', 0, 0, 'Essai à l’arrêt', 'warn', 'Inscrit depuis 24 jours, aucune Journée créée.'),
        club('rive', 'Entente Rive-Gauche', 'Grosse', 9, 31),
        club('ardoise', 'Club Ardoise', 'Petite', 3, 9),
        club('haute', 'Club Haute-Combe', 'Petite', 2, 7, 'En essai'),
        club('sapiniere', 'US Sapinière', 'Moyenne', 4, 17),
      ],
    },
  };
};

const machine = (now: number): Report => ({
  v: 1,
  version: '6.12.63+deb13-amd64',
  startedAt: STARTED,
  server: {
    script: '1.1.0',
    expected: 5,
    kernel: { running: '6.12.63+deb13-amd64', next: '6.12.69+deb13-amd64', spare: '6.12.63+deb13-amd64' },
    bootDisk: 38,
    deploy: { active: false },
    installing: false,
    needs: { since: new Date(now - 3 * DAY).toISOString(), packages: ['libc6', 'linux-image-amd64'] },
  },
  checks: [
    { id: 'disk', label: 'Disque', level: 'ok', value: '41 % utilisés sur /', facts: [{ label: '/', value: '33 Go sur 80 Go, 41 %' }] },
    { id: 'memory', label: 'Mémoire', level: 'ok', value: '62 % utilisés' },
    { id: 'load', label: 'Charge', level: 'ok', value: '18 % du processeur sur 15 minutes' },
    {
      id: 'containers',
      label: 'Conteneurs',
      level: 'ok',
      value: '4 en marche',
      facts: ['base', 'boutique', 'proxy', 'smash'].map((label) => ({ label, value: 'En marche' })),
    },
    {
      id: 'internal',
      label: 'Adresses internes',
      level: 'ok',
      value: '1 sur 1 en marche',
      facts: [{ label: 'Smash', value: 'Répond (200)' }],
    },
    { id: 'access', label: 'Accès au serveur', level: 'ok', value: 'Rien de nouveau' },
    {
      id: 'uptime',
      label: 'En marche',
      level: 'ok',
      value: 'Depuis 9 jours sans redémarrer',
      facts: [{ label: 'Noyau', value: '6.12.63' }],
    },
    {
      id: 'reboot',
      label: 'Redémarrage',
      level: 'warn',
      value: 'Attendu depuis 3 jours, après une mise à jour du système',
      facts: [
        { label: 'Attendu depuis le', value: new Date(now - 3 * DAY).toLocaleDateString('fr-FR') },
        { label: 'Paquets', value: 'libc6, linux-image-amd64' },
      ],
    },
  ],
  metrics: [{ id: 'disk', label: 'Disque', value: 41, unit: 'percent' }],
});

const OPS = { name: 'Espace d’exploitation', watched: true, ops: true };

const APPS: {
  input: AppInput;
  report?: (now: number) => Report;
  ms: number;
  /** `inDays` : dans combien de jours l'échéance tombe. */
  reminders?: (Omit<ReminderInput, 'dueOn'> & { inDays: number })[];
}[] = [
  {
    input: {
      name: 'Smash',
      color: 'miel',
      icon: 'raquette',
      healthUrl: 'https://smash.example/api/health',
      places: [
        { ...OPS, url: 'https://smash.example/exploitation' },
        { name: 'Espace des clubs', url: 'https://clubs.smash.example', watched: true, ops: false },
      ],
    },
    report: smash,
    ms: 95,
    reminders: [
      { title: 'Relire le registre des traitements', everyMonths: 12, inDays: 12 },
      { title: 'Tester une restauration', everyMonths: 3, inDays: 88 },
    ],
  },
  {
    input: {
      name: 'La Boutique',
      color: 'terre',
      icon: 'lune',
      healthUrl: 'https://boutique.example/health',
      places: [{ ...OPS, url: 'https://boutique.example/admin' }],
    },
    report: boutique,
    ms: 180,
  },
  {
    input: { name: 'La Boutique', color: 'terre', icon: 'lune', env: 'staging', healthUrl: 'https://essai.boutique.example/health' },
    report: (now) => {
      const { checks = [], jobs = [], features = [], ...rest } = boutique(now);
      return {
        ...rest,
        version: '1.14.0-rc.2',
        activity: { label: 'pages vues', count: 1 },
        checks: checks.filter((c) => c.level === 'ok'),
        jobs: jobs.filter((j) => j.state === 'ok'),
        features: features.map((f) =>
          f.id === 'events' ? { id: f.id, label: f.label, state: 'pilot', detail: 'Ouverte aux comptes d’essai' } : f,
        ),
      };
    },
    ms: 240,
  },
  {
    input: {
      name: 'Mon serveur',
      color: 'ardoise',
      icon: 'route',
      healthUrl: null,
      rebootSteps: 'Attendre la sauvegarde de 3 h.\nPrévenir les clubs la veille.',
      rebootPlan: {
        hosts: ['smash', 'la-boutique'],
        backups: ['smash'],
        self: false,
        commands: {
          backup: '/opt/smash/sauver.sh',
          maintenanceOn: 'sudo touch /srv/maintenance',
          reboot: 'sudo reboot',
          check: 'docker ps -a',
          maintenanceOff: 'sudo rm /srv/maintenance',
          // Oubliée exprès : la page doit le dire.
          restore: null,
        },
        expected: 'base, boutique, proxy et smash en marche.',
        console: 'https://console.example/serveurs',
      },
    },
    report: machine,
    ms: 0,
  },
  { input: { name: 'Mon blog', color: 'rose', icon: 'flacon', healthUrl: null }, ms: 0 },
];

/** Fréquentation plausible : creuse la nuit, un pic le midi, un autre le soir. */
const visits = (hour: number) => Math.round(4 + 70 * Math.exp(-((hour - 20) ** 2) / 6) + 40 * Math.exp(-((hour - 12) ** 2) / 6));

async function deliver(store: Store, hash: string, report: Report, at: number): Promise<void> {
  const sender = await store.sender(hash);
  if (sender) await store.accept(sender, report, at);
}

/** Remplit la base puis rend de quoi envoyer les rapports suivants. */
export async function seed(store: Store, now: number): Promise<(at: number) => Promise<void>> {
  const alive: { id: string; name: string; hash: string; report: (now: number) => Report; ms: number }[] = [];
  for (const [i, a] of APPS.entries()) {
    const hash = await hashKey(newKey());
    const id = await store.addApp(a.input, hash, now - 40 * DAY + i);
    for (const { inDays, ...r } of a.reminders ?? [])
      await store.addReminder({ id, name: a.input.name }, { ...r, dueOn: dayOf(now + inDays * DAY) }, now - 40 * DAY + i);
    if (!a.report) continue;
    alive.push({ id, name: a.input.name, hash, report: a.report, ms: a.ms });
    for (let d = 24; d >= 1; d--) {
      const { metrics = [], version } = a.report(now);
      const past = metrics.map((m) => ({ ...m, value: Math.round(m.value * (1 - d / 60)) }));
      const count = 480 + Math.round(90 * Math.sin(d)) - 6 * d;
      const old = a.report === smash ? '1.8.3' : '1.12.2';
      await deliver(
        store,
        hash,
        {
          v: 1,
          version: a.report !== machine && d > 9 ? old : version,
          metrics: past,
          ...(a.report === machine ? {} : { activity: { label: 'pages vues', count } }),
        },
        now - d * DAY,
      );
    }
    const app = { id, name: a.input.name };
    for (let h = 39 * 24; h >= 24 && a.ms; h--) await store.probed({ ...app, down: false }, true, a.ms, now - h * HOUR);
    if (a.report === smash) {
      // De quoi remplir un bilan : une coupure courte, et des rappels déjà faits.
      const at = now - 15 * DAY - 2 * HOUR;
      await store.probed({ ...app, down: false }, false, 8000, at);
      await store.probed({ ...app, down: true }, true, a.ms, at + 10 * MIN);
      const done = { id: 0, everyMonths: 12 };
      await store.remindedDone(app, { ...done, title: 'Changer les mots de passe et les clés' }, null, now - 33 * DAY);
      await store.remindedDone(app, { ...done, title: 'Tester une restauration' }, '4 minutes, rien de perdu', now - 2 * DAY);
    }
    if (a.report === machine) {
      await store.released({ version: '1.2.0', sha256: '0'.repeat(64), security: null }, now);
      continue;
    }
    for (let h = 23; h >= 1; h--) {
      const at = now - h * HOUR;
      const report = a.report(now);
      await deliver(store, hash, { ...report, activity: { label: 'pages vues', count: visits(new Date(at).getUTCHours() + 1) } }, at);
    }
  }
  const shop = alive.find((a) => a.report === boutique);
  if (shop)
    await store.addNote(
      shop,
      'jobs/reminders',
      'La messagerie refusait trop d’envois à la fois. Relancée une heure après.',
      now - 26 * DAY,
    );
  const [first] = alive;
  if (first)
    for (let d = 3; d >= 0; d--) {
      const run = { v: 1, label: 'Sauvegarde de la base', everyMinutes: 24 * 60, ok: true, durationMs: 41_000 + d * 1000 } as const;
      await store.ran(first.id, run, now - d * DAY - 5 * HOUR);
    }
  const tick = async (at: number) => {
    for (const a of alive) {
      await deliver(store, a.hash, a.report(at), at);
      if (a.ms) await store.probed({ id: a.id, name: a.name, down: false }, true, a.ms, at);
    }
    for (const t of await store.certificateTargets(at, APPS.length))
      await store.certified(t, { from: at - 32 * DAY, to: at + 58 * DAY }, at + DAY);
    for (const t of await store.targets())
      if (t.place) await store.placeProbed({ ...t, place: t.place }, t.place.name === OPS.name ? 'gated' : 'ok', 70, at);
  };
  await tick(now);
  return tick;
}
