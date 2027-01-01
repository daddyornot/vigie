import type { AppView } from '@contract';
import { deployCommands, type CiNames } from '@deploy';
import { formatTime, formatWhen, plural } from './format';

/** Ce qu'il reste à faire pour que les déploiements ne déclenchent plus de fausse alerte, et ce qui s'est passé. Fonctions pures. */

/** Le premier script qui lit les fenêtres. */
const NEEDED = [1, 1] as const;
export const SECRET = 'VIGIE_DEPLOY_TOKEN';
/** Le script passe toutes les 5 minutes : avant, il n'a pas pu tout voir. */
const SEEN_AFTER = 10 * 60_000;

export interface DeployStep {
  title: string;
  done: boolean;
  text: string;
  command?: string;
  /** Mène à la fiche du script, où se trouve la commande de mise à jour. */
  update?: boolean;
}

function knowsDeploys(script: string | null): boolean {
  const [major = 0, minor = 0] = (script ?? '0.0').split('.').map(Number);
  return major > NEEDED[0] || (major === NEEDED[0] && minor >= NEEDED[1]);
}

export function deploySteps(app: AppView, now: number): DeployStep[] {
  const { accesses, windows } = app.deploys;
  const script = app.server?.script ?? null;
  const ready = knowsDeploys(script);
  const over = windows.filter((w) => now - Date.parse(w.to) > SEEN_AFTER);
  const missed = ready && over[0] && !over[0].seen ? over[0] : null;
  return [
    {
      title: 'Mettre à jour le script du serveur',
      done: ready,
      text: ready
        ? `Version ${script ?? ''} : elle sait reconnaître un déploiement.`
        : app.server?.update
          ? 'Il faut la version 1.1.0 ou une plus récente. La commande à coller est dans la fiche du script.'
          : 'Il faut la version 1.1.0 ou une plus récente. Vigie donnera la commande dès qu’elle sera publiée.',
      update: !ready && !!app.server?.update,
    },
    {
      title: 'Déclarer la clé du déploiement',
      done: accesses.length > 0,
      text: accesses.length
        ? plural(accesses.length, 'accès déclaré.', 'accès déclarés.')
        : 'Lance cette commande sur le serveur : elle montre les clés utilisées et leur empreinte. Copie celle de ton déploiement, puis remplis le formulaire ci-dessous.',
      ...(accesses.length ? {} : { command: 'sudo vigie access' }),
    },
    {
      title: 'Prévenir Vigie depuis ta CI',
      done: windows.length > 0,
      text: windows.length
        ? `Dernier déploiement annoncé : ${formatWhen(windows[0]?.from ?? '', now).toLowerCase()}.`
        : accesses.length
          ? `Mets le jeton dans un secret nommé ${SECRET}, puis colle les deux commandes de « Que mettre dans ma CI ? ».`
          : 'Vigie te donnera un jeton et deux commandes à coller.',
    },
    {
      title: 'Vérifier au premier déploiement',
      done: windows.some((w) => w.seen) && !missed,
      text: missed
        ? `Aucune connexion reconnue pendant « ${missed.label} ». Vérifie l’empreinte déclarée, et que la fenêtre s’ouvre avant la première connexion SSH.`
        : windows.some((w) => w.seen)
          ? 'Les connexions du déploiement sont reconnues, sans alerte.'
          : 'Lance un déploiement, puis reviens ici 5 minutes après : Vigie dira si elle a reconnu ses connexions.',
    },
  ];
}

/** Les empreintes trouvées dans un texte collé, par exemple une ligne entière de ssh-keygen. */
export const printsIn = (text: string): string[] => [...new Set(text.match(/SHA256:[A-Za-z0-9+/]{43}(?![A-Za-z0-9+/])/g) ?? [])];

export function windowLines(app: AppView, now: number) {
  return app.deploys.windows.map((w) => {
    const open = Date.parse(w.to) > now;
    const end = open ? `ouverte jusqu’à ${formatTime(w.to)} au plus` : `${w.closed ? 'fermée' : 'expirée'} à ${formatTime(w.to)}`;
    return {
      id: w.id,
      label: w.label,
      link: w.link,
      when: `${formatWhen(w.from, now)}, ${end}. Accès « ${w.access} ».`,
      seen: w.seen
        ? `${plural(w.seen.count, 'connexion reconnue', 'connexions reconnues')}, de ${formatTime(w.seen.firstAt)} à ${formatTime(w.seen.lastAt)}`
        : now - Date.parse(w.to) > SEEN_AFTER
          ? 'Aucune connexion reconnue'
          : 'En attente du prochain passage du script',
      tone: w.seen ? ('good' as const) : ('none' as const),
    };
  });
}

export type Ci = 'github' | 'gitlab' | 'other';
export const CIS: { id: Ci; name: string }[] = [
  { id: 'github', name: 'GitHub Actions' },
  { id: 'gitlab', name: 'GitLab CI' },
  { id: 'other', name: 'Autre' },
];

const NAMES: Record<Ci, CiNames> = {
  github: {
    id: '$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT',
    link: '$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID',
  },
  gitlab: { id: '$CI_JOB_ID', link: '$CI_JOB_URL' },
  other: { id: '$DEPLOY_ID' },
};

const PLACES: Record<Ci, { secret: string; open: string; close: string }> = {
  github: {
    secret: `Dépôt, Settings, Secrets and variables, Actions, New repository secret : nomme-le ${SECRET}.`,
    open: 'Une étape juste avant la première connexion SSH, dans le même job :',
    close: 'La dernière étape de ce job. « if: always() » la lance même si le déploiement échoue :',
  },
  gitlab: {
    secret: `Projet, Settings, CI/CD, Variables : nomme-la ${SECRET}, et coche « Masked ».`,
    open: 'Dans « script », juste avant la première connexion SSH :',
    close: 'Dans « after_script » du même job, lancé même si le déploiement échoue :',
  },
  other: {
    secret: `Dans les secrets de ta CI, sous le nom ${SECRET}. Jamais dans le code, ni sur le serveur surveillé.`,
    open: 'Juste avant la première connexion SSH. Mets avant dans DEPLOY_ID un numéro différent à chaque déploiement :',
    close: 'À la fin, même si le déploiement échoue, avec le même DEPLOY_ID :',
  },
};

const githubStep = (name: string, command: string, always: boolean) =>
  [
    `- name: ${name}`,
    ...(always ? ['  if: always()'] : []),
    '  env:',
    `    ${SECRET}: \${{ secrets.${SECRET} }}`,
    '  run: |',
    ...command.split('\n').map((l) => `    ${l}`),
  ].join('\n');

/** De quoi coller dans la CI, sans rien avoir à composer. */
export function ciGuide(ci: Ci, origin: string, access: string) {
  const { open, close } = deployCommands(origin, access, NAMES[ci]);
  const github = ci === 'github';
  return {
    places: PLACES[ci],
    open: github ? githubStep('Annoncer le déploiement à Vigie', open, false) : open,
    close: github ? githubStep('Dire à Vigie que c’est fini', close, true) : close,
  };
}
