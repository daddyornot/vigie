import { describe, expect, it } from 'vitest';
import type { AppView, Report } from '../../shared/contract.ts';
import { pointsOf, statusOf, tooLong } from '../src/domain/status.ts';
import { endings } from '../src/domain/support.ts';
import { MIN, NOW } from './helpers.ts';

const ago = (min: number) => new Date(NOW - min * MIN).toISOString();
const HOUR = 60;

function look(over: Partial<AppView> = {}, report: Partial<Report> = {}) {
  const a = {
    id: 'a',
    name: 'Appli',
    healthUrl: 'https://a.example',
    reportAt: ago(1),
    refusal: null,
    ignored: [],
    scripts: [],
    places: [],
    reminders: [],
    certificate: null,
    restarts: 0,
    server: null,
    probe: { at: ago(1), ok: true, ms: 80 },
    report: { v: 1 as const, version: '1', ...report },
    ...over,
  };
  const points = pointsOf(a, NOW);
  return { status: statusOf(a, points, NOW), titles: points.map((p) => p.title) };
}

describe('état d’une appli', () => {
  it('va bien quand tout est frais et sans point', () => {
    expect(look()).toEqual({ status: 'ok', titles: [] });
  });

  it('ne dit jamais « tout va bien » sans rapport récent', () => {
    expect(look({ reportAt: ago(15) }).status).toBe('ok');
    expect(look({ reportAt: ago(16) })).toEqual({ status: 'silent', titles: ['Plus de nouvelles'] });
  });

  it('suit une appli sans rapport tant que son site répond', () => {
    const outside = { reportAt: null, report: null };
    expect(look(outside)).toEqual({ status: 'ok', titles: [] });
    expect(look({ ...outside, probe: { at: ago(21), ok: true, ms: 80 } })).toEqual({
      status: 'attention',
      titles: ['Le contrôle externe ne passe plus'],
    });
  });

  it('signale un certificat que rien ne renouvelle', () => {
    const DAY = 24 * HOUR;
    const lasting = (total: number, left: number) =>
      look({ certificate: { from: ago((total - left) * DAY), to: ago(-left * DAY) } }).titles;
    expect(lasting(90, 11)).toEqual([]);
    expect(lasting(90, 9)).toEqual(['Le certificat expire bientôt']);
    expect(lasting(6, 2)).toEqual([]);
    expect(lasting(6, 1)).toEqual(['Le certificat expire bientôt']);
    expect(lasting(90, -1)).toEqual(['Le certificat a expiré']);
  });

  it('attend le premier rapport', () => {
    expect(look({ reportAt: null, report: null, probe: null })).toEqual({ status: 'waiting', titles: [] });
  });

  it('place la panne avant tout le reste, même sans rapport', () => {
    const down = { at: ago(1), ok: false, ms: 0 };
    expect(look({ probe: down }, { jobs: [{ id: 'j', label: 'Tâche', state: 'failed' }] })).toEqual({
      status: 'down',
      titles: ['Appli ne répond plus', 'Tâche'],
    });
    expect(look({ probe: down, reportAt: null, report: null }).status).toBe('down');
    expect(look({ probe: down, reportAt: ago(60) }).status).toBe('down');
  });

  it('signale une adresse secondaire en panne sans dire l’appli en panne', () => {
    const place = (ok: boolean, min = 1) => ({
      id: 'admin',
      name: 'Admin',
      url: 'https://b.example',
      watched: true,
      ops: true,
      probe: { at: ago(min), ok, gated: false, ms: 1 },
    });
    expect(look({ places: [place(true)] }).status).toBe('ok');
    expect(look({ places: [place(false)] })).toEqual({ status: 'attention', titles: ['Admin ne répond plus'] });
    expect(look({ places: [{ ...place(false), watched: false }] }).titles).toEqual([]);
    // Un seul point quand le contrôle s'arrête pour toutes les adresses.
    expect(look({ probe: { at: ago(21), ok: true, ms: 1 }, places: [place(false, 21), place(true, 21)] }).titles).toEqual([
      'Le contrôle externe ne passe plus',
    ]);
  });

  it('signale un rappel le jour venu, pas avant', () => {
    const due = (dueOn: string) => look({ reminders: [{ id: 1, title: 'Tester une restauration', everyMonths: 3, dueOn, doneAt: null }] });
    expect(due('2026-12-25')).toEqual({ status: 'ok', titles: [] });
    expect(due('2026-12-24')).toEqual({ status: 'attention', titles: ['Tester une restauration'] });
  });

  it('signale un contrôle externe arrêté au lieu de croire son dernier résultat', () => {
    expect(look({ probe: { at: ago(21), ok: true, ms: 1 } })).toEqual({
      status: 'attention',
      titles: ['Le contrôle externe ne passe plus'],
    });
  });

  it('signale un rapport refusé, puis l’oublie dès le suivant accepté', () => {
    expect(look({ refusal: { at: ago(0), why: 'x' } })).toEqual({ status: 'attention', titles: ['Rapport refusé'] });
    expect(look({ refusal: { at: ago(5), why: 'x' } }).status).toBe('ok');
    expect(look({ refusal: { at: ago(5), why: 'x' }, reportAt: null, report: null }).status).toBe('attention');
  });

  it.each([
    ['en retard', { lastAt: ago(27 * HOUR), maxAgeHours: 26, remoteOk: true }, ['Sauvegarde en retard']],
    ['à l’heure', { lastAt: ago(25 * HOUR), maxAgeHours: 26, remoteOk: true }, []],
    ['absente', { lastAt: null, maxAgeHours: 26, remoteOk: false }, ['Aucune sauvegarde']],
    ['sans copie distante', { lastAt: ago(1), maxAgeHours: 26, remoteOk: false }, ['Pas de copie hors du serveur']],
    ['non restaurable', { lastAt: ago(1), maxAgeHours: 26, remoteOk: true, restoreOk: false }, ['Test de restauration raté']],
  ])('sauvegarde %s', (_, backup, titles) => {
    expect(look({}, { backup }).titles).toEqual(titles);
  });

  it.each([
    ['à l’heure', { state: 'ok', nextAt: ago(-60) }, []],
    ['tout juste passée', { state: 'ok', nextAt: ago(15) }, []],
    ['arrêtée', { state: 'ok', nextAt: ago(17) }, ['J']],
    ['jamais partie', { state: 'never', nextAt: ago(3 * HOUR) }, ['J']],
    ['inconnue et attendue', { state: 'unknown', nextAt: ago(3 * HOUR) }, ['J']],
    ['inconnue après un redémarrage', { state: 'unknown', nextAt: ago(-60) }, []],
    ['suspendue', { state: 'suspended', nextAt: ago(3 * HOUR) }, []],
    ['en cours', { state: 'running', nextAt: ago(3 * HOUR) }, []],
  ] as const)('tâche %s', (_, job, titles) => {
    expect(look({}, { jobs: [{ id: 'j', label: 'J', ...job }] }).titles).toEqual(titles);
  });

  it('n’accuse pas les tâches d’une appli muette', () => {
    expect(look({ reportAt: ago(60) }, { jobs: [{ id: 'j', label: 'J', state: 'ok', nextAt: ago(30) }] }).titles).toEqual([
      'Plus de nouvelles',
    ]);
  });

  it('signale les champs ignorés', () => {
    expect(look({ ignored: ['mood'] })).toEqual({ status: 'attention', titles: ['Champs ignorés'] });
  });

  it('ne compte pas une fonction coupée ni une tâche suspendue comme un problème', () => {
    expect(
      look({}, { features: [{ id: 'f', label: 'F', state: 'off' }], jobs: [{ id: 'j', label: 'J', state: 'suspended' }] }).status,
    ).toBe('ok');
  });

  it('remarque une tâche bien plus longue que d’habitude, en cours ou finie', () => {
    const run = (min: number, durationMin?: number) => ({
      at: ago(min),
      state: 'ok' as const,
      ...(durationMin === undefined ? {} : { durationMs: durationMin * MIN }),
    });
    const usual = [run(1500, 4), run(3000, 5), run(4500, 4)];
    const job = (state: 'ok' | 'running', last: number, took?: number, before = usual) =>
      tooLong({ id: 'j', label: 'J', state, runs: [{ ...run(last, took), state }, ...before] }, NOW);
    expect(job('running', 10)).toBeNull();
    expect(job('running', 60)).toBe('En cours depuis 1 h, contre 4 min d’habitude.');
    expect(job('ok', 60, 12)).toBeNull();
    expect(job('ok', 60, 40)).toBe('Le dernier passage a duré 40 min, contre 4 min d’habitude.');
    expect(job('ok', 60, 40, usual.slice(1))).toBeNull();
  });

  it('prévient avant la fin des mises à jour d’une version, et se tait sur une version inconnue', () => {
    const at = (day: string, runtime: Report['runtime']) => endings(runtime, Date.parse(day)).map((e) => [e.title, e.over]);
    expect(at('2027-04-01', { springBoot: '4.1.2', java: '25' })).toEqual([]);
    expect(at('2027-06-01', { springBoot: '4.1.2' })).toEqual([['Spring Boot 4.1 : bientôt plus de mises à jour', false]]);
    expect(at('2027-07-31', { springBoot: '4.1.2' })).toMatchObject([[expect.anything(), false]]);
    expect(at('2027-08-01', { springBoot: '4.1.2' })).toEqual([['Spring Boot 4.1 n’est plus mis à jour', true]]);
    expect(at('2050-01-01', { springBoot: '9.9.0', java: '99' })).toEqual([]);
    expect(at('2050-01-01', undefined)).toEqual([]);
  });
});
