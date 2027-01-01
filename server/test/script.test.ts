import { serve } from '@hono/node-server';
import { execFile } from 'node:child_process';
import {
  chmodSync,
  chownSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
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
  let now: number, store: Store, key: string, id: string, dir: string, tools: string, url: string, server: ReturnType<typeof serve>;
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
    // Jamais les vrais outils de la machine : lents, et différents d'un poste à l'autre.
    tools = mkdtempSync(join(tmpdir(), 'vigie-outils-'));
    for (const name of ['apt-get', 'apt-cache', 'ss', 'docker', 'systemctl', 'journalctl', 'sshd']) fake(name, 'exit 1', tools);
    fake('id', 'echo 0', tools);
    writeFileSync(join(dir, '.env'), `AUTRE=$(touch pirate)\nVIGIE_URL="${url}"\nVIGIE_KEY=${key}\r\n`);
  });
  afterEach(() => {
    server.close();
    rmSync(dir, { recursive: true });
    rmSync(tools, { recursive: true });
  });

  /** Une commande du serveur, remplacée par une fausse. */
  const fake = (name: string, body: string, where = dir) => {
    writeFileSync(join(where, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(where, name), 0o755);
  };
  const vigie = (args: string[], env: Record<string, string> = {}) =>
    new Promise<{ code: number; out: string; err: string }>((done) =>
      execFile(
        'sh',
        [VIGIE, ...args],
        {
          cwd: dir,
          env: {
            PATH: `${dir}:${tools}:${process.env['PATH']}`,
            VIGIE_ENV_FILE: join(dir, 'absent'),
            VIGIE_STATE_DIR: join(dir, 'etat'),
            VIGIE_APT_DIR: dir,
            VIGIE_ACCOUNTS_DIR: join(dir, 'comptes'),
            VIGIE_NET_DIR: join(dir, 'reseau'),
            VIGIE_REBOOT_FILE: join(dir, 'reboot-required'),
            VIGIE_BOOT_DIR: join(dir, 'boot'),
            ...env,
          },
        },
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
    expect(after.find((c) => c.id === 'containers')!.facts!.at(-1)).toEqual({ label: 'Autres conteneurs', value: '10' });
  });

  it('signale un nouveau port jusqu’à ce qu’il soit accepté', { timeout: 20_000 }, async () => {
    const env = { VIGIE_URL: url, VIGIE_KEY: key };
    const line = (at: string, name: string) => `LISTEN 0 1 ${at} 0.0.0.0:* users:((\\"${name}\\",pid=1,fd=3))`;
    const listen = (...lines: string[]) => fake('ss', lines.map((l) => `echo "${l}"`).join('\n'));
    const ports = async () => {
      now += MIN;
      expect(await vigie(['server'], env)).toMatchObject({ code: 0, err: '' });
      return (await phare()).report!.checks!.find((c) => c.id === 'ports')!;
    };
    const base = [line('0.0.0.0:22', 'sshd'), line('[::]:22', 'sshd'), line('0.0.0.0:41001', 'rpc'), line('127.0.0.1:5432', 'postgres')];
    listen(...base);
    expect(await ports()).toEqual({
      id: 'ports',
      label: 'Ports ouverts',
      level: 'ok',
      value: 'Rien de nouveau',
      facts: [
        { label: 'rpc', value: 'élevé' },
        { label: 'sshd', value: '22' },
      ],
    });
    // Un même port change parfois de nom, un port élevé change à chaque démarrage, et la base n'écoute encore que le serveur lui-même.
    listen(line('0.0.0.0:22', 'systemd'), line('0.0.0.0:52345', 'rpc'), line('[::1]:5432', 'postgres'));
    expect((await ports()).level).toBe('ok');
    listen(...base, line('*:5432', 'postgres'));
    expect(await ports()).toMatchObject({ level: 'bad', value: 'Nouveau : 5432 (postgres)' });
    expect((await ports()).level).toBe('bad');
    expect((await vigie(['ports'], env)).out).toContain('5432 (postgres)');
    expect((await ports()).level).toBe('ok');
  });

  it('compte les mises à jour de sécurité et depuis quand elles attendent', { timeout: 20_000 }, async () => {
    const env = { VIGIE_URL: url, VIGIE_KEY: key };
    const updates = async () => {
      now += MIN;
      await vigie(['server'], env);
      return (await phare()).report!.checks!.find((c) => c.id === 'updates')!;
    };
    const file = join(dir, 'etat', 'updates');
    const DAY = 86_400;
    const today = Math.floor(Date.now() / 1000);
    const stale = () => utimesSync(file, today - 2 * 3600, today - 2 * 3600);
    fake(
      'apt-get',
      'echo "Inst openssl [1] (2 Debian-Security:12/stable-security [amd64])"\necho "Inst vim [1] (2 Debian:12.9/stable [amd64])"\necho "Conf openssl (2 Debian-Security:12)"',
    );
    expect(await updates()).toMatchObject({
      level: 'ok',
      value: '1 de sécurité en attente',
      facts: [{ label: 'Paquets', value: 'openssl' }],
    });
    for (const [days, level] of [
      [1, 'ok'],
      [8, 'warn'],
      [15, 'bad'],
    ] as const) {
      writeFileSync(file, `${today - days * DAY - 60} openssl\n`);
      stale();
      expect(await updates()).toMatchObject({ level, value: `1 de sécurité en attente, depuis ${days} jour${days > 1 ? 's' : ''}` });
    }
    fake('apt-get', 'true');
    stale();
    expect((await updates()).value).toContain("n'en cherche plus");
    mkdirSync(join(dir, 'lists'));
    expect(await updates()).toMatchObject({ level: 'ok', value: 'Aucune de sécurité en attente' });
    fake('apt-get', 'exit 100');
    stale();
    expect(await updates()).toMatchObject({ level: 'warn', value: expect.stringContaining('ne répond pas') as string });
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

  describe('redémarrage', () => {
    const env = () => ({ VIGIE_URL: url, VIGIE_KEY: key, VIGIE_PROC_DIR: join(dir, 'proc') });
    const clock = (seconds: number, id: string) => {
      mkdirSync(join(dir, 'proc/sys/kernel/random'), { recursive: true });
      writeFileSync(join(dir, 'proc/uptime'), `${seconds}.12 9.9\n`);
      writeFileSync(join(dir, 'proc/sys/kernel/random/boot_id'), `${id}\n`);
    };
    const docker = (...lines: string[]) => fake('docker', `cat <<'FIN'\n${lines.join('\n')}\nFIN`);
    const pass = async (more: Record<string, string> = {}) => {
      now += 5 * MIN;
      expect(await vigie(['server'], { ...env(), ...more })).toMatchObject({ code: 0, err: '' });
      return (await phare()).report!;
    };
    const check = (r: Awaited<ReturnType<typeof pass>>, id: string) => r.checks!.find((c) => c.id === id);

    it('dit depuis quand un redémarrage est attendu, et pour quels paquets', async () => {
      clock(9000, 'a');
      const file = join(dir, 'reboot-required');
      expect(check(await pass(), 'reboot')).toBeUndefined();
      writeFileSync(file, '');
      writeFileSync(`${file}.pkgs`, 'linux-base\nlibc6\nlinux-base\n');
      const old = Date.now() / 1000 - 3 * 86_400 - 60;
      utimesSync(file, old, old);
      expect(check(await pass(), 'reboot')).toMatchObject({
        level: 'warn',
        value: 'Attendu depuis 3 jours, après une mise à jour du système',
        facts: [{ label: 'Attendu depuis le' }, { label: 'Paquets', value: 'libc6, linux-base' }],
      });
    });

    it(
      'garde la première date, même si le système réécrit son fichier, et l’oublie après un redémarrage',
      { timeout: 20_000 },
      async () => {
        clock(900_000, 'a');
        const file = join(dir, 'reboot-required');
        const touch = (days: number) => {
          writeFileSync(file, '');
          utimesSync(file, Date.now() / 1000 - days * 86_400 - 60, Date.now() / 1000 - days * 86_400 - 60);
        };
        const since = async () => Math.round((Date.now() - Date.parse((await pass()).server!.needs!.since!)) / 86_400_000);
        touch(9);
        expect(await since()).toBe(9);
        touch(1);
        expect(await since()).toBe(9);
        clock(600, 'b');
        expect(await since()).toBe(1);
      },
    );

    it(
      'voit le noyau en attente, celui de secours, et un correctif de sécurité seulement s’il est vérifié',
      { timeout: 30_000 },
      async () => {
        clock(900_000, 'a');
        fake('uname', 'echo 6.8.0-45-generic');
        const kernels = (...names: string[]) => {
          rmSync(join(dir, 'boot'), { recursive: true, force: true });
          mkdirSync(join(dir, 'boot'));
          for (const n of names) writeFileSync(join(dir, 'boot', `vmlinuz-${n}`), '');
        };
        expect((await pass()).server!.kernel).toEqual({ running: '6.8.0-45-generic' });
        kernels('6.8.0-45-generic', '6.8.0-100-generic', '6.9.0-1-lowlatency');
        writeFileSync(join(dir, 'reboot-required'), '');
        writeFileSync(join(dir, 'reboot-required.pkgs'), 'linux-image-6.8.0-100-generic\n$(touch pirate)\nlibc6\n');
        const policy = (from: string) =>
          fake(
            'apt-cache',
            `cat <<'FIN'\nlinux-image-6.8.0-100-generic:\n  Installed: 6.8.0-100\n  Version table:\n     6.8.0-101 500\n        500 http://a.example noble-security/main amd64 Packages\n *** 6.8.0-100 500\n        500 http://a.example ${from}/main amd64 Packages\n        100 /var/lib/dpkg/status\nFIN`,
          );
        policy('noble-updates');
        const first = (await pass()).server!;
        expect(first.kernel).toEqual({ running: '6.8.0-45-generic', next: '6.8.0-100-generic', spare: '6.8.0-45-generic' });
        expect(first.needs).toEqual({ since: expect.any(String) as string, packages: ['libc6', 'linux-image-6.8.0-100-generic'] });
        expect(first.bootDisk).toEqual(expect.any(Number));
        policy('noble-security');
        expect((await pass()).server!.needs!.security).toBe(true);
        // Un seul noyau : il ne reste rien si le démarrage échoue.
        kernels('6.8.0-45-generic');
        expect((await pass()).server!.kernel).toEqual({ running: '6.8.0-45-generic', next: null, spare: null });
        // L'ancien n'est plus là, mais un plus vieux reste.
        kernels('6.8.0-40-generic', '6.8.0-100-generic');
        expect((await pass()).server!.kernel).toMatchObject({ next: '6.8.0-100-generic', spare: '6.8.0-40-generic' });
        expect(readdirSync(dir)).not.toContain('pirate');
      },
    );

    it('dit si un déploiement ou une maintenance est en cours, et se tait s’il ne peut pas le savoir', { timeout: 20_000 }, async () => {
      clock(9000, 'a');
      fake('ps', 'echo sh');
      const files = { VIGIE_DEPLOY_FILE: join(dir, 'deploiement'), VIGIE_MAINTENANCE_FILE: join(dir, 'absent/maintenance') };
      expect((await pass()).server).not.toHaveProperty('deploy');
      const quiet = (await pass(files)).server!;
      expect(quiet).toMatchObject({ deploy: { active: false }, installing: false });
      expect(quiet).not.toHaveProperty('maintenance');
      writeFileSync(join(dir, 'deploiement'), '');
      fake('ps', 'printf "sh\\ndpkg\\n"');
      expect((await pass(files)).server).toMatchObject({ deploy: { active: true, since: expect.any(String) as string }, installing: true });
    });

    it('garde le même démarrage si l’horloge change, et en voit un nouveau sinon', { timeout: 20_000 }, async () => {
      clock(9000, 'a');
      const first = (await pass()).startedAt!;
      expect(Math.abs(Date.parse(first) - (Date.now() - 9_000_000))).toBeLessThan(5000);
      clock(500_000, 'a');
      expect((await pass()).startedAt).toBe(first);
      clock(120, 'b');
      expect((await pass()).startedAt).not.toBe(first);
      // Sans identifiant du noyau, une durée plus courte suffit.
      clock(60, 'b');
      const { startedAt, server: sent } = await pass();
      expect(Date.parse(startedAt!)).toBeGreaterThan(Date.now() - 65_000);
      expect(sent).toMatchObject({ script: '1.1.0', expected: 0 });
    });

    it('attend après le redémarrage les conteneurs qui tournaient avant', { timeout: 30_000 }, async () => {
      clock(900_000, 'a');
      const up = ['web|running|Up 2 days', 'base|running|Up About an hour (healthy)'];
      docker(...up, 'essai|running|Up 5 minutes', 'ancien|exited|Exited (0) 3 weeks ago', 'parti|running|Up 3 hours');
      const before = await pass();
      expect([check(before, 'containers')!.value, before.server!.expected]).toEqual(['4 en marche', 3]);

      clock(60, 'b');
      docker(
        'web|exited|Exited (143) 1 minute ago',
        'base|running|Up 5 seconds (health: starting)',
        'essai|exited|Exited (0) 1 minute ago',
      );
      const after = await pass();
      expect(after.server!.expected).toBe(3);
      expect(check(after, 'containers')).toMatchObject({
        level: 'bad',
        value: 'Pas repartis : web, base. Disparus depuis le redémarrage : parti',
      });
      expect(check(after, 'containers')!.facts).toContainEqual({ label: 'base', value: 'Démarre' });

      clock(360, 'b');
      docker('web|running|Up 4 minutes', 'base|running|Up 5 minutes (healthy)');
      // Supprimé exprès ou perdu : le script ne peut pas le savoir, et ne rassure pas.
      expect(check(await pass(), 'containers')).toMatchObject({ level: 'warn', value: 'Disparus depuis le redémarrage : parti' });
      docker('web|running|Up 4 minutes', 'base|running|Up 5 minutes (healthy)', 'parti|running|Up 1 minute');
      expect(check(await pass(), 'containers')).toMatchObject({ level: 'ok', value: '3 sur 3 en marche depuis le redémarrage' });
      // Reparti puis arrêté sans erreur, dans la première heure : toujours attendu.
      clock(660, 'b');
      docker('web|exited|Exited (0) 1 minute ago', 'base|running|Up 10 minutes (healthy)', 'parti|running|Up 6 minutes');
      expect(check(await pass(), 'containers')).toMatchObject({ level: 'bad', value: 'Pas repartis : web' });
      expect((await vigie(['containers'], env())).out).toContain('base');
      clock(960, 'b');
      expect(check(await pass(), 'containers')).toMatchObject({ level: 'ok', value: '2 en marche' });

      // Docker ne répond plus alors que des conteneurs tournaient.
      fake('docker', 'exit 1');
      expect(check(await pass(), 'containers')).toMatchObject({ level: 'bad', value: 'Docker ne répond plus. Attendus : 2' });
      expect(check(await pass({ VIGIE_DOCKER: 'Non' }), 'containers')).toBeUndefined();
    });

    it('ne rassure pas s’il ne savait pas quels conteneurs attendre', { timeout: 20_000 }, async () => {
      clock(900_000, 'a');
      docker('web|running|Up 5 minutes');
      await pass();
      clock(60, 'b');
      docker('web|exited|Exited (0) 1 minute ago');
      const r = await pass();
      expect(r.server!.expected).toBe(0);
      expect(check(r, 'containers')).toMatchObject({ level: 'warn', value: expect.stringContaining('pas encore connu') as string });
      clock(3700, 'b');
      expect(check(await pass(), 'containers')).toMatchObject({ level: 'ok', value: '0 en marche' });
    });

    it('attend ses conteneurs même si une coupure a vidé la date du démarrage', { timeout: 20_000 }, async () => {
      clock(900_000, 'a');
      docker('web|running|Up 2 days');
      await pass();
      writeFileSync(join(dir, 'etat/boot'), '');
      clock(60, 'b');
      docker('web|exited|Exited (0) 1 minute ago');
      expect(check(await pass(), 'containers')).toMatchObject({ level: 'bad', value: 'Pas repartis : web' });
    });

    // Donner un dossier à un autre compte demande d'être root.
    it.skipIf(process.getuid?.() !== 0)('avec sudo, reprend le compte du minuteur sans perdre la liste de Docker', async () => {
      clock(900_000, 'a');
      const state = join(dir, 'etat');
      mkdirSync(state);
      chownSync(state, 65534, 65534);
      chmodSync(dir, 0o755);
      chmodSync(tools, 0o755);
      // Lisible par root seulement, comme sans le groupe « docker ».
      fake('docker', '[ "$(/usr/bin/id -u)" = 0 ] || exit 1\necho "web|running|Up 2 days"');
      expect(await vigie(['containers'], env())).toMatchObject({ code: 0, out: expect.stringContaining('web') as string });
      expect(statSync(join(state, 'containers')).uid).toBe(65534);
      // Sans les groupes du service, un rapport dirait à tort que Docker ne répond plus.
      expect(await vigie(['server'], env())).toMatchObject({ code: 1, err: expect.stringContaining('systemctl start') as string });
      expect((await phare()).report).toBeNull();
    });

    it('n’oublie rien pendant que le serveur s’arrête', { timeout: 20_000 }, async () => {
      clock(900_000, 'a');
      docker('web|running|Up 2 days');
      await pass();
      fake('systemctl', 'echo stopping');
      docker('web|exited|Exited (143) 1 second ago');
      await pass();
      fake('systemctl', 'exit 1');
      clock(60, 'b');
      expect(check(await pass(), 'containers')).toMatchObject({ level: 'bad', value: 'Pas repartis : web' });
    });

    it(
      'contrôle les adresses internes sans jamais envoyer leur adresse, ni prendre un refus pour une réussite',
      { timeout: 30_000 },
      async () => {
        clock(9000, 'a');
        const site = createServer((req, res) => {
          res.writeHead(Number(req.url!.slice(1, 4)), { Location: '/200' }).end();
        });
        await new Promise<void>((done) => site.listen(0, '127.0.0.1', done));
        const at = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
        try {
          const asked = (...list: string[]) => pass({ VIGIE_INTERNAL: list.join('; ') });
          const good = await asked(`Site public 200 ${at}/200?jeton=secret`, `Accueil 302 ${at}/302`);
          expect(check(good, 'internal')).toEqual({
            id: 'internal',
            label: 'Adresses internes',
            level: 'ok',
            value: '2 sur 2 en marche',
            facts: [
              { label: 'Site public', value: 'Répond (200)' },
              { label: 'Accueil', value: 'Répond (302)' },
            ],
          });
          expect(good.server!.expected).toBe(2);
          expect(JSON.stringify(good)).not.toMatch(/127\.0\.0\.1|secret/);
          const refused = await asked(`API 200 ${at}/403`, `Site 200 ${at}/302`);
          expect(check(refused, 'internal')).toMatchObject({ level: 'bad', value: 'API, refusé (403). Et 1 de plus' });
          expect(check(refused, 'internal')!.facts![1]!.value).toBe('répond 302 au lieu de 200');
          expect(check(await asked('API 200 http://127.0.0.1:1/'), 'internal')).toMatchObject({ value: 'API, ne répond pas' });
          for (const bad of [`API 403 ${at}/403`, `200 ${at}/200`, `API 200 ftp://x`, `API 200 ${at}/"x`])
            expect(check(await asked(bad), 'internal'), bad).toMatchObject({
              level: 'bad',
              value: expect.stringContaining('incompris') as string,
            });
          // Dans le fichier, comme avec cron.
          writeFileSync(join(dir, 'serveur.env'), `VIGIE_INTERNAL="Site 200 ${at}/200"\n`);
          expect(check(await pass({ VIGIE_ENV_FILE: join(dir, 'serveur.env') }), 'internal')!.level).toBe('ok');
        } finally {
          site.close();
        }
      },
    );

    it('sans root, dit ce qu’il ne peut pas voir', async () => {
      clock(9000, 'a');
      fake('id', 'echo 1000');
      expect(check(await pass(), 'access')).toMatchObject({ level: 'ok', value: expect.stringContaining('Sans root') as string });
      writeFileSync(join(dir, 'fichier'), '');
      const lost = await pass({ VIGIE_STATE_DIR: join(dir, 'fichier') });
      expect(lost.startedAt).toBeUndefined();
      expect(check(lost, 'uptime')!.facts![0]!.value).toContain('Non suivis');
      expect(existsSync(join(dir, 'etat/boot'))).toBe(true);
    });
  });

  describe('attaques', () => {
    const env = () => ({ VIGIE_URL: url, VIGIE_KEY: key });
    const check = async (name: string) => {
      now += MIN;
      expect(await vigie(['server'], env())).toMatchObject({ code: 0, err: '' });
      return (await phare()).report!.checks!.find((c) => c.id === name);
    };
    const put = (path: string, body: string) => {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), body);
    };

    it('signale une connexion, une clé ou un administrateur jamais vus, sans dire qui', async () => {
      const login = (key: string, ip: string) => `Accepted publickey for lea from ${ip} port 5022 ssh2: ED25519 SHA256:${key}`;
      const journal = (...lines: string[]) => fake('journalctl', `cat <<'FIN'\n${lines.join('\n')}\nFIN`);
      put('comptes/passwd', `root:x:0:0::${dir}/root:/bin/sh\nlea:x:1000:1000::${dir}/lea:/bin/sh\n`);
      put('comptes/group', 'sudo:x:27:lea\n');
      put('lea/.ssh/authorized_keys', 'ssh-ed25519 AAAAancienne lea@portable\n');
      const robot = [1, 2, 3, 4, 5].map((n) => login('robot', `20.0.${n}.9`));
      journal(login('portable', '203.0.113.7'), ...robot, 'Invalid user admin from 198.51.100.9 port 22');
      expect(await check('access')).toEqual({
        id: 'access',
        label: 'Accès au serveur',
        level: 'ok',
        value: 'Rien de nouveau',
        facts: [{ label: 'Essais refusés depuis 1 h', value: '1' }],
      });
      // Même box, et robot de déploiement qui change sans cesse d'adresse.
      journal(login('portable', '203.0.113.90'), login('robot', '20.0.77.1'));
      expect((await check('access'))!.level).toBe('ok');

      journal(login('portable', '198.51.100.4'));
      put('lea/.ssh/authorized_keys', '# note\nssh-ed25519 AAAAancienne autre\nfrom="x y" ssh-ed25519 AAAAnouvelleClefPirate mallory\n');
      put('comptes/group', 'sudo:x:27:lea,mallory\n');
      const found = (await check('access'))!;
      expect(found).toMatchObject({
        level: 'bad',
        value: '1 connexion depuis un endroit jamais vu, 1 nouvelle clé SSH, 1 nouvel accès administrateur',
      });
      expect(JSON.stringify(await phare())).not.toMatch(/198\.51|mallory|lea/);
      journal();
      expect((await check('access'))!.level).toBe('bad');

      const { out } = await vigie(['access'], env());
      expect(out).toContain('Connexion de « lea » depuis 198.51.100.4');
      expect(out).toContain('Nouvelle clé SSH pour « lea », qui finit par ');
      expect(out).toContain('« mallory »');
      expect((await check('access'))!.level).toBe('bad');
      expect((await vigie(['access', 'ok'], env())).code).toBe(0);
      expect((await check('access'))!.level).toBe('ok');
      fake('sshd', 'echo "passwordauthentication yes"');
      expect(await check('ssh')).toMatchObject({ level: 'warn' });
    });

    it('remarque des données qui sortent bien plus que d’habitude, une fois les habitudes connues', async () => {
      const GO = 1073741824;
      const sent = (bytes: number) =>
        put('reseau/dev', `Inter-|\n face |bytes\n    lo: 1 0 0 0 0 0 0 0 9 0\n  eth0:5 0 0 0 0 0 0 0 ${bytes} 0 0\n`);
      put('reseau/route', 'Iface Destination Gateway\neth0 00000000 01\n');
      sent(5 * GO);
      expect(await check('outgoing')).toMatchObject({ level: 'ok', value: expect.stringContaining('apprend') as string });
      const second = Math.floor(Date.now() / 1000);
      const hour = Math.floor(second / 3600);
      const known = (last: number) => put('etat/outgoing', `${last} ${5 * GO}\n${hour - 200} ${2 * GO}\n${hour - 5} 1000\n`);
      known(second - 60);
      sent(9 * GO);
      expect(await check('outgoing')).toMatchObject({ level: 'ok', value: "Comme d'habitude" });
      known(second - 60);
      sent(12 * GO);
      expect(await check('outgoing')).toMatchObject({ level: 'bad', value: "7,0 Go en une heure, bien plus que d'habitude" });
      // Après un long trou, impossible de dire que tout est parti en une heure.
      known(second - 7200);
      expect((await check('outgoing'))!.level).toBe('ok');
    });
  });
});
