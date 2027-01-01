import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  COLORS,
  ENVS,
  ICONS,
  type AppInput,
  type Connection,
  type Delivery,
  type Look,
  type MonthView,
  type Notifications,
  type ReminderInput,
} from '../../../shared/contract.ts';
import { deployInput, deployLines, parseClosing, parseOpening, READ_BACK } from '../domain/deploy.ts';
import { hashKey, keyFrom, newKey, newToken, tokenFrom } from '../domain/keys.ts';
import type { ReadCertificate } from '../domain/certificate.ts';
import { lookAt } from '../domain/look.ts';
import { probeAll, readCertificates, type Fetch } from '../domain/probe.ts';
import { parseReport, text } from '../domain/report.ts';
import { parseScript } from '../domain/script.ts';
import { deliver } from '../notify/channels.ts';
import { Rejected, type NotificationCenter } from '../notify/center.ts';
import type { Sender, Store } from '../store/store.ts';

/** Dit si la personne derrière la requête est le propriétaire. Toute erreur vaut non. */
export type IsOwner = (request: Request) => Promise<boolean>;

export interface Deps {
  store: Store;
  isOwner: IsOwner;
  now: () => number;
  notifications: NotificationCenter;
  /** Pour regarder une adresse au moment de l'ajout, sans attendre le prochain passage. */
  fetch: Fetch;
  certificate: ReadCertificate;
}

const MAX_BYTES = 128 * 1024;
const MAX_DEPLOY_BYTES = 4 * 1024;
/** Une clé volée ne doit pas pouvoir épuiser les écritures gratuites de la base. */
const MIN_GAP = 30_000;

/** Un an suffit à l'écran et borne la lecture. */
const MAX_DAYS = 366;

const MAX_PLACES = 10;

const BAD_INPUT = 'Vérifie les noms et les adresses : une adresse commence par https:// et ne sert qu’une fois.';
const BAD_STEPS = 'La marche à suivre ne doit contenir aucune donnée personnelle, ni adresse e-mail, et tenir en 500 caractères.';
const BAD_REMINDER = 'Vérifie le rappel : un titre sans donnée personnelle, un rythme et une date.';
const BAD_NOTE = 'La note ne doit contenir aucune donnée personnelle, et tenir en 200 caractères.';
const BAD_DEPLOY =
  'Vérifie le nom (lettres, chiffres, espaces, points et tirets) et les empreintes : SHA256: suivi de 43 caractères, 5 au plus.';
const BAD_SOLUTION = 'La note ne doit contenir aucune donnée personnelle, et tenir en 300 caractères.';
const address = z.url({ protocol: /^https$/ }).max(300);
const appInput: z.ZodType<AppInput> = z.strictObject({
  name: z.string().trim().min(1).max(40),
  color: z.enum(COLORS),
  icon: z.enum(ICONS),
  healthUrl: address.nullable(),
  env: z.enum(ENVS).optional(),
  places: z
    .array(z.strictObject({ name: text(40), url: address, watched: z.boolean(), ops: z.boolean() }))
    .max(MAX_PLACES)
    .refine((l) => new Set(l.map((p) => p.url)).size === l.length)
    .refine((l) => l.filter((p) => p.ops).length <= 1)
    .optional(),
  rebootSteps: text(500).nullable().optional(),
  bootMinutes: z.number().int().min(5).max(60).optional(),
});
const reminderInput: z.ZodType<ReminderInput> = z.strictObject({
  title: text(80),
  everyMonths: z.number().int().min(1).max(60),
  dueOn: z.iso.date(),
});

/** Ce que donne un navigateur abonné : son adresse d'envoi, sa clé publique (65 octets) et un secret (16 octets). */
const deviceInput = z.strictObject({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  p256dh: z.string().regex(/^[\w-]{87}$/),
  auth: z.string().regex(/^[\w-]{22}$/),
});
const lookInput = z.strictObject({ url: address });
/** « rubrique/clé » du point : la clé vient d'un identifiant de rapport, parfois précédé de « check: ». */
const noteInput = z.strictObject({ item: z.string().regex(/^[a-z]{1,20}\/[a-zA-Z0-9_.:-]{1,100}$/), text: text(300) });
const doneInput = z.strictObject({ note: text(200).nullable() });

function parsed(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

/** « 2026-12 » : le début du mois et celui du suivant, en UTC. */
function monthOf(value: string): [number, number] | null {
  const [, year, month] = /^(20\d\d)-(0[1-9]|1[0-2])$/.exec(value) ?? [];
  return year && month ? [Date.UTC(Number(year), Number(month) - 1), Date.UTC(Number(year), Number(month))] : null;
}

export function createApp(deps: Deps): Hono {
  const { store, now, notifications } = deps;
  const app = new Hono();

  app.use(async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Robots-Tag', 'noindex, nofollow');
  });
  app.onError((e, c) => {
    if (e instanceof Rejected) return c.json({ error: e.message }, 422);
    console.error(e instanceof Error ? `${e.name}: ${e.message}` : 'erreur inconnue');
    return c.json({ error: 'Erreur du tableau de bord.' }, 500);
  });
  app.notFound((c) => c.json({ error: 'Introuvable.' }, 404));

  // ---------- Applis : une clé, un seul droit, déposer son rapport ----------

  /** Un passage de script. Il ne remplace pas le rapport de l'appli et ne compte pas dans son rythme. */
  const script = async (c: Context, sender: Sender, size: number) => {
    const at = now();
    if (at - (await store.lastScriptAt(sender.id)) < MIN_GAP) {
      c.header('Retry-After', String(MIN_GAP / 1000));
      return c.json({ error: 'Trop de passages en même temps.' }, 429);
    }
    if (size > MAX_BYTES) return c.json({ error: 'Message trop long.' }, 422);
    const parsed = parseScript(await c.req.text());
    if (!parsed.ok) return c.json({ error: parsed.why }, 422);
    if ('forget' in parsed.message) await store.forgetScript(sender.id, parsed.message.label);
    else if (!(await store.ran(sender.id, parsed.message, at))) return c.json({ error: 'Trop de scripts suivis pour cette appli.' }, 422);
    return c.body(null, 204);
  };

  // ---------- Déploiements : un jeton à part, un seul droit, annoncer un déploiement sur un serveur ----------

  const deployer = async (c: Context) => {
    const token = tokenFrom(c.req.header('Authorization'));
    return token && (await store.deployer(await hashKey(token)));
  };

  /** Le message d'une CI. Une réponse claire : elle se lit dans ses journaux. */
  const deployMessage = async (c: Context): Promise<string | null> => {
    const size = Number(c.req.header('Content-Length') ?? Number.NaN);
    return Number.isFinite(size) && size <= MAX_DEPLOY_BYTES ? c.req.text() : null;
  };

  const open = async (c: Context) => {
    const access = await deployer(c);
    if (!access) return c.json({ error: 'Jeton de déploiement inconnu ou révoqué.' }, 401);
    const message = await deployMessage(c);
    if (message === null) return c.json({ error: 'Message trop long, ou de taille inconnue.' }, 422);
    const parsed = parseOpening(message);
    if (!parsed.ok) return c.json({ error: parsed.why }, 422);
    const until = await store.openWindow(access, parsed.value, now());
    if (until === null) return c.json({ error: 'Trop de déploiements annoncés depuis une heure.' }, 429);
    return c.json({ until: new Date(until).toISOString() });
  };

  app.delete('/ingest/report', async (c) => {
    if (c.req.query('type') !== 'deploy') return c.notFound();
    const access = await deployer(c);
    if (!access) return c.json({ error: 'Jeton de déploiement inconnu ou révoqué.' }, 401);
    const message = await deployMessage(c);
    if (message === null) return c.json({ error: 'Message trop long, ou de taille inconnue.' }, 422);
    const parsed = parseClosing(message);
    if (!parsed.ok) return c.json({ error: parsed.why }, 422);
    return (await store.closeWindow(access, parsed.value.id, now()))
      ? c.body(null, 204)
      : c.json({ error: 'Aucune fenêtre ouverte avec cet identifiant.' }, 404);
  });

  app.post('/ingest/report', async (c) => {
    // Même adresse que le rapport : la page de connexion ne laisse passer que celle-là.
    if (c.req.query('type') === 'deploy') return open(c);
    const key = keyFrom(c.req.header('Authorization'));
    const sender = key && (await store.sender(await hashKey(key)));
    if (!sender) return c.json({ error: 'Clé inconnue ou révoquée.' }, 401);
    const size = Number(c.req.header('Content-Length') ?? Number.NaN);
    // Même adresse que le rapport : la page de connexion ne laisse passer que celle-là.
    if (c.req.query('type') === 'script')
      return Number.isFinite(size) ? script(c, sender, size) : c.json({ error: 'Taille du message manquante.' }, 411);
    const at = now();
    if (at - sender.lastAt < MIN_GAP) return c.json({ error: 'Trop de rapports. Un toutes les 5 minutes suffit.' }, 429);

    if (!Number.isFinite(size)) return c.json({ error: 'Taille du rapport manquante.' }, 411);
    const parsed = size > MAX_BYTES ? ({ ok: false, why: 'Rapport de plus de 128 Ko.' } as const) : parseReport(await c.req.text());
    if (!parsed.ok) {
      await store.refuse(sender, parsed.why, at);
      return c.json({ error: parsed.why }, 422);
    }
    await store.accept(sender, parsed.report, at, parsed.ignored);
    return c.body(null, 204);
  });

  /**
   * L'appli demande si Vigie veut des nouvelles tout de suite. La réponse est oui ou non, rien d'autre : Vigie ne peut
   * rien lui faire faire que d'envoyer son propre rapport, et n'a jamais besoin de la joindre.
   */
  app.get('/ingest/report', async (c) => {
    const key = keyFrom(c.req.header('Authorization'));
    const sender = key && (await store.sender(await hashKey(key)));
    if (!sender) return c.json({ error: 'Clé inconnue ou révoquée.' }, 401);
    // Le script du serveur lit les clés déclarées et les fenêtres annoncées, pour juger lui-même les connexions.
    if (c.req.query('type') === 'deploy') {
      const at = now();
      const since = Number(c.req.query('since') ?? 0) * 1000;
      const { accesses, windows } = await store.deployRules(sender.id, Math.max(Number.isFinite(since) ? since : 0, at - READ_BACK));
      return c.text(deployLines(accesses, windows, at));
    }
    return c.json({ send: sender.askedAt > sender.lastAt && now() - sender.lastAt >= MIN_GAP });
  });

  // ---------- Écran : réservé au propriétaire ----------

  app.use('/api/*', async (c, next) => {
    if (!(await deps.isOwner(c.req.raw).catch(() => false))) return c.json({ error: 'Accès refusé.' }, 401);
    // Un autre site ne doit pas pouvoir agir avec la session ouverte dans le navigateur.
    if (c.req.method !== 'GET' && c.req.header('Sec-Fetch-Site') !== 'same-origin') return c.json({ error: 'Requête refusée.' }, 403);
    await next();
  });

  app.get('/api/state', async (c) => c.json(await store.state(now())));
  /** Demande des nouvelles à toutes les applis. Chacune répond quand elle vient voir. */
  app.post('/api/refresh', async (c) => {
    await store.ask(now());
    return c.body(null, 204);
  });
  app.get('/api/journal', async (c) => c.json(await store.journal(c.req.query('appli'))));

  app.get('/api/apps/:id/history', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    const days = Number(c.req.query('days') ?? 90);
    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) return c.json({ error: 'Période invalide.' }, 400);
    return c.json(await store.history(found.id, days, now()));
  });

  app.get('/api/notifications', async (c) => c.json<Notifications>(await notifications.view()));
  app.post('/api/notifications/test', async (c) =>
    c.json<Delivery[]>(
      await deliver(await notifications.channels(), {
        title: 'Vigie : essai',
        body: 'Ce canal fonctionne. Rien n’est à régler.',
        priority: 'normal',
      }),
    ),
  );

  app.put('/api/notifications/:id', async (c) => {
    const values = z.record(z.string(), z.string()).safeParse(await c.req.json().catch(() => null));
    if (!values.success) return c.json({ error: 'Réglage illisible.' }, 400);
    const connection = await notifications.connect(c.req.param('id'), values.data);
    return connection ? c.json<Connection>(connection) : c.notFound();
  });
  app.delete('/api/notifications/:id', async (c) =>
    (await notifications.disconnect(c.req.param('id'))) ? c.body(null, 204) : c.notFound(),
  );

  app.post('/api/devices/key', async (c) => c.json({ key: await notifications.deviceKey() }));
  app.post('/api/devices', async (c) => {
    const input = deviceInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: 'Cet appareil n’est pas reconnu.' }, 400);
    await notifications.addDevice(input.data);
    return c.body(null, 204);
  });
  app.delete('/api/devices/:id', async (c) => {
    await notifications.removeDevice(c.req.param('id'));
    return c.body(null, 204);
  });

  app.post('/api/look', async (c) => {
    const input = lookInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: BAD_INPUT }, 400);
    return c.json<Look>(await lookAt(input.data.url, deps.fetch, deps.certificate, now));
  });

  app.get('/api/apps/:id/month/:month', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    const month = monthOf(c.req.param('month'));
    if (!month) return c.json({ error: 'Mois invalide.' }, 400);
    return c.json<MonthView>(await store.month(found.id, ...month));
  });

  app.post('/api/apps', async (c) => {
    const input = appInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: input.error.issues[0]?.path[0] === 'rebootSteps' ? BAD_STEPS : BAD_INPUT }, 400);
    const key = newKey();
    const id = await store.addApp(input.data, await hashKey(key), now());
    return c.json({ id, key }, 201);
  });

  /** Le premier contrôle, tout de suite après l'ajout. Ensuite, c'est le passage régulier. */
  app.post('/api/apps/:id/check', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    await Promise.all([probeAll(store, deps.fetch, now, found.id), readCertificates(store, deps.certificate, now, found.id)]);
    return c.body(null, 204);
  });

  app.put('/api/apps/:id', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    const input = appInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: input.error.issues[0]?.path[0] === 'rebootSteps' ? BAD_STEPS : BAD_INPUT }, 400);
    await store.updateApp(found, input.data, now());
    return c.body(null, 204);
  });

  app.post('/api/apps/:id/reminders', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    const input = reminderInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: BAD_REMINDER }, 400);
    if (!(await store.addReminder(found, input.data, now()))) return c.json({ error: 'Trop de rappels pour cette appli.' }, 422);
    return c.body(null, 201);
  });

  const reminderOf = async (c: Context) => {
    const app = await store.find(c.req.param('id') ?? '');
    const id = Number(c.req.param('reminder'));
    const reminder = app && Number.isSafeInteger(id) ? await store.reminder(app.id, id) : null;
    return app && reminder ? { app, reminder } : null;
  };

  app.put('/api/apps/:id/reminders/:reminder', async (c) => {
    const found = await reminderOf(c);
    if (!found) return c.notFound();
    const input = reminderInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: BAD_REMINDER }, 400);
    await store.updateReminder(found.app, found.reminder.id, input.data, now());
    return c.body(null, 204);
  });

  app.post('/api/apps/:id/reminders/:reminder/done', async (c) => {
    const found = await reminderOf(c);
    if (!found) return c.notFound();
    // Sans corps, comme avant : fait, sans note.
    const body = await c.req.text();
    const input = doneInput.safeParse(body ? parsed(body) : { note: null });
    if (!input.success) return c.json({ error: BAD_NOTE }, 400);
    await store.remindedDone(found.app, found.reminder, input.data.note, now());
    return c.body(null, 204);
  });

  app.delete('/api/apps/:id/proofs/:proof', async (c) => {
    const found = await store.find(c.req.param('id'));
    const id = Number(c.req.param('proof'));
    return found && Number.isSafeInteger(id) && (await store.removeProof(found, id, now())) ? c.body(null, 204) : c.notFound();
  });

  app.post('/api/apps/:id/notes', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    const input = noteInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: BAD_SOLUTION }, 400);
    await store.addNote(found, input.data.item, input.data.text, now());
    return c.body(null, 201);
  });

  app.delete('/api/apps/:id/notes/:note', async (c) => {
    const found = await store.find(c.req.param('id'));
    const id = Number(c.req.param('note'));
    return found && Number.isSafeInteger(id) && (await store.removeNote(found.id, id)) ? c.body(null, 204) : c.notFound();
  });

  app.post('/api/apps/:id/reminders/:reminder/later', async (c) => {
    const found = await reminderOf(c);
    if (!found) return c.notFound();
    await store.remindedLater(found.app, found.reminder, now());
    return c.body(null, 204);
  });

  app.delete('/api/apps/:id/reminders/:reminder', async (c) => {
    const found = await reminderOf(c);
    if (!found) return c.notFound();
    await store.removeReminder(found.app, found.reminder, now());
    return c.body(null, 204);
  });

  app.post('/api/apps/:id/deploys', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    const input = deployInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: BAD_DEPLOY }, 400);
    const token = newToken();
    const id = await store.addDeploy(found, input.data, await hashKey(token), now());
    return id === null ? c.json({ error: 'Trop d’accès de déploiement pour ce serveur.' }, 422) : c.json({ id, token }, 201);
  });

  const deployOf = async (c: Context) => {
    const app = await store.find(c.req.param('id') ?? '');
    const id = Number(c.req.param('deploy'));
    const access = app && Number.isSafeInteger(id) ? await store.deploy(app.id, id) : null;
    return app && access ? { app, access } : null;
  };

  app.put('/api/apps/:id/deploys/:deploy', async (c) => {
    const found = await deployOf(c);
    if (!found) return c.notFound();
    const input = deployInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: BAD_DEPLOY }, 400);
    await store.updateDeploy(found.app, found.access.id, input.data, now());
    return c.body(null, 204);
  });

  app.post('/api/apps/:id/deploys/:deploy/token', async (c) => {
    const found = await deployOf(c);
    if (!found) return c.notFound();
    const token = newToken();
    await store.renewDeploy(found.app, found.access, await hashKey(token), now());
    return c.json({ id: found.access.id, token }, 201);
  });

  app.delete('/api/apps/:id/deploys/:deploy', async (c) => {
    const found = await deployOf(c);
    if (!found) return c.notFound();
    await store.removeDeploy(found.app, found.access, now());
    return c.body(null, 204);
  });

  app.post('/api/apps/:id/key', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    const key = newKey();
    await store.setKey(found, await hashKey(key), now());
    return c.json({ id: found.id, key }, 201);
  });

  app.delete('/api/apps/:id/key', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    await store.setKey(found, null, now());
    return c.body(null, 204);
  });

  app.delete('/api/apps/:id', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    await store.removeApp(found, now());
    return c.body(null, 204);
  });

  return app;
}
