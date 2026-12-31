import type { AppView, Point } from '../../../shared/contract.ts';
import { deliver } from '../notify/channels.ts';
import type { Message, Notifier } from '../notify/notifier.ts';
import type { Alert, Store } from '../store/store.ts';
import { since } from './status.ts';

/** En dessous, un point s'affiche dans Vigie mais ne dérange personne. */
const MIN_WEIGHT = 2;
/** Les messageries coupent un texte trop long. */
const MAX_LINES = 8;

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

function isFact(app: AppView, p: Point): boolean {
  if (p.rubric === 'health' && p.key === INTRUSION) return true;
  const job = p.rubric === 'jobs' ? [...(app.report?.jobs ?? []), ...app.scripts].find((j) => j.id === p.key) : undefined;
  return job?.state === 'failed' && !!job.lastAt && !!job.nextAt && Date.parse(job.nextAt) - Date.parse(job.lastAt) >= RARE;
}

const raised = (app: AppView, points: Point[]): Message =>
  message(
    app,
    points[0]?.title,
    `${points.length} points à régler`,
    points.map((p) => (points.length === 1 ? p.why || p.title : `• ${p.title}. ${p.why}`)),
    app.env === 'production' && points.some((p) => p.weight === 3) ? 'high' : 'normal',
  );

const solved = (app: AppView, alerts: Alert[], now: number): Message =>
  message(
    app,
    'réglé',
    `${alerts.length} points réglés`,
    alerts.map((a) => `${a.title}, après ${since(now - a.since)}.`),
    'low',
  );

/**
 * Prévient une fois quand un point apparaît, une fois quand il est réglé. Un point doit être vu à deux passages de suite :
 * un redémarrage ou une coupure de quelques secondes ne réveille personne. Une tâche rare qui a raté ou un accès
 * nouveau au serveur, eux, sont des faits : le passage suivant ne dirait rien de plus. Un seul message par appli et par passage.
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
    const current = new Map(app.points.filter((p) => p.weight >= MIN_WEIGHT).map((p) => [keyOf(p), p]));
    const known = alerts.filter((a) => a.appId === app.id);

    const seen = new Set(known.map((a) => a.key));
    const fresh = [...current].filter(([key]) => !seen.has(key));
    await store.watch(
      app.id,
      fresh.map(([key, p]) => ({ key, title: p.title })),
      now,
    );

    const confirmed = [
      ...known.flatMap((a) => (a.announced ? [] : (current.get(a.key) ?? []))),
      ...fresh.flatMap(([, p]) => (isFact(app, p) ? p : [])),
    ].sort((x, y) => y.weight - x.weight);
    if (confirmed.length && (await sent(raised(app, confirmed)))) await store.announced(app.id, confirmed.map(keyOf), now);

    const gone = known.filter((a) => !current.has(a.key));
    const over = gone.filter((a) => a.announced);
    const told = !over.length || (await sent(solved(app, over, now)));
    await store.forget(
      app.id,
      (told ? gone : gone.filter((a) => !a.announced)).map((a) => a.key),
    );
  }
  return allSent;
}
