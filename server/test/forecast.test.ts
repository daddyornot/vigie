import { describe, expect, it } from 'vitest';
import { daysToFull } from '../src/domain/forecast.ts';

const TODAY = 100;
/** Les jours juste avant aujourd'hui, du plus ancien au plus récent. */
const until = (...values: number[]) => values.map((value, i) => ({ value, day: TODAY - values.length + i }));

describe('prévision de remplissage', () => {
  it('annonce le jour où ce sera plein, au rythme actuel', () => {
    expect(daysToFull(until(60, 64, 67, 72, 76, 80), TODAY)).toBe(4);
    expect(daysToFull(until(70, 71, 72, 73, 74), TODAY)).toBe(26);
  });

  it('se tait sans tendance nette', () => {
    expect(daysToFull([], TODAY)).toBeNull();
    expect(daysToFull(until(60, 70, 80, 90), TODAY)).toBeNull();
    expect(daysToFull(until(60, 60, 60, 60, 60), TODAY)).toBeNull();
    expect(daysToFull(until(70, 72, 69, 73, 70, 74), TODAY)).toBeNull();
    expect(daysToFull(until(80, 78, 76, 74, 72), TODAY)).toBeNull();
    expect(daysToFull(until(10, 15, 20, 25, 30), TODAY)).toBeNull();
  });

  it('repart de zéro après un nettoyage ou un redémarrage, même aujourd’hui', () => {
    expect(daysToFull(until(70, 75, 80, 85, 90, 60, 61), TODAY)).toBeNull();
    const rising = until(60, 65, 70, 75, 80);
    expect(daysToFull([...rising, { day: TODAY, value: 82 }], TODAY)).toBe(4);
    expect(daysToFull([...rising, { day: TODAY, value: 30 }], TODAY)).toBeNull();
  });

  it('ne prolonge pas des relevés qui se sont arrêtés', () => {
    expect(daysToFull(until(60, 65, 70, 75, 80), TODAY + 1)).toBeNull();
  });
});
