import type { AppView, Point } from '@contract';

export interface News {
  kind: 'new' | 'gone';
  app: AppView;
  point: Point;
}

const id = (p: Point) => `${p.rubric} ${p.key} ${p.title}`;

/**
 * Ce qui a changé entre deux états. « gone » veut dire « n'est plus signalé », pas « réparé » : Vigie ne sait que ce qu'on
 * lui envoie. Une appli muette, retirée, ou dont l'adresse a changé ne dit donc rien.
 */
export function newsBetween(before: AppView[], after: AppView[]): News[] {
  return after.flatMap((app): News[] => {
    const old = before.find((a) => a.id === app.id);
    if (!old) return [];
    const had = new Set(old.points.map(id));
    const has = new Set(app.points.map(id));
    const sure = app.status !== 'silent' && app.healthUrl === old.healthUrl;
    return [
      ...app.points.filter((p) => !had.has(id(p))).map((point): News => ({ kind: 'new', app, point })),
      ...(sure ? old.points.filter((p) => !has.has(id(p))) : []).map((point): News => ({ kind: 'gone', app, point })),
    ];
  });
}
