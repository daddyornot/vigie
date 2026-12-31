import { expect, it } from 'vitest';
import { usualOf } from '../src/domain/usual.ts';

it('dit l’activité d’un jour ordinaire, sans se laisser tromper par un pic ou une panne', () => {
  expect(usualOf([100, 110, 5000, 0, 105])).toBe(105);
  expect(usualOf([10, 20, 30, 40, 50, 60])).toBe(35);
  expect(usualOf([100, 100, 100, 100])).toBeNull();
});
