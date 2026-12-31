import type { Point } from '@contract';
import { appView } from '../../testing';
import { newsBetween } from './news';

const point = (title: string): Point => ({ appId: 'phare', rubric: 'health', key: title, title, why: '', weight: 1 });
const told = (...args: Parameters<typeof newsBetween>) => newsBetween(...args).map((n) => `${n.kind} ${n.point.title}`);

describe('nouveautés', () => {
  const before = [appView({ points: [point('E-mails'), point('Disque')] })];

  it('dit ce qui apparaît et ce qui n’est plus signalé', () => {
    expect(told(before, [appView({ points: [point('Disque'), point('Base')] })])).toEqual(['new Base', 'gone E-mails']);
    expect(told(before, before)).toEqual([]);
  });

  it('ne conclut rien d’une appli muette, retirée, ajoutée, ou contrôlée ailleurs', () => {
    expect(told(before, [appView({ status: 'silent' })])).toEqual([]);
    expect(told(before, [appView({ healthUrl: null })])).toEqual([]);
    expect(told(before, [])).toEqual([]);
    expect(told([], before)).toEqual([]);
  });
});
