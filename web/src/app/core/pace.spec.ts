import { activityLine, paceOf } from './pace';

describe('rythme', () => {
  it('compare à un jour ordinaire', () => {
    expect(paceOf(545, 500)).toBe('Activité habituelle');
    expect(paceOf(800, 500)).toBe('Plus d’activité que d’habitude (+60 %)');
    expect(paceOf(1500, 500)).toBe('3 fois plus d’activité que d’habitude');
    expect(paceOf(200, 500)).toBe('Moins d’activité que d’habitude (−60 %)');
    expect(paceOf(0, 500)).toBe('Aucune activité depuis 24 heures');
  });

  it('ne s’emballe pas pour un petit site, et se tait sans recul', () => {
    expect(paceOf(12, 4)).toBe('Activité habituelle');
    expect(paceOf(0, 0)).toBe('Activité habituelle');
    expect(paceOf(545, null)).toBeNull();
    expect(paceOf(545, undefined)).toBeNull();
  });

  it('ne montre pas un total de requêtes, qui n’est pas un nombre de visites', () => {
    expect(activityLine('requêtes', 545, 500, true)).toEqual({ title: 'Activité habituelle', detail: 'Par rapport aux 14 derniers jours' });
    expect(activityLine('requêtes', 545, null, true).title).toBe('Activité des dernières 24 heures');
    expect(activityLine('pages vues', 545, 500, true).detail).toBe('545 pages vues en 24 heures, 500 un jour ordinaire');
  });

  it('ne compare rien quand l’appli ne donne plus de nouvelles', () => {
    expect(activityLine('requêtes', 0, 500, false)).toEqual({ title: 'Activité des dernières 24 heures', detail: '' });
    expect(activityLine('pages vues', 3, 500, false)).toEqual({ title: '3 pages vues en 24 heures', detail: '' });
  });
});
