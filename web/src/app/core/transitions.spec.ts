import { moveOf } from './transitions';

const place = (path: string, rest: { app?: string; rubric?: string; item?: string } = {}) => ({
  path,
  app: undefined,
  rubric: undefined,
  item: undefined,
  ...rest,
});
const app = (rubric?: string, item?: string) =>
  place('applis/phare', { app: 'phare', ...(rubric ? { rubric } : {}), ...(item ? { item } : {}) });

describe('passages d’un écran à l’autre', () => {
  it('choisit le mouvement selon le trajet', () => {
    const home = place('');
    expect(moveOf(home, app('jobs', 'mail'))).toBe('in');
    expect(moveOf(app('jobs'), home)).toBe('out');
    expect(moveOf(app('jobs'), app('health'))).toBe('tab');
    expect(moveOf(app('jobs'), app('jobs', 'mail'))).toBe('open');
    expect(moveOf(app('jobs', 'mail'), app('jobs'))).toBe('close');
    expect(moveOf(app('jobs'), place('journal'))).toBe('page');
    expect(moveOf(place('journal'), place('journal', { item: 'phare' }))).toBe('tab');
    expect(moveOf(home, home)).toBeNull();
  });
});
