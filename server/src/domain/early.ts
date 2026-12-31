import type { Job } from '../../../shared/contract.ts';

const EARLY = 30_000;

/**
 * Un planificateur part parfois un peu avant l'heure : 09:59:59 pour 10:00. Une appli qui compte le passage suivant depuis
 * ce départ annonce encore 10:00, déjà fait. Le vrai suivant se déduit alors des derniers passages. Le plus grand écart
 * entre eux, pas le plus courant : une pause la nuit ou le week-end ne doit pas passer pour un retard.
 */
export function settleEarly(job: Job): Job {
  if (!job.lastAt || !job.nextAt) return job;
  const next = Date.parse(job.nextAt);
  const early = next - Date.parse(job.lastAt);
  if (early <= 0 || early > EARLY) return job;
  const runs = (job.runs ?? []).map((r) => Date.parse(r.at)).sort((a, b) => a - b);
  const gap = Math.max(0, ...runs.slice(1).map((at, i) => at - (runs[i] ?? at)));
  // Une tâche très fréquente a toujours son prochain passage tout près : elle n'est pas en avance pour autant.
  if (early * 10 > gap) return job;
  // À la minute : l'écart mesuré porte les mêmes fractions de seconde que le départ.
  return { ...job, nextAt: new Date(next + Math.max(1, Math.round(gap / 60_000)) * 60_000).toISOString() };
}
