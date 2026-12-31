import type { Report } from '../../../shared/contract.ts';

const DAY = 24 * 60 * 60_000;
/** Le temps de prévoir la mise à jour. */
const SOON = 90 * DAY;

/**
 * Dernier jour des mises à jour de sécurité gratuites. À compléter à chaque nouvelle version : une version absente d'ici ne
 * dit rien, plutôt qu'une date inventée. Sources : https://adoptium.net/support et https://endoflife.date/spring-boot.
 */
const ENDS: Record<'java' | 'springBoot', { name: string; until: Record<string, string> }> = {
  java: { name: 'Java', until: { '17': '2029-01-31', '21': '2031-09-30', '25': '2033-09-30', '26': '2026-09-22', '27': '2027-03-09' } },
  springBoot: { name: 'Spring Boot', until: { '4.0': '2026-12-31', '4.1': '2027-07-31', '4.2': '2027-12-31' } },
};

export interface Ending {
  key: string;
  title: string;
  why: string;
  over: boolean;
}

/** Les versions qui ne seront bientôt plus corrigées, ou qui ne le sont déjà plus. */
export function endings(runtime: Report['runtime'], now: number): Ending[] {
  return (['java', 'springBoot'] as const).flatMap((what) => {
    const { name, until } = ENDS[what];
    const version = runtime?.[what]
      ?.split('.')
      .slice(0, what === 'java' ? 1 : 2)
      .join('.');
    const day = version && until[version];
    if (!day) return [];
    const left = Date.parse(day) + DAY - now;
    if (left > SOON) return [];
    const [y, m, d] = day.split('-');
    const over = left <= 0;
    return {
      key: `support:${what}`,
      title: over ? `${name} ${version} n’est plus mis à jour` : `${name} ${version} : bientôt plus de mises à jour`,
      why: over
        ? `Les failles trouvées depuis le ${d}/${m}/${y} ne sont plus corrigées gratuitement. Passer à une version plus récente.`
        : `Les corrections de sécurité gratuites s’arrêtent le ${d}/${m}/${y}. Prévoir une version plus récente.`,
      over,
    };
  });
}
