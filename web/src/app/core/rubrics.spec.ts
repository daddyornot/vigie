import type { Point } from '@contract';
import { appView, NOW } from '../testing';
import { headline, itemsOf, rubricsOf, statusLine } from './rubrics';

const now = Date.parse(NOW);
const point = (over: Partial<Point> = {}): Point => ({
  appId: 'phare',
  rubric: 'jobs',
  key: 'j',
  title: 'Tâche',
  why: 'Raison.',
  weight: 2,
  ...over,
});

describe('rubriques', () => {
  it('montre les scripts du serveur parmi les tâches, même sans rapport', () => {
    const app = appView({ report: null, scripts: [{ id: 'script:s', label: 'Sauvegarde', state: 'ok' }] });
    const at = Date.parse('2026-12-24T12:00:00Z');
    expect(rubricsOf(app, at).find((r) => r.id === 'jobs')).toMatchObject({ value: 'Tout est passé', note: '1 tâche suivie' });
    expect(itemsOf(app, 'jobs', at).map((i) => i.title)).toEqual(['Sauvegarde']);
  });

  it('ne montre que ce que l’appli envoie', () => {
    expect(rubricsOf(appView({ report: null, uptime: null }), now).map((r) => r.id)).toEqual(['health', 'link']);
    const full = appView({ report: { v: 1, version: '1', clients: { label: 'Clubs', items: [] }, jobs: [], features: [] } });
    expect(rubricsOf(full, now).map((r) => r.label)).toEqual(['Clubs', 'Tâches', 'Fonctions', 'Santé', 'Mesures', 'Versions', 'Rapports']);
  });

  it('signale un problème de santé même quand la disponibilité est parfaite', () => {
    const app = appView({ status: 'attention', points: [point({ rubric: 'health', key: 'check:mail' })] });
    expect(rubricsOf(app, now).find((r) => r.id === 'health')).toMatchObject({ bad: 1, alert: '1 point à régler' });
  });

  it('détaille une sauvegarde en retard avec sa raison', () => {
    const app = appView({
      report: { v: 1, version: '1', backup: { lastAt: '2026-12-22T03:15:00Z', maxAgeHours: 26, remoteOk: true } },
      points: [point({ rubric: 'health', key: 'backup', title: 'Sauvegarde en retard', why: 'La dernière date d’il y a 2 jours.' })],
    });
    expect(itemsOf(app, 'health', now).find((i) => i.key === 'backup')).toMatchObject({
      bad: true,
      message: 'Sauvegarde en retard. La dernière date d’il y a 2 jours.',
    });
  });

  it('donne à chaque ligne une clé unique, celle que visent les points à régler', () => {
    const app = appView({
      report: {
        v: 1,
        version: '1',
        checks: [{ id: 'probe', label: 'x', level: 'bad', value: 'y' }],
        backup: { lastAt: null, maxAgeHours: 1, remoteOk: false },
      },
    });
    expect(itemsOf(app, 'health', now).map((i) => i.key)).toEqual(['probe', 'backup', 'check:probe']);
  });

  it('détaille un batch en échec : étape, éléments traités et derniers passages', () => {
    const at = '2026-12-24T06:00:00Z';
    const app = appView({
      report: {
        v: 1,
        version: '1',
        jobs: [
          {
            id: 'j',
            label: 'Factures',
            state: 'failed',
            lastAt: at,
            durationMs: 14_000,
            counts: { read: 12, written: 10, skipped: 2 },
            failedStep: 'envoi',
            runs: [{ at, state: 'failed', durationMs: 14_000 }],
          },
        ],
      },
      points: [point({ why: 'Arrêt à l’étape « envoi ».' })],
    });
    const item = itemsOf(app, 'jobs', now)[0]!;
    expect(item).toMatchObject({ bad: true, message: 'Arrêt à l’étape « envoi ».' });
    expect(item.facts).toContainEqual({ label: 'Étape en échec', value: 'envoi' });
    expect(item.facts).toContainEqual({ label: 'Ignorés', value: '2' });
    expect(item.runs).toMatchObject([{ state: 'En échec', tone: 'bad' }]);
  });

  it('ne dit ni « tout est passé » ni « jamais » quand l’appli ne sait pas', () => {
    const app = appView({ report: { v: 1, version: '1', jobs: [{ id: 'j', label: 'Purge', state: 'unknown' }] } });
    expect(rubricsOf(app, now).find((r) => r.id === 'jobs')?.value).toBe('1 sans nouvelles');
    expect(itemsOf(app, 'jobs', now)[0]!.facts).toContainEqual({ label: 'Dernier passage', value: 'Inconnu' });
  });

  it('annonce le plus grave d’abord', () => {
    const ok = appView();
    const todo = appView({ status: 'attention', points: [point(), point()] });
    const silent = appView({ name: 'Quai', status: 'silent', points: [point()] });
    const down = appView({ name: 'Port', status: 'down', points: [point()] });
    expect(headline([])).toBe('Ajoute ta première appli');
    expect(headline([ok])).toBe('Tout va bien');
    expect(headline([ok, todo])).toBe('2 points à régler');
    expect(headline([ok, todo, silent])).toBe('Plus de nouvelles de Quai');
    expect(headline([ok, silent, down])).toBe('Port ne répond plus');
    expect(headline([down, down])).toBe('2 applis ne répondent plus');
    expect(headline([appView({ status: 'waiting' })])).toBe('En attente du premier rapport');
    expect(statusLine(todo)).toBe('2 points à régler');
  });
});
