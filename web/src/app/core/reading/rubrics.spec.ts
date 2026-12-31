import type { AppView, Job, Point } from '@contract';
import { appView, NOW } from '../../testing';
import { labelOf, twinOf } from './env';
import { rhythmOf } from './rhythm';
import { headline, itemsOf, rubricsOf, sectionsOf, statusLine, summaryOf } from './rubrics';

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
    expect(rubricsOf(appView({ report: null, uptime: null }), now).map((r) => r.id)).toEqual(['health', 'reminders', 'link']);
    const full = appView({ report: { v: 1, version: '1', clients: { label: 'Clubs', items: [] }, jobs: [], features: [] } });
    expect(rubricsOf(full, now).map((r) => r.label)).toEqual([
      'Clubs',
      'Tâches',
      'Fonctions',
      'Santé',
      'Mesures',
      'Versions',
      'Rappels',
      'Rapports',
    ]);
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
    expect(item.history?.rows).toMatchObject([{ state: 'En échec', tone: 'bad' }]);
  });

  it('ne dit ni « tout est passé » ni « jamais » quand l’appli ne sait pas', () => {
    const app = appView({ report: { v: 1, version: '1', jobs: [{ id: 'j', label: 'Purge', state: 'unknown' }] } });
    expect(rubricsOf(app, now).find((r) => r.id === 'jobs')?.value).toBe('1 sans nouvelles');
    expect(itemsOf(app, 'jobs', now)[0]!.facts).toContainEqual({ label: 'Dernier passage', value: 'Inconnu' });
  });

  const job = (id: string, every: number, over: Partial<Job> = {}): Job => ({
    id,
    label: id,
    state: 'ok',
    lastAt: new Date(now - 60_000).toISOString(),
    nextAt: new Date(now - 60_000 + every).toISOString(),
    ...over,
  });
  const HOUR = 3_600_000;

  it('range une longue liste de tâches par rythme, les problèmes en tête', () => {
    const jobs = [
      job('mois', 30 * 24 * HOUR),
      job('nuit', 24 * HOUR),
      job('cinq', HOUR / 12),
      job('heure', HOUR),
      job('deux', HOUR / 30),
      job('ratée', 24 * HOUR, { state: 'failed' }),
      job('stop', 24 * HOUR, { state: 'suspended' }),
      job('muette', 0, { state: 'unknown', lastAt: undefined, nextAt: undefined }),
    ];
    const app = appView({ report: { v: 1, version: '1', jobs } });
    expect(sectionsOf(itemsOf(app, 'jobs', now)).map((s) => [s.title, ...s.items.map((i) => i.key)])).toEqual([
      ['À régler', 'ratée'],
      ['Plusieurs fois par heure', 'deux', 'cinq'],
      ['Plusieurs fois par jour', 'heure'],
      ['Chaque jour', 'nuit'],
      ['Moins souvent', 'mois'],
      ['Sans horaire connu', 'muette'],
      ['Suspendues', 'stop'],
    ]);
    expect(summaryOf(app, 'jobs', now)).toMatch(/^8 tâches\. Prochaine : deux, aujourd’hui, /);
    expect(sectionsOf(itemsOf(appView({ report: { v: 1, version: '1', jobs: jobs.slice(0, 3) } }), 'jobs', now))).toHaveLength(1);
  });

  it('ne laisse pas un passage relancé à la main changer le rythme', () => {
    const at = (h: number) => new Date(now - h * HOUR).toISOString();
    const runs = [0.1, 1, 25, 49].map((h) => ({ at: at(h), state: 'ok' as const }));
    expect(rhythmOf(job('j', 0, { lastAt: at(0.1), nextAt: at(-23), runs }))?.group).toBe('Chaque jour');
  });

  it('dit depuis quand une fonction est dans son état, et l’avoue quand il ne sait pas', () => {
    const features = [
      { id: 'a', label: 'Avis : envoi', state: 'on' as const },
      { id: 'b', label: 'Avis : affichage', state: 'off' as const },
    ];
    const at = '2026-12-20T08:00:00Z';
    const changes = [
      { item: 'feature:b', state: 'off' as const, at },
      { item: 'feature:a', state: 'on' as const, at },
      { item: 'feature:b', state: 'on' as const, at: '2026-12-01T08:00:00Z' },
    ];
    const app = appView({ report: { v: 1, version: '1', features }, changes });
    const [off, on] = itemsOf(app, 'features', now);
    expect(off).toMatchObject({ key: 'b', group: 'Coupées', history: { rows: [{ state: 'Coupée' }, { state: 'Active' }] } });
    expect(off!.facts[0]!.value).toMatch(/^Depuis le 20 déc/);
    expect(on).toMatchObject({ key: 'a', group: 'Avis', sub: '' });
    expect(on!.facts[0]!.value).toMatch(/^Au moins depuis le 20 déc/);
    expect(summaryOf(app, 'features', now)).toMatch(/^2 fonctions : 1 active, 1 coupée\. Dernier changement : Avis : affichage/);
  });

  it('détaille un contrôle : temps de réponse, jauge et incidents passés', () => {
    const checks = [
      { id: 'disk', label: 'Disque', level: 'ok' as const, value: '52 % utilisé' },
      { id: 'db', label: 'Base', level: 'ok' as const, value: 'Répond', ms: 12 },
    ];
    const changes = [
      { item: 'check:db', state: 'ok' as const, at: '2026-12-20T09:30:00Z' },
      { item: 'check:db', state: 'bad' as const, at: '2026-12-20T08:00:00Z' },
      { item: 'check:db', state: 'ok' as const, at: '2026-12-01T08:00:00Z' },
    ];
    const metrics = [{ id: 'disk', label: 'Disque', value: 52, unit: 'percent' as const }];
    const items = itemsOf(appView({ report: { v: 1, version: '1', checks, metrics }, changes }), 'health', now);
    expect(items.find((i) => i.key === 'check:disk')?.gauges).toMatchObject([{ used: 52, max: 100 }]);
    expect(items.find((i) => i.key === 'check:db')).toMatchObject({
      sub: 'Répond en 12 ms',
      history: { rows: [{ state: 'En panne', duration: '1 h 30' }] },
    });
  });

  it('nomme le staging hors de sa page, et retrouve la même appli en production', () => {
    const prod = appView({ id: 'p', name: 'Phare' });
    const staging = appView({ id: 's', name: 'STAGING Phare', env: 'staging' });
    expect(labelOf(staging)).toBe('STAGING Phare');
    expect(labelOf({ ...staging, name: 'Phare' })).toBe('Phare (staging)');
    expect(twinOf(staging, [appView({ name: 'Quai' }), prod, staging])?.id).toBe('p');
    expect(twinOf(prod, [prod])).toBeUndefined();
    expect(headline([prod, { ...staging, status: 'attention', points: [point()] }])).toBe('1 point à régler en staging');
  });

  it('dit ce que Vigie sait d’une autre adresse, sans conclure derrière une page de connexion', () => {
    const at = new Date(now).toISOString();
    const show = (probe: { ok: boolean; gated: boolean; at?: string } | null, points = [] as AppView['points']) => {
      const place = { id: 'ops', name: 'Exploitation', url: 'https://ops.example', watched: true, ops: true };
      const app = appView({ places: [{ ...place, probe: probe && { at, ms: 80, ...probe } }], points });
      return itemsOf(app, 'health', now).find((i) => i.key === 'place:ops');
    };
    expect(show(null)).toMatchObject({ sub: 'Premier contrôle dans les 5 minutes', bad: false });
    expect(show(null)?.state).toBeUndefined();
    expect(show({ ok: true, gated: false })?.state?.text).toBe('En ordre');
    expect(show({ ok: true, gated: true })?.state).toMatchObject({ text: 'Connexion demandée', tone: 'none' });
    expect(show({ ok: true, gated: false, at: new Date(now - 21 * 60_000).toISOString() })?.state?.text).toBe('À vérifier');
    expect(show({ ok: false, gated: false }, [point({ rubric: 'health', key: 'place:ops' })])).toMatchObject({
      bad: true,
      sub: 'Ne répond plus',
    });
  });

  it('montre la version du script d’un serveur, et attend après un redémarrage', () => {
    const at = new Date(now).toISOString();
    const server = { script: null, update: null, unsure: false, boot: { at, until: new Date(now + 600_000).toISOString(), over: false } };
    const checks = [
      { id: 'uptime', label: 'En marche', level: 'ok' as const, value: 'Depuis 2 min', facts: [{ label: 'Noyau', value: '6.12' }] },
      { id: 'containers', label: 'Conteneurs', level: 'bad' as const, value: 'Pas repartis : base' },
    ];
    const items = itemsOf(appView({ server, report: { v: 1, version: '6.12', startedAt: at, checks } }), 'health', now);
    const find = (key: string) => items.find((i) => i.key === key);
    expect(find('check:uptime')).toBeUndefined();
    expect(find('restarts')).toMatchObject({ sub: expect.stringContaining('Vigie attend jusqu’à') as string });
    expect(find('restarts')?.facts).toContainEqual({ label: 'Noyau', value: '6.12' });
    expect(find('check:containers')?.state?.text).toBe('Démarre peut-être encore');
    expect(find('script')).toMatchObject({ value: 'Sans numéro', bad: false });
    const over = appView({ server: { ...server, unsure: true, boot: null }, report: { v: 1, version: '6.12', checks } });
    expect(itemsOf(over, 'health', now).find((i) => i.key === 'check:containers')?.state?.text).toBe('En panne');
    expect(itemsOf(over, 'health', now).find((i) => i.key === 'script')?.sub).toContain('n’arrive plus');
    expect(itemsOf(appView(), 'health', now).some((i) => i.key === 'script')).toBe(false);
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
    // Un site qui répond ne dit rien de l'intérieur de l'appli.
    const outside = appView({ reportAt: null, report: null });
    expect(statusLine(outside)).toBe('Le site répond');
    expect(headline([outside])).toBe('Ton site répond');
    expect(headline([outside, ok])).toBe('Rien à régler');
  });
});
