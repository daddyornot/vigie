import type { MonthView } from '@contract';
import { appView } from '../../testing';
import { billOf, billText, shiftMonth, usualMonth } from './month';

describe('bilan du mois', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const month = (over: Partial<MonthView> = {}): MonthView => ({
    month: '2026-12',
    probes: { total: 1000, good: 998, days: 24, since: '2026-12-01' },
    outages: [],
    backup: null,
    proofs: [],
    versions: [],
    activity: null,
    ...over,
  });
  const part = (over: Partial<MonthView>, title: string) => billOf(appView(), month(over), now).parts.find((p) => p.title === title);

  it('ne dit jamais plus que ce qui a été relevé', () => {
    expect(billOf(appView(), month(), now).lead).toBe('Le site a répondu à 99,8\u00a0% des contrôles.');
    expect(part({}, 'Coupures')?.text).toBe('Leur détail n’a pas été gardé.');
    expect(part({ probes: { total: 10, good: 10, days: 2, since: '2026-12-22' } }, 'Disponibilité')?.text).toContain(
      '2 jours, depuis le 22 déc.',
    );
    expect(part({}, 'Sauvegardes')).toBeUndefined();
    expect(part({ backup: { since: '2026-12-10T08:00:00.000Z', troubles: [] } }, 'Sauvegardes')?.text).toBe(
      'Aucun retard relevé depuis le 10 déc.',
    );
    expect(billOf(appView(), month({ probes: null }), now)).toMatchObject({ lead: 'Vigie n’a rien noté ce mois-ci.', parts: [] });
  });

  it('se copie en texte simple, coupures comprises', () => {
    const outages = [
      { name: null, from: '2026-12-15T10:00:00.000Z', to: '2026-12-15T10:10:00.000Z' },
      { name: 'Aide', from: '2026-12-24T10:00:00.000Z', to: null },
    ];
    const text = billText(billOf(appView(), month({ outages }), now));
    expect(text).toContain('Phare, bilan de décembre 2026\nMois en cours, arrêté au 24 déc.');
    expect(text).toMatch(/- 15 déc\., .* : Site : 10 min\n- Aujourd’hui, .* : Aide : toujours en cours/);
  });

  it('écrit le mois comme on le dit, et propose le mois fini en début de mois', () => {
    expect(billOf(appView(), month({ month: '2026-10' }), now).title).toBe('Phare, bilan d’octobre 2026');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(usualMonth(Date.parse('2027-01-03T08:00:00Z'))).toBe('2026-12');
    expect(usualMonth(now)).toBe('2026-12');
  });
});
