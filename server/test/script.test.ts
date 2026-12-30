import { serve } from '@hono/node-server';
import { execFile } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashKey, newKey } from '../src/domain/keys.ts';
import { parseScript } from '../src/domain/script.ts';
import { createApp } from '../src/http/app.ts';
import { sqlite } from '../src/node/sqlite.ts';
import { NotificationCenter } from '../src/notify/center.ts';
import { Store } from '../src/store/store.ts';
import { MIN, NOW } from './helpers.ts';

const VIGIE = join(import.meta.dirname, '../../clients/script/vigie');
const HOUR = 60 * MIN;

/** Le vrai script, contre le vrai serveur. */
describe('script vigie', () => {
  let now: number, store: Store, key: string, id: string, dir: string, url: string, server: ReturnType<typeof serve>;
  beforeEach(async () => {
    now = NOW;
    store = new Store(sqlite());
    key = newKey();
    id = await store.addApp({ name: 'Phare', color: 'ciel', icon: 'route', healthUrl: null }, await hashKey(key), now);
    const notifications = new NotificationCenter({ store, now: () => now, fetch });
    const app = createApp({ store, isOwner: async () => false, now: () => now, notifications, fetch, certificate: async () => null });
    server = await new Promise((done) => {
      const s = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, () => done(s));
    });
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    dir = mkdtempSync(join(tmpdir(), 'vigie-'));
    writeFileSync(join(dir, '.env'), `AUTRE=$(touch pirate)\nVIGIE_URL="${url}"\nVIGIE_KEY=${key}\r\n`);
  });
  afterEach(() => {
    server.close();
    rmSync(dir, { recursive: true });
  });

  /** Une commande du serveur, remplacée par une fausse. */
  const fake = (name: string, body: string) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  const vigie = (args: string[], env: Record<string, string> = {}) =>
    new Promise<{ code: number; out: string; err: string }>((done) =>
      execFile(
        'sh',
        [VIGIE, ...args],
        { cwd: dir, env: { PATH: `${dir}:${process.env['PATH']}`, VIGIE_ENV_FILE: join(dir, 'absent'), ...env } },
        (e, out, err) => done({ code: typeof e?.code === 'number' ? e.code : 0, out, err }),
      ),
    );
  const phare = async () => (await store.state(now)).apps[0]!;

  it('suit un passage réussi, sans rien changer à la commande', async () => {
    expect(await vigie(['run', 'Sauvegarde "base"', '24h', 'echo', 'a  b'])).toEqual({ code: 0, out: 'a  b\n', err: '' });
    expect((await phare()).scripts).toMatchObject([
      { id: 'script:sauvegarde-base', label: 'Sauvegarde "base"', state: 'ok', nextAt: new Date(NOW + 24 * HOUR).toISOString() },
    ]);
    // Le fichier .env est lu, jamais exécuté.
    expect(readdirSync(dir)).toEqual(['.env']);
  });

  it('signale un échec sans envoyer ce que la commande a affiché, et garde son code', async () => {
    const r = await vigie(['run', 'Sauvegarde', '24h', 'sh', '-c', 'echo secret; exit 3']);
    expect(r.code).toBe(3);
    const a = await phare();
    expect(a.points).toMatchObject([{ rubric: 'jobs', title: 'Sauvegarde', why: 'Arrêt avec le code 3.', weight: 2 }]);
    expect(JSON.stringify(a)).not.toContain('secret');
    now += HOUR;
    expect((await vigie(['run', 'Sauvegarde', '24h', 'commande-absente'])).code).toBe(127);
    now += HOUR;
    await vigie(['run', 'Sauvegarde', '24h', 'true']);
    const { points, scripts } = await phare();
    expect(points).toEqual([]);
    expect(scripts[0]!.runs!.map((x) => x.state)).toEqual(['ok', 'failed', 'failed']);
  });

  it('signale un script qui ne passe plus, sans se tromper au changement d’heure', async () => {
    await vigie(['run', 'Sauvegarde', '1d', 'true']);
    now = NOW + 25 * HOUR;
    expect((await phare()).points).toEqual([]);
    now = NOW + 26 * HOUR;
    expect((await phare()).points).toMatchObject([{ title: 'Sauvegarde', why: expect.stringContaining('ne passe plus') as string }]);
    expect((await vigie(['forget', 'Sauvegarde'])).code).toBe(0);
    expect(await phare()).toMatchObject({ scripts: [], points: [] });
  });

  it('ne touche pas au rapport de l’appli', async () => {
    const sender = (await store.sender(await hashKey(key)))!;
    await store.accept(sender, { v: 1, version: '1.0.0' }, now);
    await vigie(['run', 'Sauvegarde', '24h', 'true']);
    expect(await phare()).toMatchObject({ report: { version: '1.0.0' }, status: 'ok', scripts: [{ label: 'Sauvegarde' }] });
    await store.removeApp({ id, name: 'Phare' }, now);
    expect((await store.state(now)).apps).toEqual([]);
  });

  it('lance toujours la commande, même si Vigie est mal réglée ou refuse', async () => {
    for (const [env, message] of [
      [{ VIGIE_KEY: `vigie_${'0'.repeat(64)}` }, '(401)'],
      [{ VIGIE_KEY: 'x"\nurl = "http://ailleurs' }, 'la forme d'],
      [{ VIGIE_URL: 'http://vigie.example' }, 'https://'],
    ] as const) {
      const r = await vigie(['run', 'Sauvegarde', '24h', 'sh', '-c', 'echo fait; exit 4'], env);
      expect(r).toMatchObject({ code: 4, out: 'fait\n' });
      expect(r.err).toContain(message);
      expect(r.err).not.toContain('0000');
    }
    rmSync(join(dir, '.env'));
    expect(await vigie(['run', 'Sauvegarde', '24h', 'true'])).toMatchObject({ code: 0, err: expect.stringContaining('manque') as string });
    expect((await phare()).scripts).toEqual([]);
  });

  it('refuse une durée incomprise avant de lancer quoi que ce soit', async () => {
    for (const every of ['24', '0h', '-1h', '24x', '08h', '']) {
      const r = await vigie(['run', 'Sauvegarde', every, 'echo', 'lancée']);
      expect(r, every).toMatchObject({ code: 2, out: '' });
    }
  });

  it('envoie l’état du serveur avec sa propre clé', async () => {
    fake(
      'df',
      'printf "T b u a p m\\n/dev/sda1 10485760 4299162 1 41%% /\\n/dev/sdb1 104857600 90177536 1 86%% /data\\n/dev/loop1 1 1 1 100%% /snap\\ntmpfs 1 1 1 99%% /run\\n"',
    );
    fake('docker', 'printf "web|running|Up 2 days\\nbase|running|Up 2 days (unhealthy)\\nancien|exited|Exited (0) 3 days ago\\n"');
    // Dans le dossier d'une appli, sa clé ne doit pas servir au serveur.
    expect(await vigie(['server'])).toMatchObject({ code: 1, err: expect.stringContaining('manque') as string });
    expect(await vigie(['server'], { VIGIE_ENV_FILE: join(dir, '.env') })).toMatchObject({ code: 0, err: '' });
    const { report } = await phare();
    expect(report!.checks).toEqual(
      expect.arrayContaining([
        {
          id: 'disk',
          label: 'Disque',
          level: 'warn',
          value: '86 % utilisés sur /data',
          facts: [
            { label: '/data', value: '86 Go sur 100 Go, 86 %' },
            { label: '/', value: '4,1 Go sur 10 Go, 41 %' },
          ],
        },
        {
          id: 'containers',
          label: 'Conteneurs',
          level: 'bad',
          value: 'En panne : base',
          facts: [
            { label: 'base', value: 'En marche, mais ne répond pas bien' },
            { label: 'web', value: 'En marche' },
            { label: 'ancien', value: 'Arrêté' },
          ],
        },
      ]),
    );
    expect(report!.metrics!.map((m) => m.id)).toEqual(['disk', 'memory', 'load']);
  });

  it('dit ce qui occupe la mémoire, ce qui a été arrêté et ce que Docker a oublié', async () => {
    const [known, lost] = ['a'.repeat(64), 'b'.repeat(64)];
    fake('ps', 'printf "2097152 proxy\\n1048576 proxy\\n524288 java\\n"');
    fake('journalctl', 'echo "kernel: Out of memory: Killed process 2848 (proxy) total-vm:1kB"');
    fake('systemctl', `printf "docker-${known}.scope loaded active running x\\ndocker-${lost}.scope loaded active running x\\n"`);
    fake('docker', `case "$*" in *no-trunc*) echo ${known} ;; *) echo "web|running|Up 2 days" ;; esac`);
    expect(await vigie(['server'], { VIGIE_URL: url, VIGIE_KEY: key })).toMatchObject({ code: 0, err: '' });
    const checks = (await phare()).report!.checks!;
    const memory = checks.find((c) => c.id === 'memory')!;
    expect(memory.level).not.toBe('ok');
    expect(memory.value).toContain('débordé');
    expect(memory.facts).toEqual(
      expect.arrayContaining([
        { label: 'Occupée par proxy', value: '3,0 Go' },
        { label: 'Occupée par java', value: '512 Mo' },
        { label: 'Arrêté faute de mémoire depuis 24 h', value: 'proxy' },
      ]),
    );
    expect(checks).toContainEqual(expect.objectContaining({ id: 'forgotten', level: 'warn' }));

    now += MIN;
    fake('systemctl', `echo "docker-${known}.scope loaded active running x"`);
    fake('docker', `case "$*" in *no-trunc*) echo ${known} ;; *) seq 1 20 | sed "s/.*/c&|running|Up/" ;; esac`);
    await vigie(['server'], { VIGIE_URL: url, VIGIE_KEY: key });
    const after = (await phare()).report!.checks!;
    expect(after.find((c) => c.id === 'forgotten')).toBeUndefined();
    expect(after.find((c) => c.id === 'containers')!.facts!.at(-1)).toEqual({ label: 'Autres conteneurs', value: '9' });
  });

  it('dit que Docker est illisible plutôt que de se taire', async () => {
    fake('docker', 'exit 1');
    await vigie(['server'], { VIGIE_URL: url, VIGIE_KEY: key });
    expect((await phare()).report!.checks).toContainEqual(expect.objectContaining({ id: 'containers', level: 'warn' }));
  });

  it('freine les envois, limite leur nombre et refuse une donnée personnelle', async () => {
    const post = (body: unknown) => {
      const raw = JSON.stringify(body);
      return fetch(`${url}/ingest/report?type=script`, { method: 'POST', body: raw, headers: { Authorization: `Bearer ${key}` } });
    };
    const run = { v: 1, label: 'Purge', everyMinutes: 60, ok: true, durationMs: 0 };
    expect((await post(run)).status).toBe(204);
    const slowed = await post(run);
    expect([slowed.status, slowed.headers.get('Retry-After')]).toEqual([429, '30']);
    for (let i = 1; i <= 20; i++) {
      now += MIN;
      expect((await post({ ...run, label: `Purge ${i}` })).status).toBe(i < 20 ? 204 : 422);
    }
    expect((await post(run)).status).toBe(204);
    expect(parseScript(JSON.stringify({ ...run, label: 'lea@exemple.fr' }))).toEqual({
      ok: false,
      why: 'label : ressemble à une adresse e-mail',
    });
    expect(parseScript('{')).toMatchObject({ ok: false });
    expect(parseScript(JSON.stringify({ ...run, everyMinutes: 1 }))).toMatchObject({ ok: false });
  });
});
