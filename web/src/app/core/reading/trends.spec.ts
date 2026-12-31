import type { DayView } from '@contract';
import { appView, NOW } from '../../testing';
import { linePath, trendsOf } from './trends';

const now = Date.parse(NOW);
const day = (date: string, over: Partial<DayView> = {}): DayView => ({ day: date, metrics: {}, activity: null, probes: null, ...over });
const disk = (value: number) => ({ disk: { label: 'Disque', value, unit: 'percent' as const } });

describe('mesures dans le temps', () => {
  it('place chaque jour à sa date et laisse les trous vides', () => {
    const [t] = trendsOf(appView(), [day('2026-12-22', { metrics: disk(40) }), day('2026-12-24', { metrics: disk(42) })], 30, now);
    expect(t).toMatchObject({ title: 'Disque', value: '42\u00a0%', note: '+2 points sur la période', top: '100\u00a0%' });
    expect(t!.points).toHaveLength(30);
    expect(t!.points.slice(-3).map((p) => p.height)).toEqual([0.4, null, 0.42]);
    expect(t!.points.at(-1)!.when).toBe('24 déc.');
    expect(linePath(t!.points).match(/M/g)).toHaveLength(2);
  });

  it('regroupe par semaine sur un an', () => {
    const days = [day('2026-12-18', { activity: 5 }), day('2026-12-24', { activity: 7 }), day('2026-12-17', { activity: 1 })];
    const [t] = trendsOf(appView(), days, 365, now);
    expect(t!.points.slice(-2).map((p) => p.text)).toEqual(['1 visites', '12 visites, en cours']);
    expect(t!.points.at(-1)!.when).toBe('Semaine du 18 déc.');
  });

  it('dit combien de jours ont eu une coupure, sans jamais arrondir à 100 %', () => {
    const [t] = trendsOf(appView(), [day('2026-12-23', { probes: { total: 100_000, good: 99_999 } })], 30, now);
    expect(t).toMatchObject({ title: 'Disponibilité', note: '1 jour avec une coupure' });
    expect(t!.value).toMatch(/^99,99/);
  });

  it('n’affiche que des semaines entières sur un an', () => {
    const start = now - 364 * 86_400_000;
    const days = Array.from({ length: 365 }, (_, i) => day(new Date(start + i * 86_400_000).toISOString().slice(0, 10), { activity: 10 }));
    const [t] = trendsOf(appView(), days, 365, now);
    expect(t!.points).toHaveLength(52);
    expect(t!.points[0]!.text).toBe('70 visites');
  });

  it('date une mesure que l’appli n’envoie plus', () => {
    const [t] = trendsOf(appView(), [day('2026-12-05', { metrics: disk(42) })], 30, now);
    expect(t!.note).toBe('dernier relevé : 5 déc.');
  });

  it('ne montre rien sans relevé', () => {
    expect(trendsOf(appView(), [], 30, now)).toEqual([]);
  });
});
