import { fold, formatAgo, formatDuration, formatSize, formatUptime, formatWhen, plural } from './format';

const now = Date.parse('2026-12-24T12:00:00Z');

describe('format', () => {
  it('nomme les jours à l’heure de l’appareil', () => {
    const at = (day: number, hour: number, minute: number) => new Date(2026, 11, day, hour, minute).toISOString();
    const noon = Date.parse(at(24, 12, 0));
    expect(formatWhen(at(24, 8, 5), noon)).toBe('Aujourd’hui, 08:05');
    expect(formatWhen(at(24, 0, 30), noon)).toBe('Aujourd’hui, 00:30');
    expect(formatWhen(at(23, 23, 30), noon)).toBe('Hier, 23:30');
    expect(formatWhen(at(25, 0, 10), noon)).toBe('Demain, 00:10');
    expect(formatWhen(at(20, 8, 0), noon)).toBe('20 déc., 08:00');
  });

  it('dit l’âge d’une nouvelle', () => {
    const ago = (min: number) => formatAgo(new Date(now - min * 60_000).toISOString(), now);
    expect([0, 3, 125].map(ago)).toEqual(['à l’instant', 'il y a 3 min', 'il y a 2 h']);
    expect(formatAgo(new Date(2026, 11, 23, 12, 0).toISOString(), new Date(2026, 11, 24, 13, 0).getTime())).toBe('hier, 12:00');
    expect(formatAgo(new Date(2026, 11, 20, 13, 0).toISOString(), new Date(2026, 11, 24, 13, 0).getTime())).toBe('le 20 déc., 13:00');
  });

  it('précise l’année quand la date est loin', () => {
    expect(formatWhen('2025-06-01T10:00:00Z', now)).toContain('2025');
  });

  it('n’arrondit jamais une panne à 100 %', () => {
    expect(formatUptime(1)).toMatch(/^100\s%$/);
    expect(formatUptime(0.99999)).toMatch(/^99,99\s%$/);
  });

  it('écrit les tailles et les pluriels en français', () => {
    expect(formatSize(432_013_312)).toBe('412\u00a0Mo');
    expect(formatSize(1536)).toBe('1,5\u00a0Ko');
    expect(plural(0, 'point', 'points')).toBe('0 point');
    expect(plural(2, 'point', 'points')).toBe('2 points');
  });

  it('écrit une durée dans l’unité qui parle', () => {
    expect([800, 14_200, 60_000, 73_000, 7_500_000].map(formatDuration)).toEqual([
      '0,8\u00a0s',
      '14\u00a0s',
      '1 min',
      '1 min 13 s',
      '2 h 05 min',
    ]);
  });

  it('cherche sans accents ni apostrophes', () => {
    expect(fold('L’Île des Âmes')).toBe('l ile des ames');
  });
});
