import type { AppView, Point, RebootCheck } from '../../../shared/contract.ts';
import { deliver } from '../notify/channels.ts';
import type { Message, Notifier } from '../notify/notifier.ts';
import type { Alert, Store } from '../store/store.ts';
import { STARTING } from './server.ts';
import { since } from './status.ts';

/** En dessous, un point s'affiche dans Vigie mais ne dérange personne. */
const MIN_WEIGHT = 2;
/** Les messageries coupent un texte trop long. */
const MAX_LINES = 8;

/** Seulement à surveiller, mais oublié sans fin si personne n'en parle : dit à l'apparition, puis une fois par semaine. */
const REBOOT = 'check:reboot';
const SILENT = 'link:report:Plus de nouvelles';
/** Jamais de commande, d'adresse ni de note dans un message : il passe par un service extérieur. */
const WHERE = 'Quoi faire : page « Redémarrage » du serveur';
const REMIND_AFTER = 7 * 24 * 60 * 60_000;

/** Dite à part, une seule fois pour tous les serveurs. */
const SCRIPT = 'script';

/** Ce que règle un redémarrage : le message « tout est reparti » le dit déjà. */
const SETTLED_BY_BOOT = [...STARTING, REBOOT].map((key) => `health:${key}:`).concat(SILENT);

const isNotable = (p: Point) => p.key !== SCRIPT && (p.weight >= MIN_WEIGHT || p.key === REBOOT);

const keyOf = (p: Point) => `${p.rubric}:${p.key}:${p.title}`;

/** Une alerte de staging se reconnaît dès la notification. */
const tagOf = (app: AppView) => (app.env === 'staging' && !/staging/i.test(app.name) ? '[Staging] ' : '');

function message(app: AppView, one: string | undefined, many: string, lines: string[], priority: Message['priority']): Message {
  const title = lines.length === 1 && one ? (one.includes(app.name) ? one : `${app.name} : ${one}`) : `${app.name} : ${many}`;
  const rest = lines.length - MAX_LINES;
  return {
    title: tagOf(app) + title,
    body: [...lines.slice(0, MAX_LINES), ...(rest > 0 ? [`Et ${rest} de plus dans Vigie.`] : [])].join('\n'),
    priority,
  };
}

/** En dessous, une tâche repasse vite : un raté isolé se corrige souvent seul, et l'annoncer à chaque fois lasserait. */
const RARE = 55 * 60_000;

/** Un intrus peut effacer ses traces avant le passage suivant. Le message, lui, est déjà parti. */
const INTRUSION = 'check:access';

const isReboot = (a: Alert) => a.key.startsWith(`health:${REBOOT}:`);
const isDue = (a: Alert, now: number) => isReboot(a) && a.announcedAt !== null && now - a.announcedAt >= REMIND_AFTER;

/** Vus de l'extérieur : un raté isolé ne prouve rien, il en faut deux de suite. */
const isOutside = (p: Point) => p.key === 'probe' || p.key.startsWith('place:');
const isBlocking = (p: Point) => STARTING.includes(p.key) || isOutside(p);

function isFact(app: AppView, p: Point): boolean {
  if (p.rubric === 'health' && p.key === INTRUSION) return true;
  const job = p.rubric === 'jobs' ? [...(app.report?.jobs ?? []), ...app.scripts].find((j) => j.id === p.key) : undefined;
  return job?.state === 'failed' && !!job.lastAt && !!job.nextAt && Date.parse(job.nextAt) - Date.parse(job.lastAt) >= RARE;
}

const priorityOf = (app: AppView, points: Point[]): Message['priority'] =>
  app.env === 'production' && points.some((p) => p.weight === 3) ? 'high' : 'normal';

function raised(app: AppView, points: Point[]): Message {
  const m = message(
    app,
    points[0]?.key === REBOOT ? 'redémarrage nécessaire' : points[0]?.title,
    `${points.length} points à régler`,
    points.map((p) => (points.length === 1 ? p.why || p.title : `• ${p.title}. ${p.why}`)),
    priorityOf(app, points),
  );
  if (!points.some((p) => p.key === REBOOT)) return m;
  const { need, kernel, verdict } = app.reboot ?? {};
  const more = [
    ...(need ? [`Priorité : ${need.priority.label.toLowerCase()}. ${need.priority.why}`] : []),
    ...(need?.packages.length ? [`Paquets : ${need.packages.slice(0, 4).join(', ')}${need.packages.length > 4 ? '…' : ''}`] : []),
    ...(kernel?.next ? [`Noyau : ${kernel.running} → ${kernel.next}`] : []),
    ...(verdict ? [`${verdict.title}.`] : []),
    `${WHERE}.`,
  ];
  return { ...m, body: [m.body, ...more].join('\n') };
}

/** Le seul message d'un redémarrage : tout est reparti, ou ce qui bloque. Sans rien à contrôler, il ne promet rien. */
function rebooted(app: AppView, blocked: Point[], hosts: RebootCheck[]): Message {
  const after = app.reboot?.after;
  const seen = after?.rows.filter((r) => r.id.startsWith('app:')) ?? [];
  const line = (r: RebootCheck) => `${r.label} : ${r.text.replace(/^./, (c) => c.toLowerCase())}`;
  const maintenance =
    after?.maintenance === 'on'
      ? ['La maintenance est encore active : pense à la couper.']
      : after?.maintenance === 'unknown' && app.rebootPlan.commands.maintenanceOn
        ? ['Si tu as activé la maintenance, pense à la couper.']
        : [];
  const old = after?.rows.filter((r) => r.state === 'old' && r.id.startsWith('app:')).map(line) ?? [];
  const checks = (app.report?.checks ?? []).filter((c) => STARTING.includes(`check:${c.id}`));
  const doubts = after?.rows.filter((r) => r.state === 'hand' && (r.id === 'kernel' || r.id.startsWith('app:'))).map(line) ?? [];
  const sure = checks.every((c) => c.level === 'ok') && !doubts.length && !old.length;
  const nothing = sure && !app.report?.server?.expected && !seen.length;
  const good = seen.filter((r) => r.state === 'ok').map((r) => r.label);
  const [title, lines] =
    blocked.length || hosts.length
      ? ['problème après le redémarrage', [...blocked.map((p) => `• ${p.title}. ${p.why}`), ...hosts.map((r) => `• ${line(r)}`)]]
      : nothing
        ? ['redémarré', ['Rien d’autre n’est contrôlé : ni conteneur, ni adresse interne.']]
        : [
            sure ? 'redémarré, tout est reparti' : 'redémarré, à vérifier',
            [
              ...checks.map((c) => `${c.label} : ${c.value}.`),
              ...(good.length ? [`En marche : ${good.join(', ')}.`] : []),
              ...doubts,
              ...old,
            ],
          ];
  const m = message(app, title, title, lines, priorityOf(app, blocked));
  const help = (blocked.length || hosts.length) && app.rebootPlan.hosts.length ? [`${WHERE}, « Si ça se passe mal ».`] : [];
  return { ...m, body: [m.body, ...maintenance, ...help].join('\n') };
}

const missing = (app: AppView, now: number): Message => ({
  title: `${tagOf(app)}${app.name} : pas revenu après le redémarrage`,
  body: `Aucune nouvelle depuis ${since(now - Date.parse(app.reportAt ?? app.reboot?.asked?.at ?? ''))}.\n${WHERE}, « Si ça se passe mal ».`,
  priority: app.env === 'production' ? 'high' : 'normal',
});

/** Un seul message par version, même avec dix serveurs. */
export function outdated(apps: AppView[]): { version: string; message: Message } | null {
  const late = apps.flatMap((app) => (app.server?.update ? [{ app, update: app.server.update }] : []));
  const [first] = late;
  if (!first) return null;
  const urgent = late.filter((l) => l.update.security);
  const names = late.map(({ app }) => tagOf(app) + app.name);
  return {
    version: first.update.version,
    message: {
      title: urgent.length
        ? `Script vigie : correctif de sécurité ${first.update.version}`
        : `Script vigie : version ${first.update.version}`,
      body: [
        `À mettre à jour : ${names.slice(0, MAX_LINES).join(', ')}${names.length > MAX_LINES ? `, et ${names.length - MAX_LINES} de plus` : ''}.`,
        'La commande est dans la fiche du serveur.',
      ].join('\n'),
      priority: urgent.some((l) => l.app.env === 'production') ? 'high' : 'normal',
    },
  };
}

const solved = (app: AppView, alerts: Alert[], now: number): Message =>
  message(
    app,
    alerts.every((a) => STARTING.some((key) => a.key.startsWith(`health:${key}:`))) ? 'rétabli' : 'réglé',
    `${alerts.length} points réglés`,
    alerts.map((a) => `${a.title}, après ${since(now - a.since)}.`),
    'low',
  );

/**
 * Prévient une fois quand un point apparaît, une fois quand il est réglé. Un point doit être vu à deux passages de suite :
 * un redémarrage ou une coupure de quelques secondes ne réveille personne. Une tâche rare qui a raté ou un accès
 * nouveau au serveur, eux, sont des faits : le passage suivant ne dirait rien de plus. Un seul message par appli et par passage.
 *
 * Quand un serveur redémarre, ce qui peut encore repartir attend la fin du délai, puis un seul message dit tout.
 *
 * Rend `false` si un message n'est parti sur aucun canal. Il sera retenté au passage suivant.
 */
export async function announce(store: Store, channels: readonly Notifier[], now: number): Promise<boolean> {
  if (!channels.length) return true;
  const [{ apps }, alerts] = await Promise.all([store.state(now), store.alerts()]);
  let allSent = true;

  const sent = async (m: Message) => {
    const deliveries = await deliver(channels, m);
    for (const d of deliveries) if (d.error) await store.undelivered(d.channel, d.error, now);
    const ok = deliveries.some((d) => !d.error);
    allSent &&= ok;
    return ok;
  };

  for (const app of apps) {
    const current = new Map(app.points.filter(isNotable).map((p) => [keyOf(p), p]));
    const known = alerts.filter((a) => a.appId === app.id);

    // Annoncé par la personne : son silence est prévu, puis « pas revenu » le dit à la place de « plus de nouvelles ».
    const asked = app.reboot?.asked;
    if (asked?.late && !asked.told && (await sent(missing(app, now)))) await store.rebootLost(app, now);
    if (asked?.told && !asked.late) {
      // De nouveau là, sans qu'un démarrage ait été vu : une coupure du réseau, ou un script trop ancien pour le dire.
      const back = message(
        app,
        'de nouveau là',
        'de nouveau là',
        ['Il donne des nouvelles, mais Vigie n’a pas vu de redémarrage.'],
        'normal',
      );
      if (await sent(back)) await store.rebootOver(app.id);
    }

    const boot = app.server?.boot;
    // Muet de nouveau : on ne sait pas s'il est reparti.
    const settled = boot?.over && app.status !== 'silent' ? boot : null;
    /** Ce qui bloque après un redémarrage : dit avec lui, pas à part. */
    const before = new Set(app.reboot?.after?.rows.filter((r) => r.state === 'old').map((r) => r.id));
    const blocked = settled ? [...current.values()].filter((p) => isBlocking(p) && !before.has(p.key)) : [];

    const seen = new Set(known.map((a) => a.key));
    // Une appli du serveur en panne : elle a son propre message, mais c'est ici qu'on dit que le redémarrage l'a laissée là.
    const hosts = settled ? (app.reboot?.after?.rows.filter((r) => r.id.startsWith('app:') && r.state === 'no') ?? []) : [];
    const unsure = hosts.some((r) => !alerts.some((a) => `app:${a.appId}` === r.id));
    const doubtful = unsure || blocked.some((p) => isOutside(p) && !seen.has(keyOf(p)));
    const fresh = [...current].filter(([key]) => !seen.has(key) && !(asked && key === SILENT));
    await store.watch(
      app.id,
      fresh.map(([key, p]) => ({ key, title: p.title })),
      now,
    );

    const confirmed = [
      ...known.flatMap((a) => (a.announcedAt === null || isDue(a, now) ? (current.get(a.key) ?? []) : [])),
      ...fresh.flatMap(([, p]) => (isFact(app, p) ? p : [])),
    ]
      .filter((p) => !blocked.includes(p) && !(asked && keyOf(p) === SILENT))
      .sort((x, y) => y.weight - x.weight);
    if (confirmed.length && (await sent(raised(app, confirmed)))) await store.announced(app.id, confirmed.map(keyOf), now);

    let waits = !!boot;
    if (settled && !doubtful && (await sent(rebooted(app, blocked, hosts)))) {
      await store.announced(app.id, blocked.map(keyOf), now);
      await store.bootTold(app.id, Date.parse(settled.at), now);
      // Déjà nécessaire de nouveau : l'alerte d'avant ce redémarrage ne doit pas la faire taire.
      const again = known.filter(
        (a) => isReboot(a) && current.has(a.key) && a.announcedAt !== null && a.announcedAt < Date.parse(settled.at),
      );
      await store.forget(
        app.id,
        again.map((a) => a.key),
      );
      waits = false;
    }

    const lost = known.filter((a) => !current.has(a.key));
    const byBoot = boot ? lost.filter((a) => SETTLED_BY_BOOT.some((key) => a.key.startsWith(key))) : [];
    if (!waits)
      await store.forget(
        app.id,
        byBoot.map((a) => a.key),
      );
    const gone = lost.filter((a) => !byBoot.includes(a));
    const over = gone.filter((a) => a.announcedAt !== null);
    const told = !over.length || (await sent(solved(app, over, now)));
    await store.forget(
      app.id,
      (told ? gone : gone.filter((a) => a.announcedAt === null)).map((a) => a.key),
    );
  }
  const late = outdated(apps);
  if (late && !(await store.releaseTold(late.version)) && (await sent(late.message))) await store.tellRelease(late.version);
  return allSent;
}
