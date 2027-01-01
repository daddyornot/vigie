import type { RebootPlan, RebootView } from '@contract';
import { appView } from '../../testing';
import { copyOf, phaseOf, rescuesOf, stepsOf } from './reboot';

const NOW = Date.parse('2027-01-10T12:00:00Z');
const view = (over: Partial<RebootView> = {}): RebootView => ({
  need: null,
  kernel: { running: '6.1', next: '6.2', spare: '6.1' },
  cases: ['kernel'],
  verdict: { state: 'ok', title: 'Tu peux redémarrer', why: 'Tout est bon.' },
  checks: [{ id: 'deploy', state: 'hand', label: 'Déploiement', text: 'Inconnu.' }],
  tip: '',
  asked: null,
  after: null,
  ...over,
});
const server = (plan: Partial<RebootPlan> = {}, reboot: RebootView = view()) =>
  appView({ name: 'Phare', reboot, rebootPlan: { ...appView().rebootPlan, ...plan } });
const commands = { ...appView().rebootPlan.commands, backup: 'sauver.sh', restore: 'restaurer.sh' };

describe('page de redémarrage', () => {
  it('garde les cinq étapes, et n’invente aucune commande', () => {
    expect(stepsOf(server()).map((s) => s.command)).toEqual([null, null, null, null, null]);
    expect(stepsOf(server({ commands }))[0]).toMatchObject({ command: 'sauver.sh', after: expect.stringContaining('Attendu') as string });
    expect(
      rescuesOf(server())
        .filter((r) => r.missing)
        .map((r) => r.id),
    ).toEqual(['service', 'restore']);
    expect(rescuesOf(server()).some((r) => r.command)).toBe(false);
  });

  it('adapte le retour à l’ancien noyau', () => {
    const text = (r: RebootView) =>
      rescuesOf(server({}, r))
        .find((x) => x.id === 'kernel')
        ?.texts.join(' ');
    expect(text(view())).toContain('6.1');
    expect(text(view({ cases: ['library'] }))).toContain('Sans objet');
    expect(text(view({ kernel: { running: '6.1', next: '6.2', spare: null } }))).toContain('pas possible');
  });

  it('montre la bonne phase', () => {
    const after = { at: '', over: true, verdict: view().verdict, rows: [], maintenance: 'off' as const };
    const asked = { at: '', until: '', late: false, told: false };
    const need = { since: null, packages: [], priority: { level: 'calm' as const, label: '', why: '' }, security: false };
    expect(phaseOf(view())).toBe('before');
    expect(phaseOf(view({ after }))).toBe('after');
    expect(phaseOf(view({ after, need }))).toBe('before');
    expect(phaseOf(view({ after, asked }))).toBe('before');
    expect(phaseOf(view({ asked: { ...asked, late: true } }))).toBe('lost');
  });

  it('la copie contient tout, et dit ce qui manque', () => {
    const text = copyOf(server({ commands, console: 'https://console.example/' }), NOW);
    for (const part of [
      'REDÉMARRER PHARE',
      '[À vérifier à la main] Déploiement',
      '$ sauver.sh',
      '$ restaurer.sh',
      'commande non réglée',
      'https://console.example/',
    ])
      expect(text).toContain(part);
  });
});
