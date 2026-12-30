import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { COLORS, ENVS, ICONS, type AppInput, type Connection, type Delivery, type Notifications } from '../../../shared/contract.ts';
import { hashKey, keyFrom, newKey } from '../domain/keys.ts';
import { parseReport } from '../domain/report.ts';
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
}

const MAX_BYTES = 128 * 1024;
/** Une clé volée ne doit pas pouvoir épuiser les écritures gratuites de la base. */
const MIN_GAP = 30_000;

/** Un an suffit à l'écran et borne la lecture. */
const MAX_DAYS = 366;

const BAD_INPUT = 'Vérifie le nom et l’adresse de contrôle : elle doit commencer par https://';
const appInput: z.ZodType<AppInput> = z.strictObject({
  name: z.string().trim().min(1).max(40),
  color: z.enum(COLORS),
  icon: z.enum(ICONS),
  healthUrl: z
    .url({ protocol: /^https$/ })
    .max(300)
    .nullable(),
  env: z.enum(ENVS).optional(),
});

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

  app.post('/ingest/report', async (c) => {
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

  // ---------- Écran : réservé au propriétaire ----------

  app.use('/api/*', async (c, next) => {
    if (!(await deps.isOwner(c.req.raw).catch(() => false))) return c.json({ error: 'Accès refusé.' }, 401);
    // Un autre site ne doit pas pouvoir agir avec la session ouverte dans le navigateur.
    if (c.req.method !== 'GET' && c.req.header('Sec-Fetch-Site') !== 'same-origin') return c.json({ error: 'Requête refusée.' }, 403);
    await next();
  });

  app.get('/api/state', async (c) => c.json(await store.state(now())));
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
    try {
      const connection = await notifications.connect(c.req.param('id'), values.data);
      return connection ? c.json<Connection>(connection) : await c.notFound();
    } catch (e) {
      if (e instanceof Rejected) return c.json({ error: e.message }, 422);
      throw e;
    }
  });
  app.delete('/api/notifications/:id', async (c) =>
    (await notifications.disconnect(c.req.param('id'))) ? c.body(null, 204) : c.notFound(),
  );

  app.post('/api/apps', async (c) => {
    const input = appInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: BAD_INPUT }, 400);
    const key = newKey();
    const id = await store.addApp(input.data, await hashKey(key), now());
    return c.json({ id, key }, 201);
  });

  app.put('/api/apps/:id', async (c) => {
    const found = await store.find(c.req.param('id'));
    if (!found) return c.notFound();
    const input = appInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: BAD_INPUT }, 400);
    await store.updateApp(found, input.data, now());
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
