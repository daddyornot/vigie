import type { AppView, Point } from '@contract';
import { labelOf } from '../reading/env';

/** Ce qui a changé juste avant un problème, lu dans ce que Vigie sait déjà. Un indice, pas une preuve. */
export interface Clue {
  at: string;
  text: string;
  /** Une nouvelle version : la première chose à soupçonner. */
  version?: string;
}

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Le relevé d'un problème peut précéder de peu celui de sa cause. */
const AFTER = 10 * MIN;
/** Deux applis touchées en même temps. */
const TOGETHER = 30 * MIN;
const SHOWN = 6;

const SWITCHED: Record<string, string> = { on: 'activée', pilot: 'mise en pilote', off: 'coupée' };

/** Quand le problème a commencé, ou `null` si Vigie ne l'a pas vu commencer. */
export function begunAt(app: AppView, point: Pick<Point, 'rubric' | 'key'>): string | null {
  const { rubric, key } = point;
  if (key === 'probe') return app.outages.find((o) => !o.to)?.from ?? null;
  if (rubric === 'jobs') {
    const job = [...app.scripts, ...(app.report?.jobs ?? [])].find((j) => j.id === key);
    if (!job) return null;
    if (job.state !== 'failed') return job.state === 'running' ? (job.lastAt ?? null) : (job.nextAt ?? null);
    const runs = job.runs ?? [];
    const good = runs.findIndex((r) => r.state !== 'failed');
    return runs[(good < 0 ? runs.length : good) - 1]?.at ?? job.lastAt ?? null;
  }
  if (key === 'report') return app.reportAt;
  const last = app.changes.find((c) => c.item === key);
  return last && last.state !== 'ok' ? last.at : null;
}

/** Du plus récent au plus ancien. Sans début connu, on regarde la dernière journée. */
export function cluesOf(app: AppView, point: Pick<Point, 'rubric' | 'key'>, apps: AppView[], now: number): Clue[] {
  const begun = begunAt(app, point);
  const start = begun ? Date.parse(begun) : now;
  const near = (at: string) => Date.parse(at) >= start - DAY && Date.parse(at) <= start + AFTER;
  const out: Clue[] = [];

  // La plus ancienne version connue n'est pas une mise à jour : c'est le début du suivi.
  const updates = app.versions.slice(0, -1).filter((v) => near(v.since));
  for (const v of updates) out.push({ at: v.since, text: `Nouvelle version : ${v.version}`, version: v.version });

  const started = app.report?.startedAt;
  if (started && near(started) && !updates.some((v) => Math.abs(Date.parse(v.since) - Date.parse(started)) < 2 * AFTER))
    out.push({ at: started, text: app.server ? 'Le serveur a redémarré' : 'L’appli a redémarré' });

  for (const c of app.changes) {
    if (c.item === point.key || !near(c.at)) continue;
    const [kind, id] = [c.item.split(':')[0], c.item.slice(c.item.indexOf(':') + 1)];
    if (kind === 'feature') {
      const label = app.report?.features?.find((f) => f.id === id)?.label;
      const known = app.changes.filter((x) => x.item === c.item).length > 1;
      if (label && known) out.push({ at: c.at, text: `Fonction ${SWITCHED[c.state] ?? 'modifiée'} : ${label}` });
    } else if (c.state === 'bad' || c.state === 'warn') {
      const label =
        kind === 'check'
          ? app.report?.checks?.find((x) => x.id === id)?.label
          : kind === 'place'
            ? app.places.find((p) => p.id === id)?.name
            : 'Sauvegardes';
      if (label) out.push({ at: c.at, text: `Autre problème : ${label}` });
    }
  }
  if (point.key !== 'probe') for (const o of app.outages) if (near(o.from)) out.push({ at: o.from, text: 'Le site ne répondait plus' });

  if (begun)
    for (const other of apps) {
      if (other.id === app.id) continue;
      const same = other.points
        .filter((p) => p.weight > 1)
        .flatMap((p) => {
          const at = begunAt(other, p);
          return at && Math.abs(Date.parse(at) - start) <= TOGETHER ? [{ at, title: p.title }] : [];
        })[0];
      if (same) out.push({ at: same.at, text: `Au même moment, ${labelOf(other)} : ${same.title}` });
    }
  return out.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, SHOWN);
}
