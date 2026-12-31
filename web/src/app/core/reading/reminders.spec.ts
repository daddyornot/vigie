import { appView } from '../../testing';
import { upcomingOf } from './reminders';

it('annonce les rappels du mois, sauf ceux déjà à régler', () => {
  const reminder = (id: number, dueOn: string) => ({ id, title: `Rappel ${id}`, everyMonths: 12, dueOn, doneAt: null });
  const app = appView({
    reminders: [reminder(1, '2027-01-23'), reminder(2, '2026-12-25'), reminder(3, '2026-12-20'), reminder(4, '2027-01-24')],
    points: [{ appId: 'phare', rubric: 'reminders', key: 'reminder:3', title: 'Rappel 3', why: 'À faire', weight: 2 }],
  });
  const found = upcomingOf([app], Date.parse('2026-12-24T12:00:00Z'));
  expect(found.map((u) => [u.reminder.id, u.when])).toEqual([
    [2, 'Demain, 25 déc.'],
    [1, 'Dans 30 jours, le 23 janv.'],
  ]);
});
