import type {
  AppView,
  Job,
  RebootCase,
  RebootCheck,
  RebootPlan,
  RebootView,
  Report,
  ServerView,
  Signal,
} from '../../../shared/contract.ts';
import { backupIsLate, LATE_AFTER, SILENT_AFTER, since } from './status.ts';

/** Redémarrer un serveur : faut-il, peut-on, et tout est-il reparti ? Vigie explique, elle ne redémarre rien. */

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
export const RETURN_MINUTES = 15;
/** Un redémarrage annoncé mais jamais fait ne retient pas l'attention sans fin. */
const FORGOTTEN = 60 * MIN;
/** Attendu depuis longtemps, et plus tôt si une faille est corrigée. */
const LONG = 14 * DAY;
const LONG_SECURITY = 7 * DAY;
const STUCK = 60 * MIN;
/** Une restauration testée il y a plus longtemps ne prouve plus grand-chose. */
const PROVEN_FOR = 365 * DAY;
const BOOT_FULL = 90;

export const noPlan = (): RebootPlan => ({
  hosts: [],
  backups: [],
  self: false,
  commands: { backup: null, maintenanceOn: null, reboot: null, check: null, maintenanceOff: null, restore: null },
  expected: null,
  console: null,
});

/** Lu avec prudence : un réglage écrit par une autre version peut manquer de champs. */
export function planFrom(json: string | null): RebootPlan {
  const empty = noPlan();
  if (!json) return empty;
  const plan = JSON.parse(json) as Partial<RebootPlan>;
  return { ...empty, ...plan, commands: { ...empty.commands, ...plan.commands } };
}

// ---------- Faut-il redémarrer ? ----------

type Need = NonNullable<RebootView['need']>;

/** Un ancien script ne donne que des textes : la date et les premiers paquets s'y lisent encore. */
function factsOf(report: Report) {
  const facts = report.checks?.find((c) => c.id === 'reboot')?.facts ?? [];
  const value = (label: string) => facts.find((f) => f.label === label)?.value;
  const [, d, m, y] = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(value('Attendu depuis le') ?? '') ?? [];
  const names = value('Paquets') ?? '';
  return {
    since: y ? `${y}-${m}-${d}T00:00:00.000Z` : null,
    packages: names.replace('…', '').split(', ').filter(Boolean),
    cut: names.endsWith('…'),
  };
}

const isKernel = (name: string) => /^(linux|kernel)(-|$)/.test(name);

/** « kernel », « library », ou `null` si rien ne permet de le dire. */
function kindOf(report: Report): 'kernel' | 'library' | null {
  const { kernel, needs } = report.server ?? {};
  const old = factsOf(report);
  const packages = needs?.packages ?? old.packages;
  if (kernel?.next || packages.some(isKernel)) return 'kernel';
  return packages.length && !(needs ? false : old.cut) ? 'library' : null;
}

export function needOf(report: Report | null, now: number): Need | null {
  if (!report?.checks?.some((c) => c.id === 'reboot')) return null;
  const { needs } = report.server ?? {};
  const old = factsOf(report);
  const from = needs?.since ?? old.since;
  const waited = from ? now - Date.parse(from) : 0;
  const security = needs?.security === true;
  const kind = kindOf(report);
  const priority = ((): Need['priority'] => {
    if (security && waited >= LONG_SECURITY)
      return {
        level: 'soon',
        label: 'Vite',
        why: `Un correctif de sécurité est installé depuis ${since(waited)}, mais il n’agit qu’après le redémarrage.`,
      };
    if (waited >= LONG)
      return { level: 'soon', label: 'Vite', why: `${since(waited)} d’attente : des mises à jour du système n’agissent pas encore.` };
    if (security)
      return {
        level: 'week',
        label: 'Cette semaine',
        why: 'Un correctif de sécurité est installé, mais il n’agit qu’après le redémarrage.',
      };
    if (kind === 'kernel')
      return { level: 'week', label: 'Cette semaine', why: 'Un nouveau noyau est installé, mais il ne sert qu’après le redémarrage.' };
    return {
      level: 'calm',
      label: 'À la prochaine heure calme',
      why:
        kind === 'library'
          ? 'Les programmes déjà lancés gardent l’ancienne bibliothèque jusqu’au redémarrage.'
          : 'Le système demande un redémarrage après une mise à jour.',
    };
  })();
  return { since: from, packages: needs?.packages ?? old.packages, priority, security };
}

// ---------- Peut-on redémarrer ? ----------

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names.at(-1)}` : (names[0] ?? ''));
const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const ORDER: Record<RebootCheck['state'], number> = { no: 0, old: 1, hand: 2, ok: 3 };
const worst = (found: { state: RebootCheck['state']; text: string }[]) => {
  const state = [...found].sort((a, b) => ORDER[a.state] - ORDER[b.state])[0]?.state ?? 'hand';
  return {
    state,
    text: [...found]
      .sort((a, b) => ORDER[a.state] - ORDER[b.state])
      .map((f) => f.text)
      .join(' '),
  };
};

type Health = 'ok' | 'bad' | 'unknown';

/** Une appli hébergée : en panne, en marche, ou Vigie n'en sait rien. */
export function healthOf(app: AppView): Health {
  const broken = (p: AppView['points'][number]) =>
    p.rubric === 'health' &&
    ((p.key === 'probe' && p.weight === 3) || ((p.key.startsWith('place:') || p.key.startsWith('check:')) && p.weight >= 2));
  if (app.points.some(broken)) return 'bad';
  // Contrôle arrêté, appli muette ou jamais entendue : le silence ne prouve rien.
  if (app.points.some((p) => p.key === 'probe') || app.status === 'silent' || app.status === 'waiting') return 'unknown';
  return app.probe || app.reportAt ? 'ok' : 'unknown';
}

/** Une restauration réussie et notée par la personne vaut celle que l'appli déclare. */
const restoredAt = (app: AppView, now: number): string | null => {
  const dates = [
    ...(app.report?.backup?.restoreOk && app.report.backup.restoreTestedAt ? [app.report.backup.restoreTestedAt] : []),
    ...app.proofs.filter((p) => /restaur/i.test(p.title)).map((p) => p.at),
  ].filter((at) => now - Date.parse(at) < PROVEN_FOR);
  return dates.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
};

const proof = (app: AppView, now: number, name: string, age: string): { state: RebootCheck['state']; text: string } => {
  const at = restoredAt(app, now);
  return at
    ? { state: 'ok', text: `${name} : il y a ${age}, restauration testée le ${day(at)}.` }
    : { state: 'hand', text: `${name} : il y a ${age}, mais Vigie n’a vu aucune restauration testée depuis un an.` };
};

function backupCheck(server: AppView, apps: AppView[], now: number): RebootCheck {
  const found = server.rebootPlan.backups.flatMap((ref): { state: RebootCheck['state']; text: string }[] => {
    const cut = ref.indexOf('/');
    const app = apps.find((a) => a.id === (cut < 0 ? ref : ref.slice(0, cut)));
    if (!app) return [];
    if (cut < 0) {
      const b = app.report?.backup;
      if (!b) return [{ state: 'hand', text: `${app.name} ne parle plus de sa sauvegarde.` }];
      if (!b.lastAt) return [{ state: 'no', text: `${app.name} : aucune sauvegarde réussie.` }];
      const age = since(now - Date.parse(b.lastAt));
      if (backupIsLate(b, now))
        return [{ state: 'no', text: `${app.name} : la dernière date d’il y a ${age}, pour ${b.maxAgeHours} h prévues.` }];
      if (b.restoreOk === false) return [{ state: 'no', text: `${app.name} : le dernier test de restauration a raté.` }];
      if (!b.remoteOk) return [{ state: 'hand', text: `${app.name} : il y a ${age}, mais sans copie hors du serveur.` }];
      return [proof(app, now, app.name, age)];
    }
    const job = [...app.scripts, ...(app.report?.jobs ?? [])].find((j) => j.id === ref.slice(cut + 1));
    const name = `${app.name}, ${job?.label ?? 'tâche disparue'}`;
    if (!job) return [{ state: 'hand', text: `${name}.` }];
    return [jobBackup(app, job, name, now)];
  });
  if (!found.length)
    return {
      id: 'backup',
      state: 'hand',
      label: 'Dernière sauvegarde',
      text: 'Aucune sauvegarde n’est choisie dans la fiche de ce serveur.',
    };
  return { id: 'backup', label: 'Dernière sauvegarde', ...worst(found) };
}

function jobBackup(app: AppView, job: Job, name: string, now: number): { state: RebootCheck['state']; text: string } {
  if (job.state === 'failed') return { state: 'no', text: `${name} : le dernier passage a échoué.` };
  if (job.state === 'running') return { state: 'no', text: `${name} : en cours. Attends la fin.` };
  if (job.state === 'never') return { state: 'no', text: `${name} : jamais passée.` };
  if (job.state !== 'ok' || !job.lastAt) return { state: 'hand', text: `${name} : Vigie ne connaît pas le résultat.` };
  const age = since(now - Date.parse(job.lastAt));
  const every = job.nextAt ? Math.max(0, Date.parse(job.nextAt) - Date.parse(job.lastAt)) : null;
  if (every === null) return { state: 'hand', text: `${name} : il y a ${age}. Vigie ne sait pas si c’est assez récent.` };
  if (now - Date.parse(job.lastAt) > every + every / 20 + LATE_AFTER)
    return { state: 'no', text: `${name} : la dernière date d’il y a ${age}, c’est trop.` };
  return proof(app, now, name, age);
}

function servicesCheck(server: AppView, apps: AppView[]): RebootCheck {
  const hosts = hostsOf(server, apps);
  const names = (h: Health) => hosts.filter((a) => healthOf(a) === h).map((a) => a.name);
  const [bad, good, unknown] = [names('bad'), names('ok'), names('unknown')];
  const checks = (server.report?.checks ?? []).filter((c) => c.id === 'containers' || c.id === 'internal');
  const { maintenance } = server.report?.server ?? {};
  const hint = !maintenance && server.rebootPlan.commands.maintenanceOn ? ' Normal si tu viens d’activer la maintenance.' : '';
  const found = [
    // Coupées exprès : ce n'est pas une panne, mais Vigie ne peut plus voir si elles vont bien.
    ...(bad.length
      ? maintenance?.active
        ? [{ state: 'hand' as const, text: `Maintenance active, état inconnu : ${list(bad)}.` }]
        : [{ state: 'no' as const, text: `En panne : ${list(bad)}.${hint}` }]
      : []),
    ...(unknown.length ? [{ state: 'hand' as const, text: `État inconnu : ${list(unknown)}.` }] : []),
    ...(good.length ? [{ state: 'ok' as const, text: `En marche : ${list(good)}.` }] : []),
    ...checks.map((c) => ({
      state: c.level === 'bad' ? ('no' as const) : c.level === 'warn' ? ('hand' as const) : ('ok' as const),
      text: `${c.label} : ${c.value}.`,
    })),
    ...(hosts.length ? [] : [{ state: 'hand' as const, text: 'Aucune appli n’est rattachée à ce serveur.' }]),
  ];
  return { id: 'services', label: 'Services', ...worst(found) };
}

const hostsOf = (server: AppView, apps: AppView[]) => apps.filter((a) => a.id !== server.id && server.rebootPlan.hosts.includes(a.id));

function diskCheck(report: Report): RebootCheck {
  const disk = report.checks?.find((c) => c.id === 'disk');
  const boot = report.server?.bootDisk;
  const found = [
    disk
      ? {
          state: disk.level === 'bad' ? ('no' as const) : disk.level === 'warn' ? ('hand' as const) : ('ok' as const),
          text: `${disk.value}.`,
        }
      : { state: 'hand' as const, text: 'Le disque n’est pas suivi.' },
    boot === undefined
      ? { state: 'hand' as const, text: 'La place dans /boot n’est pas connue.' }
      : { state: boot >= BOOT_FULL ? ('no' as const) : ('ok' as const), text: `${boot} % utilisés sur /boot.` },
  ];
  return { id: 'disk', label: 'Espace disque', ...worst(found) };
}

function spareCheck(report: Report, kind: ReturnType<typeof kindOf>): RebootCheck {
  const base = { id: 'spare', label: 'Noyau de secours' };
  const { next, spare } = report.server?.kernel ?? {};
  if (spare) return { ...base, state: 'ok', text: `${spare} reste installé.` };
  if (next === null && kind !== 'kernel') return { ...base, state: 'ok', text: 'Pas nécessaire : le noyau ne change pas.' };
  if (spare === null)
    return { ...base, state: 'no', text: 'Un seul noyau est installé : s’il ne démarre pas, il n’y a pas de retour arrière.' };
  return { ...base, state: 'hand', text: 'Vigie ne voit pas les noyaux installés sur ce serveur.' };
}

const sinceText = (s: Signal, now: number) => (s.since ? ` depuis ${since(Math.max(0, now - Date.parse(s.since)))}` : '');

function deployCheck(report: Report, now: number): RebootCheck {
  const base = { id: 'deploy', label: 'Déploiement' };
  const { deploy, installing } = report.server ?? {};
  if (deploy?.active) {
    const stuck = deploy.since && now - Date.parse(deploy.since) > STUCK;
    return {
      ...base,
      state: 'no',
      text: `En cours${sinceText(deploy, now)}.${stuck ? ' Il est peut-être bloqué, ou son fichier a été oublié.' : ''}`,
    };
  }
  if (installing) return { ...base, state: 'no', text: 'Des paquets du système s’installent en ce moment.' };
  if (!deploy) return { ...base, state: 'hand', text: 'Ce serveur ne dit pas quand un déploiement est en cours.' };
  if (installing === undefined)
    return { ...base, state: 'hand', text: 'Aucun en cours, mais Vigie ne sait pas si des paquets s’installent.' };
  return { ...base, state: 'ok', text: 'Aucun en cours, ni installation de paquets.' };
}

/** Le plus bloquant d'abord : c'est lui qui donne le titre. */
const STOPS: Record<string, [RebootCase | null, string]> = {
  deploy: ['deploy', 'Pas maintenant : une installation est en cours'],
  services: ['broken', 'Pas maintenant : un service est déjà en panne'],
  backup: ['backup', 'Pas maintenant : sauvegarde d’abord'],
  disk: [null, 'Pas maintenant : fais d’abord de la place'],
  spare: [null, 'Pas maintenant : il manque un noyau de secours'],
};

const TIPS: Record<RebootCase, string> = {
  deploy: 'Attends la fin, puis reviens ici : couper une installation peut laisser une appli ou le système à moitié installés.',
  broken:
    'Règle d’abord la panne, sinon tu ne sauras pas ce que le redémarrage a cassé. Si tu redémarres quand même, Vigie ne la mettra pas sur son compte.',
  backup: 'Commence par l’étape 1. Le feu vert revient dès que Vigie voit la nouvelle sauvegarde.',
  long: 'Plusieurs mises à jour prendront effet d’un coup : garde un peu plus de temps que d’habitude pour contrôler.',
  library: 'Le noyau ne change pas : revenir à l’ancien ne servirait à rien ici.',
  kernel: 'Le serveur démarrera sur un nouveau noyau. L’ancien, s’il reste installé, est ton retour arrière.',
  unknown: 'Vigie ne sait pas ce qui a changé dans le système. Garde la console de l’hébergeur sous la main.',
};

function before(server: AppView, apps: AppView[], report: Report, need: Need | null, lost: boolean, now: number) {
  const kind = kindOf(report);
  const stale = lost || !server.reportAt || now - Date.parse(server.reportAt) > SILENT_AFTER;
  const found = [
    backupCheck(server, apps, now),
    servicesCheck(server, apps),
    diskCheck(report),
    spareCheck(report, kind),
    deployCheck(report, now),
  ];
  // Un vieux rapport ne prouve plus rien, ni en bien ni en mal.
  const checks = stale ? found.map((c): RebootCheck => ({ ...c, state: 'hand', text: `Au dernier rapport : ${c.text}` })) : found;
  const stops = Object.keys(STOPS).filter((id) => checks.some((c) => c.id === id && c.state === 'no'));
  const waited = need?.since ? now - Date.parse(need.since) : 0;
  const cases: RebootCase[] = [
    ...stops.flatMap((id) => STOPS[id]?.[0] ?? []),
    ...(need && waited >= LONG ? (['long'] as const) : []),
    ...(need ? [kind ?? ('unknown' as const)] : []),
  ];
  const hands = checks.filter((c) => c.state === 'hand').length;
  const [stop] = stops;
  const verdict = ((): RebootView['verdict'] => {
    if (stale)
      return {
        state: 'hand',
        title: 'Vigie ne sait pas si tu peux redémarrer',
        why: 'Le dernier rapport du serveur est trop ancien. Tout est à vérifier à la main.',
      };
    if (stop) return { state: 'no', title: STOPS[stop]?.[1] ?? '', why: checks.find((c) => c.id === stop)?.text ?? '' };
    const title = need ? '' : 'Aucun redémarrage attendu. ';
    return hands
      ? {
          state: 'hand',
          title: `${title}Rien ne s’y oppose, ${hands} point${hands > 1 ? 's' : ''} à vérifier à la main`,
          why: 'Vigie ne connaît pas leur état.',
        }
      : {
          state: 'ok',
          title: need ? 'Tu peux redémarrer' : 'Aucun redémarrage attendu',
          why: 'Tous les contrôles sont bons, au dernier rapport.',
        };
  })();
  return {
    checks,
    cases,
    verdict,
    tip: cases[0] ? TIPS[cases[0]] : 'Rien ne presse. Ces étapes servent si tu veux redémarrer quand même.',
  };
}

// ---------- Tout est-il reparti ? ----------

/** L'état juste avant un démarrage, gardé avec lui. */
export interface Before {
  kernel: { running: string; next?: string | null } | null;
  /** Ce que disaient les contrôles en panne, pour reconnaître la même panne. */
  broken: Record<string, string>;
  hosts: Record<string, Health>;
}

export interface Start {
  at: number;
  told: boolean;
  before: Before | null;
}

const AGAIN = ['containers', 'internal'];

function after(server: AppView, apps: AppView[], report: Report, start: Start, boot: ServerView['boot']): NonNullable<RebootView['after']> {
  const rows: RebootCheck[] = [];
  const was = start.before;
  const signal = report.server?.maintenance;
  const maintenance = signal ? (signal.active ? 'on' : 'off') : 'unknown';
  const running = report.server?.kernel?.running;
  if (running) {
    const wanted = was?.kernel?.next;
    rows.push({
      id: 'kernel',
      label: 'Noyau',
      ...(!was?.kernel
        ? { state: 'hand' as const, text: `${running}. Vigie ne connaît pas celui d’avant.` }
        : wanted && running !== wanted
          ? { state: 'hand' as const, text: `${running}, alors que ${wanted} était attendu.` }
          : { state: 'ok' as const, text: wanted ? `${running}, celui qui était attendu.` : running }),
    });
  }
  for (const c of report.checks ?? []) {
    if (!AGAIN.includes(c.id)) continue;
    const state = c.level === 'ok' ? 'ok' : c.level === 'warn' ? 'hand' : was?.broken[c.id] === c.value ? 'old' : 'no';
    rows.push({ id: `check:${c.id}`, label: c.label, state, text: `${c.value}.` });
  }
  for (const app of hostsOf(server, apps)) {
    const health = healthOf(app);
    // Un contrôle d'avant le redémarrage ne dit rien d'après.
    const seen = [app.probe?.at, app.reportAt].some((at) => at && Date.parse(at) >= start.at);
    const past = was?.hosts[app.id] ?? 'unknown';
    const row = ((): Pick<RebootCheck, 'state' | 'text'> => {
      if (health === 'ok' && seen) return { state: 'ok', text: past === 'ok' ? 'En marche, comme avant.' : 'En marche.' };
      if (health === 'bad' && past === 'bad') return { state: 'old', text: 'En panne, et déjà avant le redémarrage.' };
      if (health === 'bad' && maintenance === 'on') return { state: 'hand', text: 'Ne répond pas, mais la maintenance est encore active.' };
      if (health === 'bad') return { state: 'no', text: past === 'ok' ? 'En panne. Marchait avant le redémarrage.' : 'En panne.' };
      if (app.status === 'silent' && past === 'ok') return { state: 'no', text: 'Plus de nouvelles depuis le redémarrage.' };
      return { state: 'hand', text: 'Vigie n’a pas encore de nouvelles depuis le redémarrage.' };
    })();
    rows.push({ id: `app:${app.id}`, label: app.name, ...row });
  }
  const over = start.told || boot?.over === true;
  const named = (state: RebootCheck['state']) => list(rows.filter((r) => r.state === state).map((r) => r.label));
  const controlled = rows.some((r) => r.id !== 'kernel') && (report.server?.expected !== 0 || rows.some((r) => r.id.startsWith('app:')));
  const verdict = ((): RebootView['verdict'] => {
    if (!over)
      return {
        state: 'hand',
        title: 'Redémarré, Vigie attend que tout reparte',
        why: 'Ce qui manque encore n’est peut-être pas en panne.',
      };
    if (named('no')) return { state: 'no', title: 'Problème après le redémarrage', why: `À regarder : ${named('no')}.` };
    if (named('hand')) return { state: 'hand', title: 'Redémarré, à vérifier', why: `Vigie n’est pas sûre de : ${named('hand')}.` };
    if (named('old')) return { state: 'old', title: 'Redémarré, rien de neuf en panne', why: `Déjà en panne avant : ${named('old')}.` };
    if (!controlled)
      return { state: 'hand', title: 'Redémarré', why: 'Rien d’autre n’est contrôlé : ni conteneur, ni adresse interne, ni appli.' };
    return { state: 'ok', title: 'Redémarré, tout est reparti', why: 'Tout ce qui marchait avant marche de nouveau.' };
  })();
  return { at: new Date(start.at).toISOString(), over, verdict, rows, maintenance };
}

// ---------- Un redémarrage annoncé ----------

export function askedOf(
  askedAt: number | null,
  lostAt: number | null,
  minutes: number,
  reportAt: number | null,
  now: number,
): RebootView['asked'] {
  if (askedAt === null) return null;
  // Le délai court depuis les dernières nouvelles : on peut annoncer, puis finir un café avant de redémarrer.
  const until = Math.max(askedAt, reportAt ?? 0) + minutes * MIN;
  // Il a continué à donner des nouvelles bien après : personne ne l'a redémarré.
  if (lostAt === null && (reportAt ?? 0) - askedAt > minutes * MIN + FORGOTTEN) return null;
  return { at: new Date(askedAt).toISOString(), until: new Date(until).toISOString(), late: now >= until, told: lostAt !== null };
}

export function rebootOf(
  server: AppView,
  apps: AppView[],
  start: Start | null,
  asked: RebootView['asked'],
  now: number,
): RebootView | null {
  const { report } = server;
  if (!report || !server.server) return null;
  const need = needOf(report, now);
  const shown = before(server, apps, report, need, asked?.late === true, now);
  const verdict = asked?.late
    ? {
        state: 'no' as const,
        title: `${server.name} n’est pas revenu`,
        why: `Aucune nouvelle depuis ${since(now - Date.parse(server.reportAt ?? asked.at))}. Ouvre « Si ça se passe mal ».`,
      }
    : shown.verdict;
  return {
    need,
    kernel: report.server?.kernel ?? null,
    ...shown,
    verdict,
    asked,
    after: start ? after(server, apps, report, start, server.server.boot) : null,
  };
}
