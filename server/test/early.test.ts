import { describe, expect, it } from 'vitest';
import type { Job } from '../../shared/contract.ts';
import { settleEarly } from '../src/domain/early.ts';

const at = (time: string) => `2026-12-24T${time}Z`;
const job = (lastAt: string, nextAt: string, before: string[]): Job => ({
  id: 'j',
  label: 'J',
  state: 'ok',
  lastAt: at(lastAt),
  nextAt: at(nextAt),
  runs: [lastAt, ...before].map((t) => ({ at: at(t), state: 'ok' })),
});
const next = (j: Job) => settleEarly(j).nextAt;

describe('passage parti un peu en avance', () => {
  it('compte pour celui de l’heure prévue', () => {
    expect(next(job('09:59:59.940', '10:00:00.000', ['09:30:00.010', '09:00:00.012']))).toBe(at('10:30:00.000'));
  });

  it('ne prend pas une pause habituelle pour un retard', () => {
    expect(next(job('09:59:59.940', '10:00:00.000', ['09:30:00.010', '05:30:00.012']))).toBe(at('14:00:00.000'));
  });

  it.each([
    ['à l’heure', job('10:00:00.010', '10:30:00.000', ['09:30:00.010'])],
    ['lancé à la main bien avant l’heure', job('09:55:00.000', '10:00:00.000', ['09:30:00.010'])],
    ['d’une tâche très fréquente', job('09:59:50.000', '10:00:00.000', ['09:59:40.000', '09:59:30.000'])],
    ['sans rythme connu', job('09:59:59.940', '10:00:00.000', [])],
  ])('laisse tel quel un passage %s', (_, j) => {
    expect(settleEarly(j)).toBe(j);
  });
});
