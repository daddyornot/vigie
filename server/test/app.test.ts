import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import type { AppInput, DayView, LogEntry, Look, MonthView, Notifications, RebootPlan, State } from '../../shared/contract.ts';
import { d1 } from '../src/cloudflare/d1.ts';
import type { Validity } from '../src/domain/certificate.ts';
import { announce } from '../src/domain/alerts.ts';
import { probeAll, readCertificates, type Fetch } from '../src/domain/probe.ts';
import { noPlan } from '../src/domain/reboot.ts';
import { readRelease } from '../src/domain/release.ts';
import { createApp } from '../src/http/app.ts';
import { migrations, sqlite } from '../src/node/sqlite.ts';
import { NotificationCenter } from '../src/notify/center.ts';
import { newIdentity } from '../src/notify/push.ts';
import { startCode } from '../src/notify/telegram.ts';
import type { Message, Notifier, Settings } from '../src/notify/notifier.ts';
import type { Db } from '../src/store/db.ts';
import { Store } from '../src/store/store.ts';
import { MIN, NOW } from './helpers.ts';

const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: 'wrangler.jsonc', persist: false });
afterAll(() => proxy.dispose());

/** Une vraie base D1 locale, vidée puis recréée par les mêmes migrations qu'en ligne. */
async function freshD1(): Promise<Db> {
  const tables = [
    'report',
    'probe',
    'probe_day',
    'outage',
    'activity',
    'history',
    'version',
    'alert',
    'script',
    'setting',
    'item_state',
    'place',
    'reminder',
    'proof',
    'note',
    'certificate',
    'start',
    'log',
    'script_release',
    'app',
  ];
  await proxy.env.DB.batch(tables.map((t) => proxy.env.DB.prepare(`DROP TABLE IF EXISTS ${t}`)));
  for (const sql of migrations()) {
    const statements = sql
      .replace(/--.*$/gm, '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    await proxy.env.DB.batch(statements.map((s) => proxy.env.DB.prepare(s)));
  }
  return d1(proxy.env.DB);
}

const DAY = 24 * 60 * MIN;
const INPUT: AppInput = { name: 'L’Étoile', color: 'terre', icon: 'lune', healthUrl: 'https://a.example/health' };
const REPORT = { v: 1, version: '1.0.0', activity: { label: 'pages vues', count: 3 } };

// Le même contrat sur les deux bases : c'est ce qui rend le déménagement possible.
describe.each([
  ['SQLite', async () => sqlite()],
  ['Cloudflare D1', freshD1],
])('tableau de bord sur %s', (_, open) => {
  let now: number, owner: boolean, db: Db, store: Store, app: ReturnType<typeof createApp>;
  beforeEach(async () => {
    now = NOW;
    owner = true;
    db = await open();
    store = new Store(db);
    reply.mockReset();
    web.mockReset();
    validity = { from: NOW - 30 * DAY, to: NOW + 60 * DAY };
    app = build();
  });

  const reply = vi.fn<Fetch>();
  const web = vi.fn<Fetch>();
  let validity: Validity | null;
  const env = { SETTINGS_KEY: 'ab'.repeat(32) };
  const center = (over: { env?: Settings; extra?: Notifier[] } = {}) =>
    new NotificationCenter({ store, now: () => now, fetch: reply, env, ...over });
  const build = (over: Parameters<typeof center>[0] = {}) =>
    createApp({
      store,
      isOwner: async () => owner,
      now: () => now,
      notifications: center(over),
      fetch: web,
      certificate: async () => validity,
    });

  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = { 'Sec-Fetch-Site': 'same-origin' }) =>
    app.request(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const send = (key: string, body: unknown = REPORT) => {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    return app.request('/ingest/report', {
      method: 'POST',
      body: raw,
      headers: { Authorization: `Bearer ${key}`, 'Content-Length': String(new TextEncoder().encode(raw).length) },
    });
  };
  const add = async (over: Partial<AppInput> = {}) =>
    (await call('POST', '/api/apps', { ...INPUT, ...over })).json<{ id: string; key: string }>();
  const view = async () => (await (await call('GET', '/api/state')).json<State>()).apps;
  const journal = async () => (await (await call('GET', '/api/journal')).json<LogEntry[]>()).map((l) => l.text);

  it('ajoute une appli, reçoit son rapport et l’affiche', async () => {
    const { id, key } = await add();
    expect(id).toBe('l-etoile');
    expect((await view())[0]).toMatchObject({ status: 'waiting', hasKey: true, report: null });
    expect((await send(key)).status).toBe(204);
    const [a] = await view();
    expect(a).toMatchObject({ status: 'ok', report: REPORT, reportAt: new Date(NOW).toISOString(), versions: [{ version: '1.0.0' }] });
    expect(a!.activity!.hours.at(-1)).toBe(3);
  });

  it('ne demande des nouvelles à une appli que si le propriétaire en veut', async () => {
    const { key } = await add();
    const wanted = async (k = key) => {
      const r = await app.request('/ingest/report', { headers: { Authorization: `Bearer ${k}` } });
      return r.status === 200 ? r.json<unknown>() : r.status;
    };
    await send(key);
    now += MIN;
    expect(await wanted()).toEqual({ send: false });
    expect(await wanted('vigie_inconnue')).toBe(401);
    expect((await call('POST', '/api/refresh', undefined, {})).status).toBe(403);
    expect((await call('POST', '/api/refresh')).status).toBe(204);
    expect(await wanted()).toEqual({ send: true });
    now += 1000;
    expect((await send(key)).status).toBe(204);
    expect(await wanted()).toEqual({ send: false });
    // Un rapport vient d'arriver : le suivant serait refusé, l'appli attend.
    now += 1000;
    await call('POST', '/api/refresh');
    expect(await wanted()).toEqual({ send: false });
    now += MIN;
    expect(await wanted()).toEqual({ send: true });
  });

  it('compte les redémarrages, sans les mises en ligne ni les copies d’une même appli', async () => {
    const { key } = await add();
    const start = async (startedAt: number, version = '1.0.0') => {
      now += 5 * MIN;
      expect((await send(key, { v: 1, version, startedAt: new Date(startedAt).toISOString() })).status).toBe(204);
      return (await view())[0]!;
    };
    expect((await start(NOW)).restarts).toBe(0);
    expect((await start(NOW + MIN, '1.1.0')).restarts).toBe(0);
    for (let i = 0; i < 3; i++) {
      await start(NOW + 2 * MIN, '1.1.0');
      expect((await start(NOW + 3 * MIN, '1.1.0')).restarts).toBe(2);
    }
    expect((await view())[0]!.points).toEqual([]);
    const often = await start(NOW + 4 * MIN, '1.1.0');
    expect(often.points).toMatchObject([{ rubric: 'health', key: 'restarts', weight: 2, title: 'Redémarre souvent' }]);
    await start(NOW + 5 * MIN, '1.1.0');
    expect((await journal()).filter((l) => l === 'Appli redémarrée')).toHaveLength(3);
    now += 7 * 60 * MIN;
    expect((await view())[0]).toMatchObject({ restarts: 0 });
  });

  it('garde les versions et les pannes d’une appli même si une autre en a beaucoup', async () => {
    const calm = await add();
    const busy = await add({ name: 'Essais' });
    await send(calm.key);
    const target = { id: calm.id, name: 'L’Étoile', down: false };
    await store.probed(target, false, 10, now);
    await store.probed({ ...target, down: true }, true, 10, now + MIN);
    await db.write([
      `INSERT INTO version (app_id, since, version)
       WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 201) SELECT ?, ? + i, 'essai-' || i FROM n`,
      busy.id,
      now,
    ]);
    const all = await view();
    const [a, b] = [calm, busy].map((x) => all.find((v) => v.id === x.id));
    expect(a!.versions).toHaveLength(1);
    expect(a!.outages).toHaveLength(1);
    expect(b!.versions).toHaveLength(10);
    expect(b!.versions[0]!.version).toBe('essai-201');
  });

  it('ne garde de la clé que son empreinte et ne la montre qu’une fois', async () => {
    const { key } = await add();
    const seen = JSON.stringify([await view(), await journal()]);
    expect(seen).not.toContain(key);
    expect(seen).not.toContain('key_hash');
  });

  it('ferme l’écran à toute autre personne, y compris si le contrôle plante', async () => {
    owner = false;
    for (const [m, p] of [
      ['GET', '/api/state'],
      ['GET', '/api/journal'],
      ['GET', '/api/notifications'],
      ['POST', '/api/notifications/test'],
      ['PUT', '/api/notifications/telegram'],
      ['DELETE', '/api/notifications/telegram'],
      ['GET', '/api/apps/x/history'],
      ['POST', '/api/apps'],
      ['DELETE', '/api/apps/x'],
      ['PUT', '/api/apps/x'],
      ['POST', '/api/apps/x/key'],
      ['POST', '/api/apps/x/reminders'],
      ['PUT', '/api/apps/x/reminders/1'],
      ['POST', '/api/apps/x/reminders/1/done'],
      ['POST', '/api/apps/x/reminders/1/later'],
      ['DELETE', '/api/apps/x/reminders/1'],
      ['DELETE', '/api/apps/x/proofs/1'],
      ['POST', '/api/look'],
      ['POST', '/api/devices'],
      ['POST', '/api/devices/key'],
      ['DELETE', '/api/devices/x'],
      ['POST', '/api/apps/x/check'],
      ['GET', '/api/apps/x/month/2026-12'],
      ['GET', '/api/inconnu'],
    ] as const)
      expect((await call(m, p)).status, `${m} ${p}`).toBe(401);
    const broken = createApp({
      store,
      isOwner: () => Promise.reject(new Error('x')),
      now: () => now,
      notifications: center(),
      fetch: web,
      certificate: async () => null,
    });
    expect((await broken.request('/api/state')).status).toBe(401);
  });

  it('refuse une action venue d’un autre site', async () => {
    expect((await call('POST', '/api/apps', INPUT, { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect((await call('POST', '/api/apps', INPUT, {})).status).toBe(403);
    expect(await view()).toEqual([]);
  });

  it('refuse les clés fausses, remplacées ou révoquées', async () => {
    const { id, key } = await add();
    expect((await app.request('/ingest/report', { method: 'POST' })).status).toBe(401);
    expect((await send('au hasard')).status).toBe(401);
    expect((await send(`vigie_${'0'.repeat(64)}`)).status).toBe(401);
    const { key: second } = await (await call('POST', `/api/apps/${id}/key`)).json<{ key: string }>();
    expect((await send(key)).status).toBe(401);
    expect((await send(second)).status).toBe(204);
    await call('DELETE', `/api/apps/${id}/key`);
    now += 5 * MIN;
    expect((await send(second)).status).toBe(401);
    expect((await view())[0]).toMatchObject({ hasKey: false });
  });

  it('la clé d’une appli ne touche que cette appli', async () => {
    const a = await add();
    const b = await add();
    expect(b.id).toBe('l-etoile-2');
    await send(a.key);
    expect((await view()).map((x) => x.status)).toEqual(['ok', 'waiting']);
  });

  it('garde le dernier bon rapport quand le suivant est refusé, et ne le note qu’une fois', async () => {
    const { key } = await add();
    await send(key);
    for (let i = 0; i < 3; i++) {
      now += 5 * MIN;
      expect((await send(key, { ...REPORT, version: 'lea@exemple.fr' })).status).toBe(422);
    }
    const [a] = await view();
    expect(a).toMatchObject({ report: REPORT, refusal: { why: 'version : ressemble à une adresse e-mail' } });
    expect((await journal()).filter((t) => t.startsWith('Rapport refusé'))).toHaveLength(1);
    now += 5 * MIN;
    await send(key);
    expect((await view())[0]!.status).toBe('ok');
    expect((await journal())[0]).toBe('Rapports de nouveau acceptés');
  });

  it('freine les envois trop rapprochés et refuse les rapports énormes', async () => {
    const { key } = await add();
    await send(key);
    now += 10_000;
    expect((await send(key)).status).toBe(429);
    now += 5 * MIN;
    expect((await send(key, 'x'.repeat(200_000))).status).toBe(422);
  });

  it('ne dit pas en retard une tâche partie juste avant l’heure, mais le dit si elle s’arrête ensuite', async () => {
    const { key } = await add();
    const ago = (min: number) => new Date(NOW - min * MIN - 60).toISOString();
    const job = { id: 'j', label: 'Purge', state: 'ok', lastAt: ago(0), nextAt: new Date(NOW).toISOString() };
    const jobs = [{ ...job, runs: [0, 30, 60].map((min) => ({ at: ago(min), state: 'ok' })) }];
    now += 27 * MIN;
    await send(key, { ...REPORT, jobs });
    expect((await view())[0]!.points).toEqual([]);
    now += 20 * MIN;
    await send(key, { ...REPORT, jobs });
    expect((await view())[0]!.points.map((p) => p.title)).toEqual(['Purge']);
  });

  it('additionne l’activité par heure et retient les changements de version', async () => {
    const { key } = await add();
    await send(key);
    now += 5 * MIN;
    await send(key);
    now += 60 * MIN;
    await send(key, { ...REPORT, version: '1.1.0' });
    const [a] = await view();
    expect(a!.activity!.hours.slice(-2)).toEqual([6, 3]);
    expect(a!.versions.map((v) => v.version)).toEqual(['1.1.0', '1.0.0']);
  });

  it('garde un relevé par jour, même après le ménage, sans perdre une mesure absente du dernier rapport', async () => {
    const { id, key } = await add();
    const metric = (id: string, value: number) => ({ id, label: id, value, unit: 'count' });
    await send(key, { ...REPORT, metrics: [metric('clubs', 2), metric('disk', 40)] });
    now += 5 * MIN;
    await send(key, { ...REPORT, metrics: [metric('disk', 41)] });
    now += 24 * 60 * MIN;
    await send(key, { v: 1, version: '1.0.0', metrics: [metric('disk', 42)] });
    now += 5 * MIN;
    await send(key, { v: 1, version: '1.0.0' });
    now += 60 * 24 * 60 * MIN;
    await store.tidy(now);
    const rows = await db.all<{ metrics: string; activity: number | null }>('SELECT metrics, activity FROM history ORDER BY day');
    expect(rows.map((r) => ({ activity: r.activity, metrics: JSON.parse(r.metrics) as unknown }))).toEqual([
      { activity: 6, metrics: { clubs: { label: 'clubs', value: 2, unit: 'count' }, disk: { label: 'disk', value: 41, unit: 'count' } } },
      { activity: null, metrics: { disk: { label: 'disk', value: 42, unit: 'count' } } },
    ]);
    await call('DELETE', `/api/apps/${id}`);
    expect(await db.all('SELECT * FROM history')).toEqual([]);
  });

  it('compare l’activité à celle d’un jour ordinaire, sans compter aujourd’hui', async () => {
    const { key } = await add();
    const usual = async () => (await store.state(now)).apps[0]?.activity?.usual;
    const report = (count: number) => send(key, { v: 1, version: '1', activity: { label: 'visites', count } });
    for (const count of [100, 120, 900, 110]) {
      await report(count);
      now += 24 * 60 * MIN;
    }
    await report(5);
    expect(await usual()).toBeNull();
    now += 24 * 60 * MIN;
    await report(1);
    expect(await usual()).toBe(110);
  });

  it('rend l’historique jour par jour, mesures et contrôles réunis', async () => {
    const { id, key } = await add();
    await add({ name: 'Autre' });
    const disk = (value: number) => [{ id: 'disk', label: 'Disque', value, unit: 'percent' }];
    await send(key, { ...REPORT, metrics: disk(40) });
    now += 24 * 60 * MIN;
    await store.probed({ id, name: 'L’Étoile', down: false }, true, 10, now);
    now += 24 * 60 * MIN;
    await send(key, { v: 1, version: '1.0.0', metrics: disk(42) });
    const history = async (query = '') => (await call('GET', `/api/apps/${id}/history${query}`)).json<DayView[]>();
    const today = { day: '2026-12-26', metrics: { disk: { label: 'Disque', value: 42, unit: 'percent' } }, activity: null, probes: null };
    expect(await history()).toEqual([
      { day: '2026-12-24', metrics: { disk: { label: 'Disque', value: 40, unit: 'percent' } }, activity: 3, probes: null },
      { day: '2026-12-25', metrics: {}, activity: null, probes: { total: 1, good: 1 } },
      today,
    ]);
    expect(await history('?days=1')).toEqual([today]);
    for (const days of ['0', '367', '1.5', 'x']) expect((await call('GET', `/api/apps/${id}/history?days=${days}`)).status).toBe(400);
    expect((await call('GET', '/api/apps/inconnue/history')).status).toBe(404);
  });

  it('prévient avant que la mémoire soit pleine, et se tait après un nettoyage', async () => {
    const { key } = await add();
    const day = async (value: number) => {
      now += 24 * 60 * MIN;
      const metrics = [
        { id: 'memory', label: 'Mémoire', value, unit: 'percent' },
        { id: 'mails', label: 'Mails lus', value, unit: 'percent' },
        { id: 'disk', label: 'Disque', value, unit: 'count' },
      ];
      expect((await send(key, { v: 1, version: '1.0.0', metrics })).status).toBe(204);
      return (await store.state(now)).apps[0]!.points.filter((p) => p.rubric === 'metrics');
    };
    for (const value of [60, 64, 68, 72, 76]) expect(await day(value)).toEqual([]);
    expect(await day(80)).toMatchObject([
      {
        key: 'forecast:memory',
        weight: 2,
        title: 'Mémoire : bientôt plus de place',
        why: expect.stringContaining('dans 6 jours') as string,
      },
    ]);
    expect(await day(30)).toEqual([]);
  });

  it('filtre le journal sur une appli', async () => {
    const { id } = await add();
    await add({ name: 'Autre' });
    const lines = await (await call('GET', `/api/journal?appli=${id}`)).json<LogEntry[]>();
    expect(lines.map((l) => l.appId)).toEqual([id]);
  });

  it('suit une appli plus récente que Vigie, en signalant ce qu’elle ignore', async () => {
    const { key } = await add();
    expect((await send(key, { ...REPORT, mood: 'x' })).status).toBe(204);
    expect((await view())[0]).toMatchObject({ report: REPORT, ignored: ['mood'], status: 'attention' });
    now += 5 * MIN;
    await send(key);
    expect((await view())[0]).toMatchObject({ ignored: [], status: 'ok' });
  });

  it('suit un script planifié à côté du rapport, et l’oublie avec l’appli', async () => {
    const { id, key } = await add();
    await send(key);
    const run = { v: 1, label: 'Sauvegarde', everyMinutes: 60, ok: false, durationMs: 2000, detail: 'Arrêt avec le code 1.' };
    for (let i = 0; i < 12; i++) {
      now += MIN;
      expect(await store.ran(id, { ...run, v: 1 }, now)).toBe(true);
    }
    const [a] = await view();
    expect(a).toMatchObject({ report: REPORT, scripts: [{ id: 'script:sauvegarde', state: 'failed', durationMs: 2000 }] });
    expect(a!.scripts[0]!.runs).toHaveLength(10);
    expect(await store.lastScriptAt(id)).toBe(now);
    await call('DELETE', `/api/apps/${id}`);
    expect(await db.all('SELECT * FROM script')).toEqual([]);
  });

  it('modifie une appli sans toucher à son identifiant, sa clé ni son historique', async () => {
    const { id, key } = await add();
    await send(key);
    const next = { ...INPUT, name: 'Comète', color: 'miel' as const };
    expect((await call('PUT', `/api/apps/${id}`, next)).status).toBe(204);
    now += 5 * MIN;
    expect((await send(key)).status).toBe(204);
    expect((await view())[0]).toMatchObject({ ...next, id, versions: [{ version: '1.0.0' }] });
    expect(await journal()).toContain('Appli renommée, avant : L’Étoile');
    expect((await call('PUT', `/api/apps/${id}`, { ...next, name: '' })).status).toBe(400);
    expect((await call('PUT', '/api/apps/inconnue', next)).status).toBe(404);
  });

  it('retient l’environnement, et le garde si l’écran ne le dit pas', async () => {
    const { id } = await add({ env: 'staging' });
    await add({ name: 'Zénith' });
    expect((await view()).map((a) => a.env)).toEqual(['staging', 'production']);
    await call('PUT', `/api/apps/${id}`, INPUT);
    expect((await view())[0]!.env).toBe('staging');
    await call('PUT', `/api/apps/${id}`, { ...INPUT, env: 'production' });
    expect((await view())[0]!.env).toBe('production');
    expect((await call('PUT', `/api/apps/${id}`, { ...INPUT, env: 'ailleurs' })).status).toBe(400);
  });

  it('retient depuis quand une fonction ou un contrôle est dans son état', async () => {
    const { id, key } = await add();
    const report = (state: string, level: string) => ({
      ...REPORT,
      features: [{ id: 'promo', label: 'Codes promo', state }],
      checks: [{ id: 'mail', label: 'E-mails', level, value: 'x' }],
    });
    const at = (n: number) => new Date(NOW + n * 5 * MIN).toISOString();
    for (const body of [report('on', 'ok'), report('on', 'ok'), report('off', 'warn'), report('off', 'ok')]) {
      await send(key, body);
      now += 5 * MIN;
    }
    expect((await view())[0]!.changes).toEqual([
      { item: 'check:mail', state: 'ok', at: at(3) },
      { item: 'check:mail', state: 'warn', at: at(2) },
      { item: 'feature:promo', state: 'off', at: at(2) },
      { item: 'check:mail', state: 'ok', at: at(0) },
      { item: 'feature:promo', state: 'on', at: at(0) },
    ]);
    expect((await journal()).filter((t) => t.startsWith('Fonction'))).toEqual(['Fonction coupée : Codes promo']);
    // Après un an, seul le dernier état connu reste.
    await store.tidy(now + 400 * 24 * 60 * MIN);
    expect((await view())[0]!.changes.map((c) => c.at)).toEqual([at(3), at(2)]);
    await call('DELETE', `/api/apps/${id}`);
    expect(await db.all('SELECT * FROM item_state')).toEqual([]);
  });

  it('oublie le dernier contrôle quand l’adresse change, et ferme la coupure en cours', async () => {
    const { id } = await add();
    await probeAll(
      store,
      async () => new Response(null, { status: 500 }),
      () => now,
    );
    await call('PUT', `/api/apps/${id}`, { ...INPUT, color: 'miel' });
    expect((await view())[0]).toMatchObject({ status: 'down', outages: [{ to: null }] });
    await call('PUT', `/api/apps/${id}`, { ...INPUT, healthUrl: null });
    expect((await view())[0]).toMatchObject({ status: 'waiting', probe: null, outages: [{ to: new Date(now).toISOString() }] });
  });

  it('garde ce qui a marché, 5 notes par problème, et refuse une donnée personnelle', async () => {
    const { id } = await add();
    const path = `/api/apps/${id}/notes`;
    for (let n = 1; n <= 6; n++) {
      now += MIN;
      expect((await call('POST', path, { item: 'jobs/factures', text: `Essai ${n}` })).status).toBe(201);
    }
    await call('POST', path, { item: 'health/check:disk', text: 'Images retirées' });
    const notes = async () => (await view())[0]!.notes;
    expect((await notes()).map((n) => n.text)).toEqual(['Images retirées', 'Essai 6', 'Essai 5', 'Essai 4', 'Essai 3', 'Essai 2']);
    for (const bad of [
      { item: 'jobs/factures', text: 'demander à lea@exemple.fr' },
      { item: 'jobs/<b>', text: 'x' },
      { item: 'jobs/factures', text: 'x'.repeat(301) },
    ])
      expect((await call('POST', path, bad)).status).toBe(400);
    expect((await journal()).join()).not.toContain('Essai');
    const first = (await notes())[0]!.id;
    expect((await call('DELETE', `${path}/${first}`)).status).toBe(204);
    expect((await call('DELETE', `${path}/${first}`)).status).toBe(404);
    expect(await notes()).toHaveLength(5);
    expect((await call('DELETE', `/api/apps/${id}`)).status).toBe(204);
  });

  describe('notifications', () => {
    let sent: Message[], broken: boolean, channel: Notifier, key: string, id: string;
    const failing = { ...REPORT, jobs: [{ id: 'j', label: 'Factures', state: 'failed', failedStep: 'envoi' }] };
    const pass = async (body: unknown = REPORT) => {
      now += 5 * MIN;
      await send(key, body);
      sent = [];
      return announce(store, [channel], now);
    };
    beforeEach(async () => {
      broken = false;
      channel = {
        name: 'essai',
        send: async (m) => {
          if (broken) throw new Error('réponse 500');
          sent.push(m);
        },
      };
      ({ id, key } = await add({ healthUrl: null }));
    });

    it('ne dit pas réglé un rappel repoussé, changé ou retiré, mais bien un rappel fait', async () => {
      const path = `/api/apps/${id}/reminders`;
      const input = { title: 'Tester une restauration', everyMonths: 3, dueOn: '2026-12-24' };
      const raise = async () => {
        await call('POST', path, input);
        await pass();
        await pass();
        expect(sent).toMatchObject([{ title: 'L’Étoile : Tester une restauration' }]);
        return `${path}/${(await view())[0]!.reminders.at(-1)!.id}`;
      };
      const one = await raise();
      expect((await call('POST', `${one}/later`)).status).toBe(204);
      expect((await view())[0]!.reminders[0]!.dueOn).toBe('2026-12-31');
      // Un second clic ne repousse pas davantage.
      expect((await call('POST', `${one}/later`)).status).toBe(204);
      expect((await view())[0]!.reminders[0]!.dueOn).toBe('2026-12-31');
      await pass();
      expect(sent).toEqual([]);
      await call('DELETE', one);

      await call('PUT', await raise(), { ...input, dueOn: '2027-01-02' });
      await pass();
      expect(sent).toEqual([]);
      await call('DELETE', `${path}/${(await view())[0]!.reminders[0]!.id}`);

      await call('DELETE', await raise());
      await pass();
      expect(sent).toEqual([]);

      await call('POST', `${await raise()}/done`);
      await pass();
      expect(sent).toMatchObject([{ title: 'L’Étoile : réglé' }]);
    });

    it('prévient une fois au deuxième passage, puis une fois quand c’est réglé', async () => {
      await pass(failing);
      expect(sent).toEqual([]);
      await pass(failing);
      expect(sent).toEqual([{ title: 'L’Étoile : Factures', body: 'Arrêt à l’étape « envoi ».', priority: 'normal' }]);
      await pass(failing);
      expect(sent).toEqual([]);
      await pass();
      expect(sent).toEqual([{ title: 'L’Étoile : réglé', body: 'Factures, après 15 min.', priority: 'low' }]);
      await pass();
      expect(sent).toEqual([]);
    });

    it('prévient tout de suite d’une tâche rare qui a raté, et une seule fois', async () => {
      const job = (every: number) => ({
        ...REPORT,
        jobs: [
          { id: 'j', label: 'Factures', state: 'failed', lastAt: new Date(now).toISOString(), nextAt: new Date(now + every).toISOString() },
        ],
      });
      await pass(job(5 * MIN));
      expect(sent).toEqual([]);
      await pass();
      const nightly = job(DAY);
      await pass(nightly);
      expect(sent).toMatchObject([{ title: 'L’Étoile : Factures' }]);
      await pass(nightly);
      expect(sent).toEqual([]);
      await pass();
      expect(sent).toMatchObject([{ title: 'L’Étoile : réglé' }]);
    });

    it('prévient dès le premier passage d’un accès nouveau au serveur, même s’il est effacé ensuite', async () => {
      const access = (level: 'ok' | 'bad', value: string) => ({
        ...REPORT,
        checks: [{ id: 'access', label: 'Accès au serveur', level, value }],
      });
      await pass(access('bad', '1 nouvelle clé SSH'));
      expect(sent).toMatchObject([{ title: 'L’Étoile : Accès au serveur' }]);
      await pass(access('ok', 'Rien de nouveau'));
      expect(sent).toMatchObject([{ title: 'L’Étoile : réglé' }]);
    });

    it('ne dit rien d’un problème passager ni d’un point mineur', async () => {
      const minor = { ...REPORT, checks: [{ id: 'm', label: 'E-mails', level: 'warn', value: '2 refusés' }] };
      for (const body of [failing, REPORT, minor, minor, minor]) {
        await pass(body);
        expect(sent).toEqual([]);
      }
    });

    it('regroupe en un message, urgent si l’appli est tombée', async () => {
      await call('PUT', `/api/apps/${id}`, INPUT);
      const target = { id, name: INPUT.name, down: false };
      for (let i = 0; i < 2; i++) {
        await store.probed({ ...target, down: i > 0 }, false, 1, now + 5 * MIN);
        await pass(failing);
      }
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ title: 'L’Étoile : 2 points à régler', priority: 'high' });
      expect(sent[0]!.body).toMatch(/ne répond plus.*\n.*Factures/);
    });

    it('dit que l’alerte vient du staging, sans jamais la rendre urgente', async () => {
      await call('PUT', `/api/apps/${id}`, { ...INPUT, env: 'staging' });
      for (let i = 0; i < 2; i++) {
        await store.probed({ id, name: INPUT.name, down: i > 0 }, false, 1, now + 5 * MIN);
        await pass();
      }
      expect(sent).toMatchObject([{ title: '[Staging] L’Étoile ne répond plus', priority: 'normal' }]);
    });

    it('retente quand aucun canal ne marche, et ne le note qu’une fois', async () => {
      await pass(failing);
      broken = true;
      expect(await pass(failing)).toBe(false);
      expect(await pass(failing)).toBe(false);
      expect((await journal()).filter((t) => t === 'Notification non envoyée par essai : réponse 500')).toHaveLength(1);
      broken = false;
      expect(await pass(failing)).toBe(true);
      expect(sent).toHaveLength(1);
      broken = true;
      expect(await pass()).toBe(false);
      broken = false;
      await pass();
      expect(sent[0]!.title).toBe('L’Étoile : réglé');
    });

    it('oublie les alertes d’une appli retirée', async () => {
      await pass(failing);
      expect(await store.alerts()).toHaveLength(1);
      await call('DELETE', `/api/apps/${id}`);
      expect(await store.alerts()).toEqual([]);
    });

    it('essaie chaque canal à la demande et dit lequel échoue', async () => {
      const bad: Notifier = { name: 'cassé', send: () => Promise.reject(new Error('réponse 401')) };
      app = build({ extra: [channel, bad] });
      expect(await (await call('GET', '/api/notifications')).json()).toMatchObject({ channels: ['essai', 'cassé'] });
      expect(await (await call('POST', '/api/notifications/test')).json()).toEqual([
        { channel: 'essai', error: null },
        { channel: 'cassé', error: 'réponse 401' },
      ]);
    });
  });

  describe('serveur suivi par le script', () => {
    let sent: Message[], broken: boolean, key: string, id: string, startedAt: string;
    type Checks = { id: string; label: string; level: string; value: string; facts?: { label: string; value: string }[] }[];
    const alive = { id: 'uptime', label: 'En marche', level: 'ok', value: 'Depuis 2 jours sans redémarrer' };
    const load = { id: 'load', label: 'Charge', level: 'ok', value: '1 %' };
    const containers = (level: string, value: string) => ({ id: 'containers', label: 'Conteneurs', level, value });
    const GOOD = containers('ok', '2 sur 2 en marche depuis le redémarrage');
    const BAD = containers('bad', 'Pas repartis : base');
    const needed = {
      id: 'reboot',
      label: 'Redémarrage',
      level: 'warn',
      value: 'Attendu après une mise à jour du système',
      facts: [{ label: 'Paquets', value: 'libc6' }],
    };
    const channel: Notifier = {
      name: 'essai',
      send: async (m) => {
        if (broken) throw new Error('réponse 500');
        sent.push(m);
      },
    };
    const tell = async () => {
      sent = [];
      await announce(store, [channel], now);
    };
    const pass = async (checks: Checks = [], server: object = { script: '1.0.0', expected: 2 }) => {
      now += 5 * MIN;
      await send(key, { v: 1, version: '6.1.0', startedAt, server, checks: [alive, load, ...checks] });
      await tell();
    };
    const reboot = () => (startedAt = new Date(now + 4 * MIN).toISOString());
    const one = async () => (await view())[0]!;
    beforeEach(async () => {
      broken = false;
      startedAt = new Date(now - 2 * DAY).toISOString();
      ({ id, key } = await add({ name: 'Phare', healthUrl: null }));
    });

    it('prévient qu’un redémarrage est nécessaire, avec sa priorité, puis une fois par semaine', async () => {
      await call('PUT', `/api/apps/${id}`, { ...INPUT, name: 'Phare', healthUrl: null, rebootSteps: 'Prévenir le club, puis relancer.' });
      await pass([needed]);
      expect(sent).toEqual([]);
      await pass([needed]);
      const message = {
        title: 'Phare : redémarrage nécessaire',
        // Ta note n'y est pas : le message passe par un service extérieur.
        body: [
          'Attendu après une mise à jour du système',
          'Priorité : à la prochaine heure calme. Les programmes déjà lancés gardent l’ancienne bibliothèque jusqu’au redémarrage.',
          'Paquets : libc6',
          'Rien ne s’y oppose, 5 points à vérifier à la main.',
          'Quoi faire : page « Redémarrage » du serveur.',
        ].join('\n'),
        priority: 'normal',
      };
      expect(sent).toEqual([message]);
      now += 7 * DAY - 10 * MIN;
      await pass([needed]);
      expect(sent).toEqual([]);
      await pass([needed]);
      expect(sent).toEqual([message]);
      await pass([needed]);
      expect(sent).toEqual([]);
      // Fait autrement que par un redémarrage : réglé, comme le reste.
      await pass();
      expect(sent).toMatchObject([{ title: 'Phare : réglé' }]);
    });

    it('garde la marche à suivre et le délai si l’écran ne les dit pas, et refuse une donnée personnelle', async () => {
      const input = { ...INPUT, name: 'Phare', healthUrl: null };
      await pass();
      expect(await one()).toMatchObject({ rebootSteps: null, bootMinutes: 10, server: { script: '1.0.0', update: null, boot: null } });
      await call('PUT', `/api/apps/${id}`, { ...input, rebootSteps: 'Prévenir le club.', bootMinutes: 20 });
      await call('PUT', `/api/apps/${id}`, input);
      expect(await one()).toMatchObject({ rebootSteps: 'Prévenir le club.', bootMinutes: 20 });
      const no = await call('PUT', `/api/apps/${id}`, { ...input, rebootSteps: 'écrire à lea@exemple.fr' });
      expect([no.status, (await no.json<{ error: string }>()).error]).toEqual([400, expect.stringContaining('la note doit')]);
      expect((await call('PUT', `/api/apps/${id}`, { ...input, bootMinutes: 1 })).status).toBe(400);
      await call('PUT', `/api/apps/${id}`, { ...input, rebootSteps: null });
      expect((await one()).rebootSteps).toBeNull();
    });

    it('après un redémarrage, attend puis dit une seule fois que tout est reparti', async () => {
      await pass([GOOD, needed]);
      await pass([GOOD, needed]);
      expect(sent).toHaveLength(1);
      now += 30 * MIN;
      await tell();
      await tell();
      expect(sent).toMatchObject([{ body: expect.stringContaining('Dernier rapport') as string }]);

      reboot();
      await pass([BAD]);
      expect(sent).toEqual([]);
      const a = await one();
      expect(a.server!.boot).toEqual({ at: new Date(now).toISOString(), until: new Date(now + 10 * MIN).toISOString(), over: false });
      expect(a.points).toMatchObject([{ key: 'check:containers', weight: 1 }]);
      expect((await journal())[0]).toContain('Serveur redémarré');
      await pass([BAD]);
      expect(sent).toEqual([]);
      await pass([GOOD]);
      expect(sent).toEqual([
        { title: 'Phare : redémarré, tout est reparti', body: 'Conteneurs : 2 sur 2 en marche depuis le redémarrage.', priority: 'normal' },
      ]);
      await pass([GOOD]);
      expect(sent).toEqual([]);
      expect((await one()).server!.boot).toBeNull();
      expect(await store.alerts()).toEqual([]);
    });

    it('dit ce qui bloque après le délai, une fois, puis « rétabli »', async () => {
      await pass([GOOD]);
      reboot();
      for (let i = 0; i < 2; i++) {
        await pass([BAD]);
        expect(sent).toEqual([]);
      }
      // Un envoi raté se retente.
      broken = true;
      await pass([BAD]);
      broken = false;
      await pass([BAD]);
      expect(sent).toEqual([
        { title: 'Phare : problème après le redémarrage', body: '• Conteneurs. Pas repartis : base', priority: 'normal' },
      ]);
      await pass([BAD]);
      expect(sent).toEqual([]);
      await pass([GOOD]);
      expect(sent).toMatchObject([{ title: 'Phare : rétabli', body: expect.stringMatching(/^Conteneurs, après/) as string }]);
      await pass([GOOD]);
      expect(sent).toEqual([]);
    });

    it('sans rien à contrôler, ne dit pas que tout est reparti', async () => {
      const nothing = { script: '1.0.0', expected: 0 };
      await pass([], nothing);
      reboot();
      for (let i = 0; i < 3; i++) await pass([], nothing);
      expect(sent).toMatchObject([{ title: 'Phare : redémarré', body: expect.stringContaining('Rien d’autre') as string }]);
    });

    it('« à vérifier » quand le script ne sait pas quoi attendre, même avec une adresse interne qui répond', async () => {
      const internal = { id: 'internal', label: 'Adresses internes', level: 'ok', value: '1 sur 1 en marche' };
      await pass([GOOD]);
      reboot();
      for (const expected of [1, 1, 0])
        await pass([containers('warn', '0 en marche. Pas encore connu'), internal], { script: '1.0.0', expected });
      expect(sent).toMatchObject([{ title: 'Phare : redémarré, à vérifier', body: expect.stringContaining('0 en marche') as string }]);
    });

    it('un seul contrôle extérieur raté repousse le bilan d’un passage, sans crier au problème', async () => {
      await call('PUT', `/api/apps/${id}`, { ...INPUT, name: 'Phare' });
      const probe = (down: boolean) => store.probed({ id, name: 'Phare', down }, !down, 1, now + 5 * MIN);
      await pass([GOOD]);
      reboot();
      for (let i = 0; i < 2; i++) await pass([GOOD]);
      await probe(true);
      await pass([GOOD]);
      expect(sent).toEqual([]);
      await probe(false);
      await pass([GOOD]);
      expect(sent).toMatchObject([{ title: 'Phare : redémarré, tout est reparti' }]);

      reboot();
      for (let i = 0; i < 2; i++) await pass([GOOD]);
      for (let i = 0; i < 2; i++) {
        await probe(true);
        await pass([GOOD]);
      }
      expect(sent).toMatchObject([{ title: 'Phare : problème après le redémarrage', priority: 'high' }]);
    });

    it('un second redémarrage reçu pendant l’envoi du bilan est annoncé à son tour', async () => {
      await pass([GOOD]);
      reboot();
      for (let i = 0; i < 2; i++) await pass([GOOD]);
      const during: Notifier = {
        name: 'essai',
        send: async () => {
          now += MIN;
          startedAt = new Date(now + 5 * MIN).toISOString();
          await send(key, { v: 1, version: '6.1.0', startedAt, server: { script: '1.0.0', expected: 2 }, checks: [alive, load, BAD] });
        },
      };
      now += 5 * MIN;
      await send(key, { v: 1, version: '6.1.0', startedAt, server: { script: '1.0.0', expected: 2 }, checks: [alive, load, GOOD] });
      await announce(store, [during], now);
      expect((await one()).server!.boot).toMatchObject({ over: false });
      for (let i = 0; i < 2; i++) await pass([BAD]);
      expect(sent).toMatchObject([{ title: 'Phare : problème après le redémarrage' }]);
    });

    it('redit qu’il faut redémarrer si le besoin revient juste après un redémarrage', async () => {
      for (let i = 0; i < 2; i++) await pass([GOOD, needed]);
      reboot();
      await pass([GOOD]);
      const titles: string[] = [];
      for (let i = 0; i < 6; i++) {
        await pass([GOOD, needed]);
        titles.push(...sent.map((m) => m.title));
      }
      expect(titles).toEqual(['Phare : redémarré, tout est reparti', 'Phare : redémarrage nécessaire']);
    });

    it('un serveur qui ne revient pas, ou se tait de nouveau, reste signalé', async () => {
      await pass([GOOD]);
      reboot();
      await pass([BAD]);
      now += 16 * MIN;
      await tell();
      await tell();
      expect(sent).toMatchObject([{ title: 'Phare : Plus de nouvelles' }]);
      now += 5 * MIN;
      reboot();
      await pass([GOOD]);
      expect(sent).toEqual([]);
      await pass([GOOD]);
      await pass([GOOD]);
      expect(sent).toMatchObject([{ title: 'Phare : redémarré, tout est reparti' }]);
    });

    it('un serveur qui redémarre en boucle ne retient pas ses alertes plus d’une heure', async () => {
      await pass([GOOD]);
      const titles: string[] = [];
      for (let i = 0; i < 16; i++) {
        reboot();
        await pass([BAD]);
        titles.push(...sent.map((m) => m.title));
      }
      expect(titles).toContain('Phare : Redémarre souvent');
      expect(titles).toContain('Phare : problème après le redémarrage');
      expect((await journal()).filter((l) => l.includes('Serveur redémarré'))).toHaveLength(3);
    });

    it('n’annonce pas un vieux redémarrage quand un canal arrive plus tard, et retient le dernier démarrage', async () => {
      await pass([GOOD]);
      reboot();
      now += 5 * MIN;
      await send(key, { v: 1, version: '6.2.0', startedAt, server: { script: '1.0.0', expected: 2 }, checks: [alive, load, GOOD] });
      now += 40 * DAY;
      await store.tidy(now);
      await pass([GOOD]);
      expect(sent).toEqual([]);
      reboot();
      await pass([GOOD]);
      expect((await one()).server!.boot).not.toBeNull();
    });

    describe('redémarrage guidé', () => {
      const plan = (over: Partial<RebootPlan> = {}): RebootPlan => ({ ...noPlan(), ...over });
      const input = { ...INPUT, name: 'Phare', healthUrl: null };
      const kernel = { running: '6.1', next: '6.2', spare: '6.1' };
      const full = { script: '1.1.0', expected: 2, kernel, bootDisk: 30, deploy: { active: false }, installing: false };
      const back = { ...full, kernel: { running: '6.2', next: null, spare: '6.1' } };
      let host: string;
      const probed = (up: boolean, down: boolean) => store.probed({ id: host, name: 'Club', down }, up, 1, now);
      /** Un passage de 5 minutes, où l'appli hébergée répond ou non. */
      const step = async (up: boolean, down: boolean, checks: Checks = [GOOD], server: object = full) => {
        now += 5 * MIN;
        await send(key, { v: 1, version: '6.1.0', startedAt, server, checks: [alive, load, ...checks] });
        await probed(up, down);
        await tell();
      };
      const server = async () => (await view()).find((a) => a.id === id)!;
      beforeEach(async () => {
        ({ id: host } = await add({ name: 'Club' }));
        await call('PUT', `/api/apps/${id}`, { ...input, rebootPlan: plan({ hosts: [host] }) });
        await step(true, false);
      });

      it('enregistre les réglages, les garde si l’écran ne les dit pas, et refuse un secret ou une seconde ligne', async () => {
        const commands = { ...noPlan().commands, backup: '/opt/appli/sauver.sh', reboot: 'sudo reboot' };
        const rebootPlan = plan({
          hosts: [host],
          backups: [host, `${host}/script:sauvegarde`],
          commands,
          console: 'https://console.example/',
        });
        await call('PUT', `/api/apps/${id}`, { ...input, rebootPlan, returnMinutes: 30 });
        await call('PUT', `/api/apps/${id}`, input);
        expect(await server()).toMatchObject({ rebootPlan, returnMinutes: 30 });
        for (const bad of [
          { commands: { ...commands, backup: 'mysqldump -psecret base' } },
          { commands: { ...commands, backup: 'sauver.sh\nrm -rf /' } },
          { commands: { ...commands, check: 'curl https://moi:secret@a.example' } },
          { expected: 'mot de passe : secret' },
          { console: 'http://console.example/' },
          { console: 'https://console.example/?token=abcdef' },
        ]) {
          const no = await call('PUT', `/api/apps/${id}`, { ...input, rebootPlan: { ...rebootPlan, ...bad } });
          expect([no.status, await no.text()], JSON.stringify(bad)).toEqual([400, expect.stringContaining('ni jeton')]);
        }
        expect((await call('PUT', `/api/apps/${id}`, { ...input, rebootSteps: 'mot de passe : secret' })).status).toBe(400);
        // Une appli retirée ne reste pas rattachée : une autre pourrait reprendre son identifiant.
        await call('DELETE', `/api/apps/${host}`);
        expect((await server()).rebootPlan).toMatchObject({ hosts: [], backups: [] });
      });

      it('compare à l’état d’avant, et dit que tout est reparti', async () => {
        expect((await call('POST', `/api/apps/${id}/reboot`)).status).toBe(204);
        expect((await server()).reboot!.asked).toMatchObject({ late: false, until: new Date(now + 15 * MIN).toISOString() });
        reboot();
        const open = { ...back, maintenance: { active: true } };
        for (let i = 0; i < 2; i++) await step(true, false, [GOOD], open);
        expect((await server()).reboot!.after).toMatchObject({ over: false });
        expect(sent).toEqual([]);
        await step(true, false, [GOOD], open);
        expect(sent).toEqual([
          {
            title: 'Phare : redémarré, tout est reparti',
            body: 'Conteneurs : 2 sur 2 en marche depuis le redémarrage.\nEn marche : Club.\nLa maintenance est encore active : pense à la couper.',
            priority: 'normal',
          },
        ]);
        expect((await server()).reboot).toMatchObject({
          asked: null,
          after: {
            over: true,
            maintenance: 'on',
            verdict: { state: 'ok' },
            rows: [{ text: '6.2, celui qui était attendu.' }, {}, { text: 'En marche, comme avant.' }],
          },
        });
      });

      it('nomme l’appli qui ne repart pas', async () => {
        reboot();
        for (let i = 0; i < 3; i++) await step(false, i > 0);
        expect(sent.find((m) => m.title.startsWith('Phare'))).toEqual({
          title: 'Phare : problème après le redémarrage',
          body: '• Club : en panne. Marchait avant le redémarrage.\nQuoi faire : page « Redémarrage » du serveur, « Si ça se passe mal ».',
          priority: 'normal',
        });
        expect((await server()).reboot!.after!.verdict).toMatchObject({ state: 'no', why: 'À regarder : Club.' });
      });

      it('ne reproche pas au redémarrage ce qui était déjà en panne', async () => {
        await step(false, false);
        await step(false, true);
        reboot();
        for (let i = 0; i < 3; i++) await step(false, true, [GOOD], back);
        expect(sent).toMatchObject([{ title: 'Phare : redémarré, à vérifier', body: expect.stringContaining('déjà avant') as string }]);
        expect((await server()).reboot!.after!.verdict.state).toBe('old');
      });

      it('une appli coupée par la maintenance, avant le redémarrage, n’était pas en panne', async () => {
        const maintenance = { active: true, since: new Date(now + MIN).toISOString() };
        await step(false, false, [GOOD], { ...full, maintenance });
        expect((await server()).reboot!.checks.find((c) => c.id === 'services')).toMatchObject({ state: 'hand' });
        reboot();
        for (let i = 0; i < 3; i++) await step(false, true, [GOOD], { ...full, maintenance: { active: false } });
        expect(sent.find((m) => m.title.startsWith('Phare'))!.body).toContain('Marchait avant le redémarrage');
      });

      it('prévient une seule fois si le serveur ne revient pas dans le délai réglé, puis quand il revient', async () => {
        await call('PUT', `/api/apps/${id}`, { ...input, returnMinutes: 30 });
        await call('POST', `/api/apps/${id}/reboot`);
        const mine: Message[] = [];
        const wait = async (passes: number) => {
          for (let i = 0; i < passes; i++) {
            now += 5 * MIN;
            await probed(true, false);
            await tell();
            mine.push(...sent.filter((m) => m.title.startsWith('Phare')));
          }
        };
        // Muet depuis 25 minutes : c'était prévu.
        await wait(5);
        expect(mine).toEqual([]);
        await wait(4);
        expect(mine).toEqual([
          {
            title: 'Phare : pas revenu après le redémarrage',
            body: 'Aucune nouvelle depuis 30 min.\nQuoi faire : page « Redémarrage » du serveur, « Si ça se passe mal ».',
            priority: 'high',
          },
        ]);
        expect((await server()).reboot!.checks.every((c) => c.state === 'hand')).toBe(true);
        expect((await server()).reboot).toMatchObject({ asked: { late: true, told: true }, verdict: { title: 'Phare n’est pas revenu' } });
        reboot();
        for (let i = 0; i < 3; i++) await step(true, false, [GOOD], back);
        expect(sent).toMatchObject([{ title: 'Phare : redémarré, tout est reparti' }]);
        expect((await server()).reboot!.asked).toBeNull();
      });

      it('revenu sans redémarrage vu : le dit, sans rien promettre', async () => {
        await call('POST', `/api/apps/${id}/reboot`);
        now += 20 * MIN;
        await probed(true, false);
        await tell();
        await step(true, false);
        expect(sent).toMatchObject([{ title: 'Phare : de nouveau là' }]);
        await step(true, false);
        expect(sent).toEqual([]);
      });

      it('s’annule, et s’oublie si rien ne se passe', async () => {
        await call('POST', `/api/apps/${id}/reboot`);
        await call('DELETE', `/api/apps/${id}/reboot`);
        expect((await server()).reboot!.asked).toBeNull();
        await call('POST', `/api/apps/${id}/reboot`);
        for (let i = 0; i < 16; i++) await step(true, false);
        expect((await server()).reboot!.asked).toBeNull();
        now += 20 * MIN;
        for (let i = 0; i < 2; i++) await tell();
        expect(sent.map((m) => m.title)).toContain('Phare : Plus de nouvelles');
      });
    });

    describe('version du script', () => {
      const sha256 = 'a'.repeat(64);
      const read = async (body: unknown, status = 200) => {
        const fetch = vi.fn<Fetch>(async () => new Response(JSON.stringify(body), { status }));
        await readRelease(store, fetch, now);
        return fetch.mock.calls.length;
      };

      it('annonce une version une seule fois pour tous les serveurs, avec la commande à coller', async () => {
        expect(await read({ version: '1.1.0', sha256, security: null })).toBe(0);
        now += MIN;
        const other = await add({ name: 'Digue', healthUrl: null });
        await send(other.key, { v: 1, version: '6.1.0', checks: [alive, load] });
        await pass();
        expect(await read({ version: '1.1.0', sha256, security: null })).toBe(1);
        expect(await read({ version: '1.1.0', sha256, security: null })).toBe(0);
        await tell();
        expect(sent).toEqual([
          {
            title: 'Script vigie : version 1.1.0',
            body: 'À mettre à jour : Phare, Digue.\nLa commande est dans la fiche du serveur.',
            priority: 'normal',
          },
        ]);
        await tell();
        expect(sent).toEqual([]);
        const [phare, digue] = await view();
        expect(phare!.points).toMatchObject([{ key: 'script', weight: 1, why: 'Version 1.0.0. La 1.1.0 est sortie.' }]);
        expect(digue!.points).toMatchObject([{ key: 'script', why: 'Version sans numéro, donc ancienne. La 1.1.0 est sortie.' }]);
        const { command, security } = phare!.server!.update!;
        expect(security).toBe(false);
        expect(command).toContain(
          '/vigie-script-1.1.0/vigie -o vigie-1.1.0 && echo "' + sha256 + '  vigie-1.1.0" | sha256sum -c - && sudo install',
        );
        await pass([], { script: '1.1.0', expected: 0 });
        expect(sent).toEqual([]);
        expect((await one()).points).toEqual([]);
      });

      it('presse pour un correctif de sécurité, même s’il date d’une version sautée', async () => {
        await pass();
        await read({ version: '1.3.0', sha256, security: '1.2.0' });
        await tell();
        expect(sent).toMatchObject([{ title: 'Script vigie : correctif de sécurité 1.3.0', priority: 'high' }]);
        expect((await one()).points).toMatchObject([{ key: 'script', weight: 2 }]);
        await pass([], { script: '1.2.0' });
        expect((await one()).points).toMatchObject([{ key: 'script', weight: 1 }]);
      });

      it('refuse une fiche douteuse, et dit au bout d’une semaine qu’elle ne sait plus', async () => {
        await pass();
        await read({ version: '1.1.0; rm -rf /', sha256, security: null });
        expect((await one()).server).toMatchObject({ update: null, unsure: false });
        for (let d = 0; d < 7; d++) {
          now += DAY;
          expect(await read({}, 404)).toBe(1);
        }
        expect((await one()).server).toMatchObject({ update: null, unsure: true });
        now += 2 * 60 * MIN;
        await read({ version: '1.0.0', sha256, security: null });
        expect((await one()).server).toMatchObject({ update: null, unsure: false });
        await read({}, 404);
      });
    });
  });

  describe('réglage des canaux dans Vigie', () => {
    const TOKEN = `123456:${'A'.repeat(35)}`;
    const connect = (id: string, values: unknown) => call('PUT', `/api/notifications/${id}`, values);
    const seen = async () => (await call('GET', '/api/notifications')).json<Notifications>();
    const setOf = async (id: string) => (await seen()).setups.find((s) => s.id === id)?.set;
    /** Un faux Telegram, avec les messages reçus par le robot. */
    const telegram = (updates: unknown[]) =>
      reply.mockImplementation(async (url) =>
        url.endsWith('/getMe') ? Response.json({ result: { username: 'mon_bot' } }) : Response.json({ result: updates }),
      );
    const start = (code: string, id: number) => ({ message: { text: `/start ${code}`, chat: { id, type: 'private' } } });

    it('envoie aux appareils abonnés, sans jamais montrer ni garder en clair leur adresse', async () => {
      const { publicKey } = await newIdentity();
      const device = { endpoint: 'https://push.example/secret', p256dh: publicKey, auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
      expect((await call('POST', '/api/devices', device)).status).toBe(422);
      const { key } = await (await call('POST', '/api/devices/key')).json<{ key: string }>();
      expect(await (await call('POST', '/api/devices/key')).json()).toEqual({ key });
      expect((await call('POST', '/api/devices', { ...device, endpoint: 'http://push.example' })).status).toBe(400);

      reply.mockImplementation(async () => new Response(null, { status: 500 }));
      expect((await call('POST', '/api/devices', device)).status).toBe(422);
      expect((await seen()).devices).toEqual([]);

      reply.mockImplementation(async () => new Response(null, { status: 201 }));
      for (let i = 0; i < 2; i++) expect((await call('POST', '/api/devices', device)).status).toBe(204);
      const view = await seen();
      expect(view.channels).toEqual(['les appareils installés']);
      expect(view.devices).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
      expect(JSON.stringify([view, [...(await store.settings())], await (await call('GET', '/api/log')).json()])).not.toContain(
        'push.example',
      );

      // Désabonné depuis le téléphone : Vigie l'apprend en envoyant, le dit et l'oublie.
      reply.mockImplementation(async () => new Response(null, { status: 410 }));
      expect(await (await call('POST', '/api/notifications/test')).json()).toEqual([
        { channel: 'les appareils installés', error: 'plus aucun appareil abonné, à réactiver dans Réglages' },
      ]);
      expect((await seen()).devices).toEqual([]);

      reply.mockImplementation(async () => new Response(null, { status: 201 }));
      await call('POST', '/api/devices', device);
      expect((await call('DELETE', `/api/devices/${(await seen()).devices[0]!}`)).status).toBe(204);
      expect(await seen()).toMatchObject({ devices: [], channels: [] });
    });

    it('branche Telegram avec le seul jeton, et jamais sur la conversation d’un inconnu', async () => {
      const code = await startCode(TOKEN);
      telegram([start('au-hasard', 666), { message: { text: 'coucou', chat: { id: 666, type: 'private' } } }]);
      expect(await (await connect('telegram', { TELEGRAM_BOT_TOKEN: ` ${TOKEN} ` })).json()).toEqual({
        done: false,
        open: `https://t.me/mon_bot?start=${code}`,
      });
      expect(await setOf('telegram')).toBeNull();

      telegram([start(code, 42), start('au-hasard', 666)]);
      expect(await (await connect('telegram', { TELEGRAM_BOT_TOKEN: TOKEN })).json()).toEqual({ done: true });
      const [url, init] = reply.mock.calls.at(-1)!;
      expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
      expect(JSON.parse(init.body as string)).toMatchObject({ chat_id: '42' });
      expect(await seen()).toMatchObject({ channels: ['Telegram'] });
      expect(await journal()).toContain('Telegram : réglé');
    });

    it('ne montre ni ne range jamais un jeton en clair', async () => {
      reply.mockImplementation(async () => new Response('ok'));
      await connect('ntfy', { NTFY_URL: 'https://ntfy.example/sujet-secret', NTFY_TOKEN: 'tk_secret' });
      const kept = JSON.stringify([await seen(), await journal(), await db.all('SELECT * FROM setting')]);
      expect(await setOf('ntfy')).toBe('here');
      expect(kept).not.toMatch(/sujet-secret|tk_secret/);
    });

    it('n’enregistre rien si la saisie est fausse ou si l’essai échoue', async () => {
      const why = async (id: string, values: unknown) => {
        const r = await connect(id, values);
        return [r.status, (await r.json<{ error: string }>()).error];
      };
      expect(await why('telegram', { TELEGRAM_BOT_TOKEN: '123' })).toEqual([422, expect.stringContaining('incomplet')]);
      expect(await why('ntfy', {})).toEqual([422, expect.stringContaining('https://serveur/sujet')]);
      expect(reply).not.toHaveBeenCalled();
      for (const [status, text] of [
        [401, 'ne reconnaît pas ce jeton'],
        [409, 'sert déjà ailleurs'],
      ] as const) {
        reply.mockImplementation(async () => new Response(null, { status }));
        expect(await why('telegram', { TELEGRAM_BOT_TOKEN: TOKEN })).toEqual([422, expect.stringContaining(text)]);
      }
      reply.mockImplementation(async () => new Response(null, { status: 403 }));
      expect(await why('ntfy', { NTFY_URL: 'https://ntfy.example/x' })).toEqual([422, expect.stringContaining('réponse 403')]);
      expect((await connect('pigeon', {})).status).toBe(404);
      expect((await connect('ntfy', { NTFY_URL: 3 })).status).toBe(400);
      expect(await db.all('SELECT * FROM setting')).toEqual([]);
    });

    it('fait passer ses réglages avant ceux de l’hébergeur, et y revient une fois retirés', async () => {
      reply.mockImplementation(async () => new Response('ok'));
      app = build({ env: { ...env, NTFY_URL: 'https://ntfy.example/serveur' } });
      const topic = async () => {
        await call('POST', '/api/notifications/test');
        return (JSON.parse(reply.mock.calls.at(-1)![1].body as string) as { topic: string }).topic;
      };
      expect(await setOf('ntfy')).toBe('server');
      expect(await topic()).toBe('serveur');
      await connect('ntfy', { NTFY_URL: 'https://ntfy.example/ici' });
      expect(await topic()).toBe('ici');
      expect((await call('DELETE', '/api/notifications/ntfy')).status).toBe(204);
      expect(await topic()).toBe('serveur');
    });

    it('le dit quand un réglage n’est plus lisible, au lieu de se taire', async () => {
      reply.mockImplementation(async () => new Response('ok'));
      await connect('ntfy', { NTFY_URL: 'https://ntfy.example/x' });
      app = build({ env: { SETTINGS_KEY: 'cd'.repeat(32) } });
      expect(await setOf('ntfy')).toBe('broken');
      expect(await (await call('POST', '/api/notifications/test')).json()).toEqual([
        { channel: 'ntfy', error: expect.stringContaining('illisible') as string },
      ]);
      app = build({ env: {} });
      expect(await seen()).toMatchObject({ canSave: false });
      expect((await connect('ntfy', { NTFY_URL: 'https://ntfy.example/x' })).status).toBe(422);
    });

    it('envoie le signal de vie sans le compter comme un canal', async () => {
      reply.mockImplementation(async () => new Response('ok'));
      await connect('heartbeat', { HEARTBEAT_URL: 'https://hc.example/abc' });
      reply.mockClear();
      await center().beat();
      expect(reply.mock.calls.map(([url]) => url)).toEqual(['https://hc.example/abc']);
      expect((await seen()).channels).toEqual([]);
    });
  });

  it('contrôle les applis de l’extérieur et compte la disponibilité', async () => {
    await add();
    await add({ name: 'Sans adresse', healthUrl: null });
    const reply = vi.fn<() => Promise<Response>>();
    const pass = async (...codes: number[]) => {
      reply.mockReset();
      for (const c of codes) reply.mockResolvedValueOnce(new Response(null, { status: c }));
      await probeAll(store, reply, () => now);
      now += 5 * MIN;
    };
    await pass(200);
    await pass(500, 200); // raté isolé, rattrapé par la vérification
    expect((await view())[0]!.outages).toEqual([]);
    await pass(500, 302);
    await pass(500, 500);
    now -= 5 * MIN;
    expect((await view())[0]).toMatchObject({ status: 'down', uptime: 0.5, outages: [{ to: null }] });
    now += 5 * MIN;
    await pass(200);
    const [a] = await view();
    expect(a!.probe!.ok).toBe(true);
    expect(a!.outages).toEqual([{ from: new Date(NOW + 10 * MIN).toISOString(), to: new Date(NOW + 20 * MIN).toISOString() }]);
    expect(await journal()).toEqual(expect.arrayContaining(['Ne répond plus', 'Répond de nouveau']));
  });

  it('compte une adresse injoignable comme une panne', async () => {
    await add();
    await probeAll(
      store,
      () => Promise.reject(new Error('dns')),
      () => now,
    );
    expect((await view())[0]!.status).toBe('down');
  });

  describe('autres adresses', () => {
    const OPS = { name: 'Espace d’exploitation', url: 'https://ops.example/', watched: true, ops: true };
    const HELP = { name: 'Aide', url: 'https://aide.example/', watched: false, ops: false };
    /** Ce que répond chaque adresse ; 200 par défaut. */
    const pass = async (codes: Record<string, number> = {}) => {
      const asked: string[] = [];
      await probeAll(
        store,
        async (url) => {
          asked.push(url);
          return new Response(null, { status: codes[url] ?? 200 });
        },
        () => now,
      );
      now += 5 * MIN;
      return asked;
    };

    it('contrôle chacune à part, sans dire l’appli en panne', async () => {
      const { key } = await add({ places: [OPS, HELP] });
      await send(key);
      expect((await view())[0]!.places).toEqual([
        { ...OPS, id: 'espace-d-exploitation', probe: null },
        { ...HELP, id: 'aide', probe: null },
      ]);
      expect(await pass()).toEqual([INPUT.healthUrl, OPS.url]);
      await pass({ [OPS.url]: 500 });
      await send(key);
      const [a] = await view();
      expect(a).toMatchObject({ status: 'attention', uptime: 1, probe: { ok: true }, outages: [] });
      expect(a!.points.map((p) => [p.key, p.weight])).toEqual([['place:espace-d-exploitation', 2]]);
      await pass();
      expect((await view())[0]!.changes.map((c) => c.state)).toEqual(['ok', 'bad', 'ok']);
      expect((await journal()).filter((t) => t.startsWith('Espace'))).toEqual([
        'Espace d’exploitation : répond de nouveau',
        'Espace d’exploitation : ne répond plus',
      ]);
    });

    it('accepte une page de connexion, en disant que Vigie ne voit pas derrière', async () => {
      await add({ places: [OPS] });
      for (const status of [302, 401, 403]) {
        await pass({ [OPS.url]: status });
        expect((await view())[0]!.places[0]!.probe).toMatchObject({ ok: true, gated: true });
      }
      await pass({ [OPS.url]: 404 });
      expect((await view())[0]!.places[0]!.probe).toMatchObject({ ok: false, gated: false });
    });

    it('renommée, une adresse garde son contrôle ; changée, elle repart de zéro', async () => {
      const { id } = await add({ places: [OPS] });
      await pass();
      const put = (places?: AppInput['places']) => call('PUT', `/api/apps/${id}`, { ...INPUT, ...(places ? { places } : {}) });
      const place = async () => (await view())[0]!.places[0];
      await put([{ ...OPS, name: 'Admin' }]);
      expect(await place()).toMatchObject({ id: 'espace-d-exploitation', name: 'Admin', probe: { ok: true } });
      await put();
      expect(await place()).toMatchObject({ name: 'Admin' });
      await put([{ ...OPS, url: 'https://ailleurs.example/' }]);
      expect(await place()).toMatchObject({ probe: null });
      expect((await view())[0]!.changes).toEqual([]);
      await put([]);
      expect((await view())[0]!.places).toEqual([]);
    });

    it('oublie la réponse d’une adresse retirée pendant le contrôle', async () => {
      const { id } = await add({ healthUrl: null, places: [OPS] });
      const [target] = await store.targets();
      await call('PUT', `/api/apps/${id}`, { ...INPUT, places: [] });
      await store.placeProbed({ ...target!, place: target!.place! }, 'none', 1, now);
      expect(await db.all('SELECT * FROM item_state')).toEqual([]);
      expect(await journal()).not.toContain('Espace d’exploitation : ne répond plus');
    });

    it.each([
      [[OPS, { ...HELP, url: OPS.url }]],
      [[OPS, { ...HELP, ops: true }]],
      [[{ ...OPS, url: 'http://ops.example' }]],
      [[{ ...OPS, name: '' }]],
    ])('refuse des adresses mal remplies', async (places) => {
      expect((await call('POST', '/api/apps', { ...INPUT, places })).status).toBe(400);
    });
  });

  it('regarde une adresse, la surveille aussitôt, et lit son certificat', async () => {
    web.mockImplementation(async (url) =>
      url === 'https://phare.example/'
        ? new Response(null, { status: 301, headers: { Location: 'https://www.phare.example/accueil' } })
        : new Response('<title>Bienvenue - Phare</title>'),
    );
    const seen = await (await call('POST', '/api/look', { url: 'https://phare.example/' })).json<Look>();
    const url = 'https://www.phare.example/accueil';
    expect(seen).toEqual({ ok: true, url, name: 'Phare', ms: 0, certificateTo: new Date(NOW + 60 * DAY).toISOString() });
    expect((await call('POST', '/api/look', { url: 'http://phare.example/' })).status).toBe(400);

    const { id } = await add({ healthUrl: url });
    await add({ name: 'Zénith' });
    expect((await call('POST', `/api/apps/${id}/check`)).status).toBe(204);
    const certificate = { from: new Date(NOW - 30 * DAY).toISOString(), to: new Date(NOW + 60 * DAY).toISOString() };
    const [a, other] = await view();
    expect(a).toMatchObject({ status: 'ok', reportAt: null, uptime: 1, certificate });
    expect(other).toMatchObject({ status: 'waiting', probe: null, certificate: null });

    // Une lecture ratée garde la date connue, et se retente dans l'heure.
    const read = vi.fn(async () => null);
    now += 23 * 60 * MIN;
    await readCertificates(store, read, () => now, id);
    expect(read).not.toHaveBeenCalled();
    now += 60 * MIN;
    await readCertificates(store, read, () => now, id);
    expect((await view())[0]!.certificate).toEqual(certificate);
    now += 60 * MIN;
    await readCertificates(store, read, () => now, id);
    expect(read).toHaveBeenCalledTimes(2);

    await call('PUT', `/api/apps/${id}`, { ...INPUT, healthUrl: 'https://autre.example' });
    expect((await view())[0]).toMatchObject({ status: 'waiting', certificate: null });
  });

  it('garde la preuve de ce qui est fait, et la montre dans le bilan du bon mois', async () => {
    const { id, key } = await add({ places: [{ name: 'Exploitation', url: 'https://a.example/ops', watched: true, ops: true }] });
    const month = async (m: string) => (await call('GET', `/api/apps/${id}/month/${m}`)).json<MonthView>();
    const nothing = { probes: null, outages: [], backup: null, proofs: [], versions: [], activity: null };
    expect(await month('2026-12')).toEqual({ month: '2026-12', ...nothing });

    const reminders = `/api/apps/${id}/reminders`;
    await call('POST', reminders, { title: 'Tester une restauration', everyMonths: 3, dueOn: '2026-12-24' });
    const done = `${reminders}/${(await view())[0]!.reminders[0]!.id}/done`;
    expect((await call('POST', done, { note: 'Voir lea@exemple.fr' })).status).toBe(400);
    expect((await call('POST', done, { note: '4 minutes' })).status).toBe(204);
    now += MIN;
    expect((await call('POST', done)).status).toBe(204);
    const proofs = (await view())[0]!.proofs;
    expect(proofs.map((p) => p.note)).toEqual([null, '4 minutes']);
    expect((await call('DELETE', `/api/apps/${id}/proofs/${proofs[0]!.id}`)).status).toBe(204);
    expect((await call('DELETE', `/api/apps/${id}/proofs/${proofs[0]!.id}`)).status).toBe(404);

    const app1 = { id, name: 'L’Étoile' };
    const backup = (hours: number) => ({
      ...REPORT,
      backup: { lastAt: new Date(now - hours * 60 * MIN).toISOString(), maxAgeHours: 26, remoteOk: true },
    });
    await send(key, backup(1));
    // Une coupure à cheval sur deux mois compte dans les deux.
    now = Date.parse('2026-12-31T23:00:00Z');
    await store.probed({ ...app1, down: false }, false, 1, now);
    await send(key, backup(30));
    const [ops] = (await store.targets()).filter((t) => t.place);
    await store.placeProbed({ ...ops!, place: ops!.place! }, 'none', 1, now);
    now = Date.parse('2027-01-01T01:00:00Z');
    await store.probed({ ...app1, down: true }, true, 1, now);
    await send(key, backup(1));

    const from = '2026-12-31T23:00:00.000Z';
    const to = '2027-01-01T01:00:00.000Z';
    const outages = [
      { name: null, from, to },
      { name: 'Exploitation', from, to: null },
    ];
    expect(await month('2026-12')).toEqual({
      month: '2026-12',
      probes: { total: 1, good: 0, days: 1, since: '2026-12-31' },
      outages,
      backup: { since: new Date(NOW + MIN).toISOString(), troubles: [{ from, to: null }] },
      proofs: [{ id: proofs[1]!.id, title: 'Tester une restauration', at: new Date(NOW).toISOString(), note: '4 minutes' }],
      versions: [{ version: '1.0.0', since: new Date(NOW + MIN).toISOString() }],
      activity: { label: 'pages vues', count: 6 },
    });
    expect(await month('2027-01')).toMatchObject({
      probes: { total: 1, good: 1 },
      outages,
      backup: { since: null, troubles: [{ from, to }] },
      proofs: [],
    });
    expect((await call('GET', `/api/apps/${id}/month/2026-13`)).status).toBe(400);
    expect((await call('GET', '/api/apps/x/month/2026-12')).status).toBe(404);
  });

  it('rappelle une échéance, puis la reporte une fois faite', async () => {
    const { id, key } = await add();
    const path = `/api/apps/${id}/reminders`;
    const input = { title: 'Tester une restauration', everyMonths: 3, dueOn: '2026-12-24' };
    expect((await call('POST', path, input)).status).toBe(201);
    await send(key);
    const [a] = await view();
    expect(a).toMatchObject({ status: 'attention', reminders: [{ ...input, doneAt: null }] });
    expect(a!.points[0]).toMatchObject({ rubric: 'reminders', title: input.title, why: 'À faire aujourd’hui.' });
    const one = `${path}/${a!.reminders[0]!.id}`;
    const other = await add({ name: 'Zénith' });
    expect((await call('POST', one.replace(id, other.id) + '/done')).status).toBe(404);
    expect((await call('POST', `${one}/done`)).status).toBe(204);
    expect((await view())[0]).toMatchObject({
      status: 'ok',
      reminders: [{ dueOn: '2027-03-24', doneAt: new Date(now).toISOString() }],
    });
    expect((await call('PUT', one, { ...input, dueOn: '2027-01-02' })).status).toBe(204);
    expect((await view())[0]!.reminders[0]!.dueOn).toBe('2027-01-02');
    for (const bad of [{ title: 'Voir lea@exemple.fr' }, { everyMonths: 0 }, { dueOn: '2026-02-30' }])
      expect((await call('POST', path, { ...input, ...bad })).status).toBe(400);
    expect((await call('DELETE', one)).status).toBe(204);
    expect((await view())[0]!.reminders).toEqual([]);
    expect((await journal()).slice(0, 2)).toEqual(['Rappel retiré : Tester une restauration', 'Rappel modifié : Tester une restauration']);
  });

  it('retire une appli et toutes ses données, en gardant sa trace au journal', async () => {
    const { id, key } = await add();
    await send(key);
    expect((await call('DELETE', `/api/apps/${id}`)).status).toBe(204);
    expect(await view()).toEqual([]);
    expect((await send(key)).status).toBe(401);
    expect((await journal())[0]).toBe('Appli retirée');
    expect((await call('DELETE', `/api/apps/${id}`)).status).toBe(404);
  });

  it.each([{ name: ' ' }, { healthUrl: 'http://a.example' }, { healthUrl: 'javascript:alert(1)' }, { color: 'fluo' }, { role: 'admin' }])(
    'refuse une appli mal remplie (%o)',
    async (over) => {
      expect((await call('POST', '/api/apps', { ...INPUT, ...over })).status).toBe(400);
    },
  );

  it('fait le ménage sans toucher aux données récentes', async () => {
    const { key } = await add();
    await send(key);
    await probeAll(
      store,
      async () => new Response(null),
      () => now,
    );
    await store.tidy(now);
    expect((await view())[0]).toMatchObject({ uptime: 1, activity: { label: 'pages vues' } });
    now += 40 * 24 * 60 * MIN;
    await store.tidy(now);
    const [a] = await view();
    expect(a).toMatchObject({ uptime: null, status: 'silent' });
    expect(a!.activity!.hours.every((h) => h === 0)).toBe(true);
  });
});
