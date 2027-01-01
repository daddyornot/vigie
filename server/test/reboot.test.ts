import { describe, expect, it } from 'vitest';
import type { AppView, Check, RebootPlan, RebootView, Report, ServerReport } from '../../shared/contract.ts';
import { noPlan, planFrom, rebootOf } from '../src/domain/reboot.ts';
import { looksSecret } from '../src/domain/secret.ts';
import { seed } from '../src/demo/data.ts';
import { sqlite } from '../src/node/sqlite.ts';
import { Store } from '../src/store/store.ts';
import { MIN, NOW } from './helpers.ts';

const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const demo = new Store(sqlite());
await seed(demo, NOW);
const { apps: seeded } = await demo.state(NOW);
const base = seeded.find((a) => a.server)!;

const needed: Check = { id: 'reboot', label: 'Redémarrage', level: 'warn', value: 'Attendu' };
const disk: Check = { id: 'disk', label: 'Disque', level: 'ok', value: '41 % utilisés sur /' };
const GOOD: ServerReport = {
  script: '1.1.0',
  expected: 1,
  kernel: { running: '6.1', next: '6.2', spare: '6.1' },
  bootDisk: 38,
  deploy: { active: false },
  installing: false,
  needs: { since: ago(3 * DAY), packages: ['linux-image-amd64'] },
};
const app = (over: Partial<AppView> = {}): AppView => ({
  ...base,
  id: 'club',
  name: 'Club',
  server: null,
  reboot: null,
  rebootPlan: noPlan(),
  status: 'ok',
  points: [],
  proofs: [],
  probe: { at: ago(MIN), ok: true, ms: 1 },
  reportAt: ago(MIN),
  report: {
    v: 1,
    version: '1',
    backup: { lastAt: ago(6 * HOUR), maxAgeHours: 24, remoteOk: true, restoreOk: true, restoreTestedAt: ago(12 * DAY) },
  },
  ...over,
});
const read = (
  server: ServerReport = GOOD,
  host: AppView = app(),
  plan: Partial<RebootPlan> = {},
  over: Partial<AppView> = {},
  checks: Check[] = [needed, disk],
): RebootView => {
  const report: Report = { v: 1, version: '6.1', checks, server };
  const me: AppView = {
    ...base,
    reportAt: ago(2 * MIN),
    report,
    rebootPlan: { ...noPlan(), hosts: ['club'], backups: ['club'], ...plan },
    ...over,
  };
  return rebootOf(me, [me, host], null, null, NOW)!;
};
const state = (r: RebootView, id: string) => r.checks.find((c) => c.id === id)!.state;
const broken = app({ points: [{ appId: 'club', rubric: 'health', key: 'probe', weight: 3, title: 'T', why: 'W' }] });
const without = (...keys: (keyof ServerReport)[]) =>
  Object.fromEntries(Object.entries(GOOD).filter(([k]) => !keys.includes(k as keyof ServerReport))) as ServerReport;

describe('redémarrer un serveur', () => {
  it('nouveau noyau : feu vert quand tout est vérifié', () => {
    const r = read();
    expect(r.checks.map((c) => c.state)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    expect(r).toMatchObject({
      cases: ['kernel'],
      verdict: { state: 'ok', title: 'Tu peux redémarrer' },
      need: { priority: { level: 'week' }, security: false },
    });
    expect(JSON.stringify(r)).not.toMatch(/sécurité|faille/);
  });

  it('bibliothèque seulement : moins pressé, et pas de retour arrière du noyau', () => {
    const r = read({ ...GOOD, kernel: { running: '6.1', next: null, spare: null }, needs: { since: ago(DAY), packages: ['libc6'] } });
    expect(r).toMatchObject({ cases: ['library'], need: { priority: { level: 'calm' } }, verdict: { state: 'ok' } });
    expect(r.tip).toContain('ne change pas');
  });

  it('sauvegarde trop ancienne, absente ou ratée : sauvegarder d’abord', () => {
    const old = app({ report: { v: 1, version: '1', backup: { lastAt: ago(3 * DAY), maxAgeHours: 24, remoteOk: true } } });
    const r = read(GOOD, old);
    expect(r).toMatchObject({ cases: ['backup', 'kernel'], verdict: { state: 'no', title: 'Pas maintenant : sauvegarde d’abord' } });
    expect(r.verdict.why).toContain('3 jours');
    const job = (over: object) =>
      app({ scripts: [{ id: 's', label: 'Sauvegarde', state: 'ok', lastAt: ago(HOUR), nextAt: ago(-23 * HOUR), ...over }], report: null });
    const by = (a: AppView) => state(read(GOOD, a, { backups: ['club/s'] }), 'backup');
    expect(by(job({ state: 'failed' }))).toBe('no');
    expect(by(job({ lastAt: ago(2 * DAY), nextAt: ago(DAY) }))).toBe('no');
    // Récente, mais rien ne prouve qu'elle se restaure.
    expect(by(job({}))).toBe('hand');
    expect(by({ ...job({}), proofs: [{ id: 1, title: 'Tester une restauration', at: ago(9 * DAY), note: null }] })).toBe('ok');
  });

  it('une seule sauvegarde en retard parmi plusieurs suffit à bloquer', () => {
    const late = app({ scripts: [{ id: 's', label: 'Dump', state: 'failed', lastAt: ago(HOUR) }] });
    expect(state(read(GOOD, late, { backups: ['club', 'club/s'] }), 'backup')).toBe('no');
  });

  it('service déjà en panne : le régler d’abord, et le nommer', () => {
    expect(read(GOOD, broken)).toMatchObject({
      cases: ['broken', 'kernel'],
      verdict: { state: 'no', why: expect.stringContaining('Club') as string },
    });
  });

  it('déploiement ou installation de paquets en cours : attendre, avant toute autre raison', () => {
    const r = read({ ...GOOD, deploy: { active: true, since: ago(4 * MIN) } }, broken);
    expect(r.cases).toEqual(['deploy', 'broken', 'kernel']);
    expect(r.verdict.why).toBe('En cours depuis 4 min.');
    expect(read({ ...GOOD, deploy: { active: true, since: ago(2 * HOUR) } }).verdict.why).toContain('peut-être bloqué');
    expect(state(read({ ...GOOD, installing: true }), 'deploy')).toBe('no');
  });

  it('en attente depuis longtemps : priorité haute, plus tôt pour un correctif vérifié', () => {
    const at = (days: number, security?: boolean) =>
      read({ ...GOOD, needs: { since: ago(days * DAY), packages: ['linux-image-amd64'], ...(security ? { security } : {}) } });
    expect(at(31)).toMatchObject({
      cases: ['long', 'kernel'],
      need: { priority: { label: 'Vite', why: expect.stringContaining('31 jours') as string } },
    });
    expect(at(13).need!.priority.level).toBe('week');
    expect(at(8, true).need!.priority).toMatchObject({ level: 'soon', why: expect.stringContaining('correctif de sécurité') as string });
    expect(at(1, true).need!.priority.level).toBe('week');
  });

  it('un contrôle inconnu est « à vérifier à la main », jamais OK', () => {
    const r = read({ script: '1.0.0', expected: 0 }, app({ status: 'waiting', probe: null, reportAt: null, report: null }), {}, {}, [
      needed,
    ]);
    expect(r.checks.map((c) => c.state)).toEqual(['hand', 'hand', 'hand', 'hand', 'hand']);
    expect(r).toMatchObject({ cases: ['unknown'], verdict: { state: 'hand', title: 'Rien ne s’y oppose, 5 points à vérifier à la main' } });
    expect(state(read(without('deploy')), 'deploy')).toBe('hand');
    expect(state(read(without('installing')), 'deploy')).toBe('hand');
    expect(state(read(without('bootDisk')), 'disk')).toBe('hand');
    expect(state(read(without('kernel')), 'spare')).toBe('hand');
    expect(state(read(GOOD, app(), { backups: [] }), 'backup')).toBe('hand');
    expect(state(read(GOOD, app(), { hosts: [] }), 'services')).toBe('hand');
  });

  it('un rapport trop ancien ne donne aucun feu vert', () => {
    const r = read(GOOD, app(), {}, { reportAt: ago(20 * MIN) });
    expect(new Set(r.checks.map((c) => c.state))).toEqual(new Set(['hand']));
    expect(r.verdict.title).toContain('ne sait pas');
  });

  it('pas de place ou pas de noyau de secours : pas maintenant', () => {
    expect(read({ ...GOOD, bootDisk: 95 }).verdict).toMatchObject({ state: 'no', title: expect.stringContaining('place') as string });
    expect(read({ ...GOOD, kernel: { running: '6.1', next: '6.2', spare: null } }).verdict.title).toContain('noyau de secours');
  });

  it('sait lire un ancien script, et un serveur qui n’attend rien', () => {
    const facts = [
      { label: 'Attendu depuis le', value: '04/12/2026' },
      { label: 'Paquets', value: 'libc6, linux-image-amd64' },
    ];
    const r = read({ script: '1.0.0', expected: 0 }, app(), {}, {}, [{ ...needed, facts }]);
    expect(r).toMatchObject({ cases: ['long', 'kernel'], need: { packages: ['libc6', 'linux-image-amd64'] } });
    expect(read(without('needs'), app(), {}, {}, [disk])).toMatchObject({
      need: null,
      cases: [],
      verdict: { title: 'Aucun redémarrage attendu' },
    });
  });

  it('une commande non réglée reste vide, même lue d’une autre version', () => {
    expect(planFrom('{"hosts":["club"],"commands":{"reboot":"sudo reboot"}}')).toEqual({
      ...noPlan(),
      hosts: ['club'],
      commands: { ...noPlan().commands, reboot: 'sudo reboot' },
    });
  });
});

describe('secrets', () => {
  it.each([
    'PGPASSWORD=azerty pg_dump base',
    'sauver.sh --password azerty',
    'sauver.sh --token=azerty',
    'mysqldump -u root -pazerty base',
    'sshpass -p azerty ssh serveur',
    'curl -u moi:azerty https://a.example',
    'curl -H "Authorization: Bearer abcdefgh12345"',
    'https://moi:azerty@a.example/',
    'https://a.example/?api_key=azerty',
    'Mot de passe : azerty',
    `vigie_${'a1'.repeat(32)}`,
    'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
  ])('refuse « %s »', (text) => expect(looksSecret(text)).toBe(true));

  it.each([
    '/opt/monappli/scripts/backup-db.sh',
    'sudo touch /srv/maintenance',
    'docker ps -a --format "{{.Names}}: {{.Status}}"',
    'docker compose -p appli exec -u 1000:1000 web true',
    'PGPASSWORD=$DB_PASSWORD pg_dump base',
    'restic --password-file /root/restic backup /srv',
    'Le mot de passe est dans le coffre.',
    'https://console.example/projets/12/serveurs/34',
  ])('accepte « %s »', (text) => expect(looksSecret(text)).toBe(false));
});
