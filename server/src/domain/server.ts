import type { Report, ServerView } from '../../../shared/contract.ts';
import { isNewer, updateOf, type Known } from './release.ts';

/** Ce qui est propre à un serveur suivi par `vigie server`. */

const MIN = 60_000;
export const BOOT_MINUTES = 10;
/** Un serveur qui redémarre en boucle ne doit pas retenir ses alertes sans fin. */
const LONGEST_WAIT = 60 * MIN;

/** Ce qui peut encore être en train de repartir juste après un redémarrage. */
export const STARTING = ['check:containers', 'check:internal'];

/** Les scripts d'avant la version 1.0.0 ne disent pas la leur : ils se reconnaissent à ce qu'ils contrôlent. */
export const isServer = (r: Report): boolean => !!r.server || ['uptime', 'load'].every((id) => r.checks?.some((c) => c.id === id));

/** `starts` : les redémarrages pas encore annoncés, du plus récent au plus ancien. */
export function bootOf(starts: number[], minutes: number, reportAt: number | null): ServerView['boot'] {
  const [last] = starts;
  if (last === undefined || reportAt === null) return null;
  // Le début de la série : des redémarrages qui se suivent ne repoussent pas l'attente à chaque fois.
  const first = starts.reduce((from, at) => (from - at < LONGEST_WAIT ? at : from), last);
  const until = Math.max(last, Math.min(last + minutes * MIN, first + LONGEST_WAIT));
  // C'est un rapport reçu après le délai qui compte : avant, on ne sait pas encore.
  return { at: new Date(last).toISOString(), until: new Date(until).toISOString(), over: reportAt >= until };
}

export function serverOf(report: Report | null, boot: ServerView['boot'], known: Known | null, now: number): ServerView | null {
  if (!report || !isServer(report)) return null;
  const script = report.server?.script ?? null;
  return {
    script,
    boot,
    update: known?.release && (script === null || isNewer(known.release.version, script)) ? updateOf(known.release, script) : null,
    unsure: !!known?.failingSince && now - known.failingSince >= 7 * 24 * 60 * MIN,
  };
}
