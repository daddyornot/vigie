import type { AppView, RebootCheck, RebootCommand, RebootView } from '@contract';
import { formatAgo } from '../reading/format';

/** La marche à suivre et le secours d'un serveur. Une commande vient de sa fiche : absente, la page le dit. */

export interface RebootStep {
  id: RebootCommand;
  title: string;
  command: string | null;
  /** Ce qu'on doit voir quand l'étape a réussi, ou quoi faire sans commande. */
  after: string;
}

export interface Rescue {
  id: 'unreachable' | 'service' | 'kernel' | 'restore';
  title: string;
  texts: string[];
  command?: string;
  /** La commande qui manque dans la fiche. */
  missing?: string;
}

/** Ce que la page montre : avant de redémarrer, juste après, ou quand le serveur ne revient pas. */
export type Phase = 'before' | 'after' | 'lost';

export function phaseOf(r: RebootView): Phase {
  if (r.asked?.late) return 'lost';
  return r.after && !r.asked && (!r.need || !r.after.over) ? 'after' : 'before';
}

const has = (app: AppView, check: string) => app.report?.checks?.some((c) => c.id === check) ?? false;

export function stepsOf(app: AppView): RebootStep[] {
  const { commands, expected } = app.rebootPlan;
  const step = (id: RebootCommand, title: string, good: string, without: string): RebootStep => ({
    id,
    title,
    command: commands[id],
    after: commands[id] ? `Attendu : ${good}` : without,
  });
  return [
    step(
      'backup',
      'Sauvegarder',
      'la commande finit sans erreur, puis Vigie montre une sauvegarde toute récente.',
      'Fais ta sauvegarde à ta façon, et vérifie qu’elle est finie.',
    ),
    step(
      'maintenanceOn',
      'Activer la maintenance',
      'tes sites affichent la page de maintenance.',
      'Pas de page de maintenance ? Tes visiteurs verront une erreur pendant la coupure.',
    ),
    step(
      'reboot',
      'Redémarrer',
      'la connexion se coupe, puis revient en quelques minutes.',
      'Redémarre-le depuis la console de l’hébergeur, ou à ta façon.',
    ),
    step(
      'check',
      'Contrôler',
      expected ?? 'tout ce qui tournait avant tourne de nouveau.',
      'Ouvre tes sites un par un. Vigie compare aussi avec l’état d’avant.',
    ),
    step(
      'maintenanceOff',
      'Couper la maintenance',
      'tes sites s’ouvrent normalement.',
      'Si tu l’as activée à ta façon, pense à la couper.',
    ),
  ];
}

export function rescuesOf(app: AppView): Rescue[] {
  const r = app.reboot;
  const { commands, console } = app.rebootPlan;
  const old = r?.kernel?.spare;
  const same = !!r?.cases.includes('library');
  return [
    {
      id: 'unreachable',
      title: 'Le serveur est injoignable',
      texts: [
        console
          ? 'Ouvre la console de l’hébergeur : elle montre souvent l’écran du serveur, même sans réseau.'
          : 'Ouvre la console de ton hébergeur. Son lien n’est pas encore dans la fiche de ce serveur.',
        'Éteint : rallume-le depuis la console. Bloqué au démarrage : lis le dernier message affiché, puis essaie l’ancien noyau.',
      ],
    },
    {
      id: 'service',
      title: 'Un service ne repart pas',
      texts: [
        'Trouve lequel, puis lis ses derniers messages : ils disent presque toujours pourquoi.',
        'Relance-le seul avant de redémarrer tout le serveur une seconde fois.',
      ],
      ...(has(app, 'containers')
        ? { command: 'docker ps -a' }
        : commands.check
          ? { command: commands.check }
          : { missing: 'La commande de contrôle n’est pas réglée.' }),
    },
    {
      id: 'kernel',
      title: 'Revenir à l’ancien noyau',
      texts: same
        ? ['Sans objet cette fois : le noyau ne change pas.']
        : [
            old
              ? `Dans la console, redémarre et choisis ${old} dans le menu de démarrage, souvent sous « Options avancées ».`
              : r?.kernel?.spare === null
                ? 'Aucun autre noyau n’est installé : ce retour n’est pas possible. Passe par le mode de secours de l’hébergeur.'
                : 'Dans la console, redémarre et choisis le noyau d’avant dans le menu de démarrage, souvent sous « Options avancées ».',
            'Ce choix ne vaut souvent que pour un démarrage. Certains hébergeurs imposent leur noyau : il se change alors chez eux.',
          ],
    },
    {
      id: 'restore',
      title: 'Restaurer la sauvegarde',
      texts: ['En dernier recours : tout ce qui a changé depuis la sauvegarde est perdu.'],
      ...(commands.restore ? { command: commands.restore } : { missing: 'La commande de restauration n’est pas réglée.' }),
    },
  ];
}

export const STATE: Record<
  RebootCheck['state'],
  { tone: 'good' | 'bad' | 'none'; icon: 'check' | 'alert' | 'eye'; before: string; after: string }
> = {
  ok: { tone: 'good', icon: 'check', before: 'OK', after: 'OK' },
  no: { tone: 'bad', icon: 'alert', before: 'Pas encore', after: 'Bloque' },
  hand: { tone: 'none', icon: 'eye', before: 'À vérifier à la main', after: 'À vérifier à la main' },
  old: { tone: 'none', icon: 'eye', before: 'Déjà en panne', after: 'Déjà en panne avant' },
};

/** Ce que dit la situation, ligne par ligne. */
export function situationOf(app: AppView, now: number): { label: string; value: string }[] {
  const r = app.reboot;
  if (!r) return [];
  const { need, kernel } = r;
  return [
    ...(need
      ? [
          { label: 'Attendu', value: need.since ? formatAgo(need.since, now) : 'Date inconnue' },
          { label: 'Priorité', value: need.priority.label },
        ]
      : []),
    { label: 'Noyau actuel', value: kernel?.running ?? app.report?.version ?? 'Inconnu' },
    { label: 'Noyau installé, en attente', value: kernel?.next ?? (kernel?.next === null ? 'Aucun' : 'Inconnu') },
    ...(need ? [{ label: 'Paquets', value: need.packages.join(', ') || 'Inconnus' }] : []),
  ];
}

/** Toute la page en texte, à garder ailleurs : sur le téléphone, ou imprimée. */
export function copyOf(app: AppView, now: number): string {
  const r = app.reboot;
  if (!r) return '';
  const { console } = app.rebootPlan;
  const command = (c: string | null | undefined, missing: string) => (c ? `   $ ${c}` : `   (${missing})`);
  return [
    `REDÉMARRER ${app.name.toUpperCase()}`,
    `Copié de Vigie le ${new Date(now).toLocaleString('fr-FR')}. Les contrôles datent de ce moment.`,
    '',
    r.verdict.title,
    r.verdict.why,
    '',
    'LA SITUATION',
    ...situationOf(app, now).map((f) => `- ${f.label} : ${f.value}`),
    '',
    'LE FEU VERT',
    ...r.checks.map((c) => `- [${STATE[c.state].before}] ${c.label} : ${c.text}`),
    '',
    'LA MARCHE À SUIVRE',
    ...stepsOf(app).flatMap((s, i) => [`${i + 1}. ${s.title}`, command(s.command, 'commande non réglée'), `   ${s.after}`]),
    '',
    'SI ÇA SE PASSE MAL',
    ...(console ? [`Console de l’hébergeur : ${console}`] : []),
    ...rescuesOf(app).flatMap((x) => [
      `- ${x.title}`,
      ...x.texts.map((t) => `   ${t}`),
      ...(x.command || x.missing ? [command(x.command, x.missing ?? '')] : []),
    ]),
    ...(app.rebootSteps ? ['', 'TA NOTE', app.rebootSteps] : []),
  ].join('\n');
}
