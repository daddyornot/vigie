import type { AppView, Point } from '@contract';
import { appView, NOW } from '../../testing';
import { cluesOf } from './clues';
import { walk } from './guide';
import { playbookOf } from './playbooks';

const now = Date.parse(NOW);
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const point = (over: Partial<Point>): Point => ({
  appId: 'phare',
  rubric: 'health',
  key: 'probe',
  title: 'T',
  why: 'W',
  weight: 2,
  ...over,
});
const guide = (app: AppView, p: Point, answers: Record<string, boolean> = {}, apps = [app]) =>
  walk(playbookOf({ app, point: p, clues: cluesOf(app, p, apps, now), fix: null, now }), new Map(Object.entries(answers)));

describe('guide', () => {
  const versions = [
    { version: '2.0', since: ago(50) },
    { version: '1.9', since: ago(9000) },
  ];

  it('relie une coupure à la nouvelle version, et conseille de revenir à celle d’avant', () => {
    const app = appView({ probe: { at: ago(1), ok: false, ms: 0 }, outages: [{ from: ago(40), to: null }], reportAt: ago(45), versions });
    expect(cluesOf(app, point({}), [app], now)).toEqual([{ at: ago(50), text: 'Nouvelle version : 2.0', version: '2.0' }]);
    const start = guide(app, point({}));
    expect(start.passed.map((p) => p.answer)).toEqual([false]);
    expect(start.step?.question).toBe('L’appli tourne-t-elle encore ?');
    const end = guide(app, point({}), { 'L’appli tourne-t-elle encore ?': false });
    expect(end.advice?.advice).toContain('la version 1.9');
  });

  it('voit que deux applis sont tombées ensemble, et laisse corriger sa réponse', () => {
    const down = { probe: { at: ago(1), ok: false, ms: 0 }, outages: [{ from: ago(40), to: null }] };
    const app = appView(down);
    const other = appView({
      ...down,
      id: 'b',
      name: 'Balise',
      outages: [{ from: ago(38), to: null }],
      points: [point({ weight: 3, title: 'Balise ne répond plus' })],
    });
    expect(guide(app, point({}), {}, [app, other]).step?.question).toBe('Arrives-tu à te connecter au serveur ?');
    const fixed = guide(app, point({}), { 'D’autres applis sont-elles tombées en même temps ?': false }, [app, other]);
    expect(fixed.passed[0]).toMatchObject({ answer: false });
    expect(fixed.passed[0]?.because).toBeUndefined();
  });

  it('distingue un raté isolé d’une tâche qui échoue toujours', () => {
    const run = (min: number, state: 'ok' | 'failed') => ({ at: ago(min), state });
    const app = (...runs: ReturnType<typeof run>[]) =>
      appView({
        report: {
          v: 1,
          version: '1',
          jobs: [{ id: 'j', label: 'J', state: 'failed', detail: 'Arrêt : TimeoutException', lastAt: ago(5), runs }],
        },
      });
    const p = point({ rubric: 'jobs', key: 'j' });
    expect(guide(app(run(5, 'failed'), run(65, 'ok')), p).step?.question).toBe('Peut-on la relancer sans risque ?');
    expect(guide(app(run(5, 'failed'), run(65, 'failed')), p).advice?.advice).toContain('TimeoutException');
  });

  it('remonte des erreurs du site à la base en panne', () => {
    const checks = [
      {
        id: 'requests',
        label: 'Réponses du site',
        level: 'bad' as const,
        value: '9',
        facts: [{ label: '9 erreurs', value: 'GET /clubs/{id} : X' }],
      },
      { id: 'db', label: 'Base de données', level: 'bad' as const, value: 'Ne répond pas' },
    ];
    const p = point({ key: 'check:requests' });
    expect(guide(appView({ report: { v: 1, version: '1', checks } }), p).advice?.advice).toContain('« Base de données »');
    expect(guide(appView({ report: { v: 1, version: '1', checks: checks.slice(0, 1) } }), p).advice?.advice).toContain('GET /clubs/{id}');
  });

  it('donne la commande qui coupe la maintenance seulement si elle est réglée, et reconnaît un conteneur pas reparti', () => {
    const app = appView();
    const end = (a: AppView) => guide(a, point({ key: 'maintenance' }), { 'As-tu fini ce qui demandait la maintenance ?': true }).advice;
    expect(end(app)).not.toHaveProperty('commands');
    const { rebootPlan } = app;
    const set = { ...rebootPlan, commands: { ...rebootPlan.commands, maintenanceOff: 'sudo rm /srv/maintenance' } };
    expect(end(appView({ rebootPlan: set }))?.commands).toEqual(['sudo rm /srv/maintenance']);
    const c = guide(app, point({ key: 'check:containers', why: 'Pas repartis : base' }));
    expect(c.passed[0]).toMatchObject({ answer: true });
    expect(c.step?.question).toBe('Son arrêt ou sa disparition sont-ils voulus ?');
    expect(guide(app, point({ key: 'check:internal', why: 'API, refusé (403)' })).advice?.advice).toContain('Cloudflare');
  });

  it('a toujours une réponse, même pour un problème inconnu', () => {
    for (const p of [
      point({ key: 'check:autre' }),
      point({ rubric: 'jobs', key: 'parti' }),
      point({ rubric: 'link', key: 'report' }),
      point({ key: 'check:disk' }),
    ]) {
      const { step, advice } = guide(appView(), p);
      expect(step ?? advice).toBeTruthy();
    }
  });
});
