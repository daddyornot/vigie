import type { AppView, Job, Point } from '@contract';
import { formatWhen } from '../reading/format';
import type { Link } from '../reading/links';
import type { Clue } from './clues';

/**
 * Les questions à se poser, par type de problème. C'est le seul endroit où le texte est écrit d'avance : le reste du guide
 * vient des données. Une question dont Vigie connaît la réponse n'est pas posée.
 */

export interface Help {
  /** À lancer sur le serveur. Jamais une commande qui efface des données sans le dire. */
  commands?: string[];
  link?: Link | null;
}
export interface Step extends Help {
  question: string;
  /** Comment le savoir. */
  hint?: string;
  /** La réponse de Vigie, avec ce qui la fonde. Absente : elle ne sait pas, et le demande. */
  known?: { answer: boolean; because: string } | null;
  yes: Node;
  no: Node;
}
export interface Advice extends Help {
  advice: string;
  /** Ce qu'il faut savoir avant d'agir. */
  careful?: string;
}
export type Node = Step | Advice;

export interface Context {
  app: AppView;
  point: Point;
  clues: Clue[];
  /** Où agir, dans l'appli. */
  fix: Link | null;
  now: number;
}

const FRESH = 12 * 60_000;

const updated = ({ clues }: Context): Clue | undefined => clues.find((c) => c.version);
const failing = (app: AppView, ...ids: string[]) =>
  app.report?.checks?.find((c) => c.level === 'bad' && ids.some((id) => c.id === id || (id.endsWith(':') && c.id.startsWith(id))));

/** Une nouvelle version juste avant : y revenir d'abord, chercher ensuite. */
function afterUpdate(c: Context, otherwise: Node): Node {
  const version = updated(c);
  const before = c.app.versions[c.app.versions.findIndex((v) => v.version === version?.version) + 1]?.version;
  return {
    question: 'Une nouvelle version est-elle arrivée juste avant ?',
    known: version
      ? { answer: true, because: `La version ${version.version} est arrivée ${formatWhen(version.at, c.now).toLowerCase()}.` }
      : { answer: false, because: 'Aucune nouvelle version dans la journée qui précède.' },
    yes: {
      advice: before
        ? `C’est la première piste. Remets la version ${before} en ligne, puis cherche tranquillement ce qui a changé.`
        : 'C’est la première piste. Remets la version d’avant en ligne, puis cherche tranquillement ce qui a changé.',
      careful: 'Si la nouvelle version a modifié la base, vérifie que l’ancienne sait encore la lire.',
    },
    no: otherwise,
  };
}

const LOGS = ['docker compose logs --since 1h --tail 200'];

function down(c: Context): Node {
  const { app, now } = c;
  const others = c.clues.filter((x) => x.text.startsWith('Au même moment'));
  const fresh = app.reportAt ? now - Date.parse(app.reportAt) < FRESH : null;
  // Vigie ne lit que le certificat de l'adresse principale.
  const expired = app.certificate && c.point.key === 'probe' ? Date.parse(app.certificate.to) <= now : null;
  const alone: Step = {
    question: 'L’appli tourne-t-elle encore ?',
    hint: 'Sur le serveur, dans le dossier de l’appli. Elle doit être « Up », sans « unhealthy ».',
    commands: ['docker compose ps'],
    known: fresh ? { answer: true, because: 'Elle envoie encore ses rapports à Vigie.' } : null,
    yes: {
      question: 'Le certificat est-il encore valable ?',
      hint: 'Le navigateur affiche un avertissement de sécurité quand il ne l’est plus.',
      known:
        expired === null
          ? null
          : {
              answer: !expired,
              because: expired ? 'Vigie l’a lu : il a expiré.' : `Il vaut jusqu’au ${c.app.certificate?.to.slice(0, 10)}.`,
            },
      yes: {
        advice:
          'L’appli va bien, mais on ne l’atteint plus. Regarde ce qui est entre les deux : le serveur web (Traefik, Nginx…), le pare-feu, puis le nom de domaine.',
        commands: ['docker ps --format "{{.Names}}: {{.Status}}"', 'ss -ltn'],
      },
      no: { advice: 'Le renouvellement automatique est en panne. Ses erreurs sont dans les journaux de ton serveur web.' },
    },
    no: afterUpdate(c, {
      advice: 'Lis d’abord ses derniers messages : ils disent presque toujours pourquoi elle s’est arrêtée. Ensuite, relance-la.',
      commands: [...LOGS, 'docker compose up -d'],
    }),
  };
  return {
    question: 'D’autres applis sont-elles tombées en même temps ?',
    known: others.length
      ? { answer: true, because: others.map((o) => o.text).join('. ') + '.' }
      : { answer: false, because: 'Vigie n’en voit aucune autre.' },
    yes: {
      question: 'Arrives-tu à te connecter au serveur ?',
      hint: 'Avec SSH, comme d’habitude.',
      yes: {
        advice: 'Le serveur est là : c’est quelque chose de commun aux applis, comme Docker, le serveur web, la mémoire ou le disque.',
        commands: ['docker ps -a --format "{{.Names}}: {{.Status}}"', 'free -h', 'df -h'],
      },
      no: {
        advice:
          'Le serveur ou son réseau est coupé. Ouvre l’espace client de ton hébergeur : regarde s’il annonce une panne, puis redémarre le serveur.',
      },
    },
    no: alone,
  };
}

function job(c: Context): Node {
  const { app, point, fix, now } = c;
  const found: Job | undefined = [...app.scripts, ...(app.report?.jobs ?? [])].find((j) => j.id === point.key);
  const script = point.key.startsWith('script:');
  const logs: Help = { commands: ['docker compose logs --since 24h | grep -iE "error|exception"'], link: fix };
  if (found?.state === 'running')
    return {
      question: 'Avance-t-elle encore ?',
      hint: 'Ses messages ou ses résultats continuent d’arriver.',
      ...logs,
      yes: { advice: 'Laisse-la finir. Si elle est plus longue à chaque fois, elle traite sans doute de plus en plus de données.' },
      no: { advice: 'Elle attend quelque chose qui ne vient pas, souvent la base ou un service externe. Redémarrer l’appli la débloque.' },
    };
  if (found && found.state !== 'failed' && found.nextAt && Date.parse(found.nextAt) < now)
    return script
      ? {
          advice: 'Le script n’est plus lancé, ou il ne va pas au bout. Vérifie que sa ligne cron existe encore, puis lance-le à la main.',
          commands: ['sudo crontab -l', 'systemctl status cron --no-pager'],
        }
      : {
          advice:
            'L’appli répond, mais plus rien ne lance cette tâche. Le plus souvent, une autre tâche est bloquée devant elle. Redémarre l’appli.',
          ...logs,
        };
  const runs = found?.runs ?? [];
  const again = runs.length > 1 ? runs[1]?.state === 'failed' : null;
  if (script)
    return {
      advice:
        'Lance-le à la main sur le serveur, tel qu’il est écrit dans cron : il affichera pourquoi il s’arrête. Vigie ne reçoit que son code de sortie.',
      commands: ['sudo crontab -l', 'crontab -l'],
    };
  const relaunch: Step = {
    question: 'Peut-on la relancer sans risque ?',
    hint: 'Une tâche qui envoie ou qui facture peut le faire deux fois.',
    yes: { advice: 'Relance-la maintenant, et regarde si elle va au bout.', link: fix },
    no: {
      advice: found?.nextAt
        ? `Attends son prochain passage : ${formatWhen(found.nextAt, now).toLowerCase()}. Vigie te dira s’il réussit.`
        : 'Attends son prochain passage. Vigie te dira s’il réussit.',
    },
  };
  return {
    question: 'Échoue-t-elle à chaque fois ?',
    hint: 'Une seule fois, c’est souvent un service absent un instant.',
    known:
      again === null ? null : { answer: again, because: again ? 'Le passage d’avant a échoué aussi.' : 'Le passage d’avant avait réussi.' },
    yes: afterUpdate(c, {
      advice: found?.detail
        ? `Elle ne se réglera pas seule. L’appli dit : « ${found.detail.replace(/\.$/, '')} ». Cherche ce message dans ses journaux.`
        : 'Elle ne se réglera pas seule. La cause est dans ses journaux.',
      ...logs,
    }),
    no: relaunch,
  };
}

const disk = (c: Context): Node => ({
  question: 'Docker prend-il beaucoup de place ?',
  hint: 'Regarde la colonne « RECLAIMABLE » : ce qui peut être libéré.',
  commands: ['docker system df'],
  yes: {
    advice: 'Retire les images qui ne servent plus : elles s’accumulent à chaque mise à jour.',
    commands: ['docker image prune -a'],
    careful: 'Les images des conteneurs arrêtés partent aussi. N’ajoute pas « --volumes » : tes données sont dedans.',
  },
  no: {
    question: 'Les journaux du système dépassent-ils 1 Go ?',
    commands: ['journalctl --disk-usage'],
    yes: { advice: 'Garde seulement les plus récents.', commands: ['sudo journalctl --vacuum-size=500M'] },
    no: {
      advice: c.app.report?.backup
        ? 'Cherche les plus gros dossiers. Les vieilles sauvegardes gardées sur place sont souvent en tête.'
        : 'Cherche les plus gros dossiers.',
      commands: ['sudo du -xh / --max-depth=3 2>/dev/null | sort -rh | head -20'],
      careful: 'Ne supprime rien dans /var/lib/docker à la main.',
    },
  },
});

function memory(c: Context): Node {
  const lost = c.app.report?.checks?.find((x) => x.id === 'forgotten');
  const top = c.app.report?.checks?.find((x) => x.id === 'memory')?.facts?.find((f) => f.label.startsWith('Occupée par '));
  const who: Step = {
    question: 'Un programme en prend-il bien plus que les autres ?',
    hint: top ? `Au dernier rapport, le plus gros est ${top.label.slice(12)}, avec ${top.value}.` : 'Regarde la colonne « MEM USAGE ».',
    commands: ['docker stats --no-stream'],
    yes: {
      advice: 'Redémarre-le pour souffler. S’il regonfle en quelques jours, il a une fuite : mets-le à jour, ou donne-lui une limite.',
      commands: ['docker compose restart'],
      careful: 'Le site est coupé quelques secondes.',
    },
    no: { advice: 'Tout est devenu un peu gros ensemble. Arrête ce qui ne sert plus, ou prends un serveur avec plus de mémoire.' },
  };
  return lost
    ? {
        question: 'Des conteneurs oubliés tournent-ils encore ?',
        known: { answer: true, because: lost.value },
        yes: {
          advice: 'Ils occupent la mémoire sans se voir. Redémarre le serveur à une heure calme.',
          commands: ['sudo reboot'],
          careful: 'Toutes ses applis sont coupées une à deux minutes.',
        },
        no: who,
      }
    : afterUpdate(c, who);
}

function requests(c: Context): Node {
  const behind = failing(c.app, 'db', 'connections', 'service:', 'services', 'disk', 'memory');
  const places = (c.app.report?.checks?.find((x) => x.id === 'requests')?.facts ?? []).filter((f) => /^\d+ erreurs?$/.test(f.label));
  const last: Node =
    places.length === 1 && places[0]
      ? { advice: `Tout vient du même endroit : ${places[0].value}. Commence par là dans les journaux.`, commands: LOGS, link: c.fix }
      : {
          advice: places.length
            ? `Commence par l’endroit qui échoue le plus : ${places[0]?.value}.`
            : 'La cause est dans les journaux de l’appli, à l’heure des premières erreurs.',
          commands: LOGS,
          link: c.fix,
        };
  return {
    question: 'Quelque chose dont l’appli dépend est-il en panne ?',
    known: behind
      ? { answer: true, because: `${behind.label} : ${behind.value}.` }
      : { answer: false, because: 'La base et les services suivis répondent.' },
    yes: { advice: `Règle d’abord « ${behind?.label ?? ''} » : les erreurs du site en sont sûrement la conséquence.` },
    no: afterUpdate(c, last),
  };
}

/** Le script ne lit plus le journal SSH : rien ne prouve que quelqu'un est entré, ni le contraire. */
const unread = (): Node => ({
  advice: 'Vigie ne voit plus qui se connecte à ce serveur. Vérifie que cette commande montre des lignes, puis relance le script.',
  commands: ['sudo journalctl -t sshd -t sshd-session -n 5', 'sudo vigie server'],
  careful: 'Si le script tourne sans root, son service doit avoir « SupplementaryGroups=systemd-journal ».',
});

const access = (): Node => ({
  question: 'Reconnais-tu ces accès ?',
  hint: 'Toi, un collègue, ou un déploiement automatique. Le détail reste sur le serveur : cette commande le montre.',
  commands: ['sudo vigie access'],
  yes: {
    advice:
      'Dis-le au serveur : il ne les signalera plus. Si c’est un déploiement automatique, règle aussi la rubrique « Déploiements » de ce serveur : elle évite les prochaines fausses alertes.',
    commands: ['sudo vigie access ok'],
  },
  no: {
    advice:
      'Agis maintenant, dans cet ordre : retire la clé ou le compte inconnu, ferme les sessions ouvertes, puis change les mots de passe et les clés que ce serveur connaît.',
    commands: ['who', 'sudo nano ~/.ssh/authorized_keys'],
    careful: 'Si des données de personnes ont pu être lues, la CNIL doit être prévenue sous 72 heures.',
  },
});

const suspicious = (c: Context): Node => ({
  question: 'Est-ce que quelqu’un essaie d’entrer ?',
  known: /connexions? refusée/i.test(c.point.why)
    ? { answer: true, because: c.point.why }
    : { answer: false, because: 'Vigie ne voit pas de connexions refusées en série.' },
  yes: {
    advice:
      'Limite les essais par minute, dans l’appli ou devant elle (Cloudflare, Traefik…), et protège les comptes importants par une seconde étape.',
    careful: 'Vigie ne voit pas si un essai a réussi : regarde les dernières connexions des comptes importants.',
  },
  no: { advice: 'Un robot ou beaucoup de monde. Si le site reste rapide, rien ne presse. Sinon, limite les demandes devant l’appli.' },
});

function silent(c: Context): Node {
  const up = c.app.healthUrl && c.app.probe ? c.app.probe.ok : null;
  return {
    question: 'Le site répond-il encore ?',
    known: up === null ? null : { answer: up, because: up ? 'Oui, au dernier contrôle de Vigie.' : 'Non, au dernier contrôle de Vigie.' },
    yes: {
      advice: 'Seul l’envoi est arrêté : une clé remplacée, un réglage perdu, ou le réseau vers Vigie. L’appli l’écrit dans ses journaux.',
      commands: ['docker compose logs --since 1h | grep -i vigie'],
    },
    no: {
      advice: 'L’appli ou son serveur est arrêté. Sur un serveur suivi par le script, lance l’envoi à la main : il dira ce qui bloque.',
      commands: ['sudo vigie server'],
    },
  };
}

const reboot = (c: Context): Node => ({
  question: 'Est-ce un bon moment pour couper ce serveur ?',
  hint: 'Tout ce qui tourne dessus est coupé une à deux minutes. Vérifie aussi que la dernière sauvegarde a réussi.',
  yes: {
    advice: c.app.rebootSteps
      ? `Suis ta marche à suivre : ${c.app.rebootSteps}`
      : 'Redémarre-le. Vigie te dira si tout est reparti. Tu peux écrire ta marche à suivre dans « Modifier ».',
    commands: ['sudo reboot'],
    careful: 'Un conteneur ne repart seul que s’il a été lancé avec « restart: unless-stopped » ou « always ».',
  },
  no: { advice: 'Choisis une heure calme. Vigie te le rappellera chaque semaine.' },
});

const BOTH = ['docker ps -a --format "{{.Names}}: {{.Status}}"'];

const containers = (c: Context): Node => ({
  question: 'Le serveur vient-il de redémarrer ?',
  known: /pas repartis|disparus/i.test(c.point.why) ? { answer: true, because: c.point.why.replace(/\.?$/, '.') } : null,
  yes: {
    question: 'Son arrêt ou sa disparition sont-ils voulus ?',
    commands: BOTH,
    yes: { advice: 'Dis-le au serveur : il ne l’attendra plus.', commands: ['sudo vigie containers'] },
    no: {
      advice: 'Relance-le depuis le dossier de son appli. S’il s’arrête encore, ses derniers messages disent pourquoi.',
      commands: ['docker compose up -d', ...LOGS],
      careful: 'Pour qu’il reparte seul la prochaine fois : « restart: unless-stopped » dans son fichier Compose.',
    },
  },
  no: afterUpdate(c, { advice: 'Ses derniers messages disent presque toujours pourquoi il s’est arrêté.', commands: [...BOTH, ...LOGS] }),
});

const internal = (c: Context): Node => ({
  question: 'L’adresse est-elle refusée ?',
  hint: 'Un refus porte le code 401, 403 ou 429.',
  known: { answer: /refusé/.test(c.point.why), because: c.point.why.replace(/\.?$/, '.') },
  yes: {
    advice:
      'Quelque chose bloque devant l’appli : Cloudflare, un pare-feu ou une connexion demandée. Dans VIGIE_INTERNAL, mets l’adresse directe, comme http://127.0.0.1:8080/health.',
  },
  no: { advice: 'Regarde si le service tourne, puis lis ses derniers messages.', commands: [...BOTH, ...LOGS] },
});

function script(c: Context): Node {
  const update = c.app.server?.update;
  return {
    advice: update
      ? 'Lis d’abord ce qui change, surtout « À faire ». Colle ensuite la commande : rien ne s’installe si le contrôle échoue.'
      : 'Le script est à jour.',
    ...(update ? { commands: [update.command, 'vigie version'], link: { name: 'ce qui change', url: update.notes } } : {}),
  };
}

/** Rien de prévu pour ce cas : dire simplement où regarder. */
const other = (c: Context): Node =>
  afterUpdate(c, {
    advice: c.fix
      ? 'Regarde le détail dans l’appli : c’est elle qui en sait le plus.'
      : 'Regarde les journaux de l’appli à l’heure où le problème a commencé.',
    link: c.fix,
    ...(c.fix ? {} : { commands: LOGS }),
  });

export function playbookOf(c: Context): Node {
  const { key, rubric } = c.point;
  if (rubric === 'jobs') return job(c);
  if (key === 'probe' && !c.app.probe?.ok) return down(c);
  if (key.startsWith('place:')) return down(c);
  if (key === 'report') return c.app.refusal && c.point.title === 'Rapport refusé' ? other(c) : silent(c);
  switch (key.replace(/^(check|forecast):/, '')) {
    case 'disk':
      return disk(c);
    case 'memory':
      return memory(c);
    case 'requests':
      return requests(c);
    case 'access':
      return c.point.why.includes('non vérifiées') ? unread() : access();
    case 'outgoing':
      return access();
    case 'reboot':
      return reboot(c);
    case 'containers':
      return containers(c);
    case 'internal':
      return internal(c);
    case 'script':
      return script(c);
    case 'suspicious':
      return suspicious(c);
    default:
      return other(c);
  }
}
