import type { AppView, MonthView } from '@contract';
import type { Glyph } from '../../shared/icon';
import { formatDay, formatDuration, formatNumber, formatUptime, formatWhen, plural } from './format';
import { labelOf } from './env';

/** Le bilan d'un mois, prêt à lire ou à envoyer. Fonctions pures : l'écran et le texte copié disent la même chose. */
export interface Bill {
  title: string;
  /** Quand le mois n'est pas fini. */
  until: string;
  lead: string;
  parts: BillPart[];
}

export interface BillPart {
  title: string;
  icon: Glyph;
  text: string;
  rows: { when: string; what: string; note: string }[];
}

const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const startOf = (month: string) => Date.parse(`${month}-01T00:00:00Z`);

export const nameOfMonth = (month: string): string => monthName.format(startOf(month));

/** Le mois d'avant ou d'après. */
export function shiftMonth(month: string, by: number): string {
  const d = new Date(startOf(month));
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

export const monthOf = (now: number): string => new Date(now).toISOString().slice(0, 7);

/** Les tout premiers jours d'un mois, c'est le bilan du précédent qu'on vient chercher. */
export const usualMonth = (now: number): string => {
  const month = monthOf(now);
  return new Date(now).getUTCDate() <= 5 ? shiftMonth(month, -1) : month;
};

export const isMonth = (value: string | undefined): value is string => /^20\d\d-(0[1-9]|1[0-2])$/.test(value ?? '');

const lasted = (from: string, to: string | null) => (to ? formatDuration(Date.parse(to) - Date.parse(from)) : 'toujours en cours');

export function billOf(app: AppView, data: MonthView, now: number): Bill {
  const running = data.month === monthOf(now);
  const parts: BillPart[] = [];
  const add = (title: string, icon: Glyph, text: string, rows: BillPart['rows'] = []) =>
    // « 10 déc. » en fin de phrase porte déjà son point.
    parts.push({ title, icon, text: text.replaceAll('..', '.'), rows });
  const dayOf = (iso: string) => formatDay(iso, now);
  const { probes, outages, backup, proofs, versions, activity } = data;
  const main = outages.filter((o) => o.name === null);

  if (probes) {
    const late = probes.since > `${data.month}-01` ? `, depuis le ${dayOf(`${probes.since}T12:00:00Z`)}` : '';
    add(
      'Disponibilité',
      'health',
      `${formatUptime(probes.good / probes.total)} des contrôles réussis : ${plural(probes.total, 'contrôle', 'contrôles')} sur ${plural(probes.days, 'jour', 'jours')}${late}.`,
    );
  }
  if (probes || outages.length) {
    const lost = probes && probes.good < probes.total && !main.length;
    add(
      'Coupures',
      'alert',
      outages.length
        ? `${plural(outages.length, 'coupure relevée', 'coupures relevées')}.`
        : lost
          ? 'Leur détail n’a pas été gardé.'
          : 'Aucune.',
      outages.map((o) => ({ when: formatWhen(o.from, now), what: o.name ?? 'Site', note: lasted(o.from, o.to) })),
    );
  }
  if (backup) {
    const last = running ? app.report?.backup : undefined;
    const since = backup.since ? ` depuis le ${dayOf(backup.since)}` : '';
    const latest = last?.lastAt
      ? ` Dernière : ${formatWhen(last.lastAt, now).toLowerCase()}${last.remoteOk ? ', copiée hors du serveur' : ''}.`
      : '';
    add(
      'Sauvegardes',
      'copy',
      `${backup.troubles.length ? plural(backup.troubles.length, 'retard relevé', 'retards relevés') : 'Aucun retard relevé'}${since}.${latest}`,
      backup.troubles.map((t) => ({ when: formatWhen(t.from, now), what: 'En retard', note: lasted(t.from, t.to) })),
    );
  }
  const checked = proofs.map((p) => ({ when: dayOf(p.at), what: p.title, note: p.note ?? '' }));
  const restored = app.report?.backup;
  if (restored?.restoreTestedAt?.startsWith(data.month))
    checked.push({
      when: dayOf(restored.restoreTestedAt),
      what: 'Restauration testée par l’appli',
      note: restored.restoreOk === false ? 'Ratée' : 'Réussie',
    });
  if (checked.length) add('Vérifications faites', 'check', `${plural(checked.length, 'vérification', 'vérifications')}.`, checked);
  if (versions.length)
    add(
      'Mises à jour',
      'versions',
      `${plural(versions.length, 'version vue en ligne', 'versions vues en ligne')}.`,
      versions.map((v) => ({ when: dayOf(v.since), what: v.version, note: '' })),
    );
  if (running && app.certificate) add('Certificat', 'key', `Valable jusqu’au ${dayOf(app.certificate.to)}.`);
  if (activity) add('Fréquentation', 'metrics', `${formatNumber(activity.count)} ${activity.label}.`);

  return {
    title: `${labelOf(app)}, bilan de ${nameOfMonth(data.month)}`.replace(/ de (?=[aeiouy])/, ' d’'),
    until: running ? `Mois en cours, arrêté au ${formatDay(new Date(now).toISOString(), now)}` : '',
    lead: !probes
      ? parts.length
        ? 'Le site n’a pas été contrôlé ce mois-ci.'
        : 'Vigie n’a rien noté ce mois-ci.'
      : probes.good === probes.total && !main.length
        ? 'Le site a répondu à chaque contrôle.'
        : `Le site a répondu à ${formatUptime(probes.good / probes.total)} des contrôles.`,
    parts,
  };
}

/** Pour un e-mail ou une messagerie : du texte simple, sans mise en forme. */
export function billText(bill: Bill): string {
  const row = (r: BillPart['rows'][number]) => `- ${[r.when, r.what, r.note].filter(Boolean).join(' : ')}`;
  return [
    [bill.title, bill.until, bill.lead].filter(Boolean).join('\n'),
    ...bill.parts.map((p) => [`${p.title} : ${p.text}`, ...p.rows.map(row)].join('\n')),
  ].join('\n\n');
}
