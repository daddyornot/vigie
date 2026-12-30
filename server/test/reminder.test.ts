import { expect, it } from 'vitest';
import { dayOf, nextDue } from '../src/domain/reminder.ts';

it.each([
  ['2026-12-24', 3, '2027-03-24'],
  ['2026-08-31', 6, '2027-02-28'],
  ['2027-11-30', 3, '2028-02-29'],
  ['2026-01-31', 1, '2026-02-28'],
  ['2026-05-10', 12, '2027-05-10'],
])('le %s, dans %i mois : %s', (day, months, next) => {
  expect(dayOf(nextDue(Date.parse(`${day}T22:00:00Z`), months))).toBe(next);
});
