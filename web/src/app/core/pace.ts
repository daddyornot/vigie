import { formatDecimal, formatNumber } from './format';

/** Sous cet écart, un petit site varierait sans raison d'un jour à l'autre. */
const NOISE = 20;

/** Un nombre seul ne dit rien : est-ce plus, moins, ou comme d'habitude ? `null` s'il est trop tôt pour comparer. */
export function paceOf(count: number, usual: number | null | undefined): string | null {
  if (usual === null || usual === undefined) return null;
  if (count === 0 && usual > 0) return 'Aucune activité depuis 24 heures';
  const ratio = count / Math.max(1, usual);
  if (Math.abs(count - usual) < NOISE || (ratio > 0.7 && ratio < 1.4)) return 'Activité habituelle';
  if (ratio < 1) return `Moins d’activité que d’habitude (−${formatNumber(Math.round((1 - ratio) * 100))} %)`;
  if (ratio < 2) return `Plus d’activité que d’habitude (+${formatNumber(Math.round((ratio - 1) * 100))} %)`;
  return `${formatDecimal(ratio)} fois plus d’activité que d’habitude`;
}

/** Ce que compte le starter faute de mieux : les appels au serveur. Une page en fait plusieurs, ce n'est pas un nombre de visites. */
const RAW = 'requêtes';

/** La légende de l'activité : la comparaison d'abord, et le nombre seulement s'il veut dire quelque chose. */
export function activityLine(
  label: string,
  count: number,
  usual: number | null | undefined,
  fresh: boolean,
): { title: string; detail: string } {
  const total = `${formatNumber(count)} ${label} en 24 heures`;
  const pace = fresh ? paceOf(count, usual) : null;
  if (label !== RAW)
    return pace ? { title: pace, detail: `${total}, ${formatNumber(usual ?? 0)} un jour ordinaire` } : { title: total, detail: '' };
  if (pace) return { title: pace, detail: 'Par rapport aux 14 derniers jours' };
  return { title: 'Activité des dernières 24 heures', detail: fresh ? 'Comparée à l’habitude après 5 jours de relevés' : '' };
}
