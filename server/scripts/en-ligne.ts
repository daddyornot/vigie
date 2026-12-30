import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';

/** Installe Vigie sur Cloudflare, ou la met à jour. On peut la relancer autant de fois qu'on veut. */

const BASE = 'wrangler.jsonc';
const LOCAL = 'wrangler.local.json';
const DATABASE = 'vigie';
const SETTINGS_KEY = 'SETTINGS_KEY';

export interface Tools {
  /** Lance wrangler. Échoue par une exception. */
  wrangler(args: string[], input?: string): string;
  build(): void;
  read(file: string): string | null;
  write(file: string, content: string): void;
  say: (text: string) => void;
  /** Masque une valeur dans les journaux publics de GitHub Actions. */
  hide: (value: string) => void;
  /** `null` : personne pour répondre, comme dans GitHub Actions. */
  ask: Ask | null;
  domain: string | undefined;
}

interface Config {
  routes?: { pattern: string; custom_domain: boolean }[];
  d1_databases: { binding: string; database_name: string; database_id?: string }[];
  [key: string]: unknown;
}

const host = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');

/** wrangler.jsonc n'a de commentaires que sur des lignes entières. */
export const parse = (text: string): Config => JSON.parse(text.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1')) as Config;

const SECRETS = [
  {
    name: 'ACCESS_TEAM',
    question: 'Adresse de ton équipe (exemple : mon-equipe.cloudflareaccess.com) : ',
    clean: host,
    valid: /^[a-z0-9-]+\.cloudflareaccess\.com$/,
  },
  {
    name: 'ACCESS_AUD',
    question: 'Identifiant AUD de l’application « Vigie » : ',
    clean: (t: string) => t.trim(),
    valid: /^[0-9a-f]{64}$/,
  },
  {
    name: 'OWNER_EMAILS',
    question: 'E-mail autorisé à ouvrir Vigie (plusieurs : séparés par des virgules) : ',
    clean: (t: string) => t.trim(),
    valid: /^[^\s@,]+@[^\s@,]+(\s*,\s*[^\s@,]+@[^\s@,]+)*$/,
  },
];

const guide = (domain: string) => `
Reste la page de connexion. Sur https://one.dash.cloudflare.com, Access, Applications, ajoute deux applications « Self-hosted » :

  1. Vigie             adresse ${domain}
                       politique « Allow » avec ton adresse e-mail
  2. Vigie, rapports   adresse ${domain}, chemin ingest/report
                       politique « Bypass » pour tout le monde

D’ici là, Vigie refuse toute visite.
`;

type Ask = (question: string) => Promise<string>;

async function answer(ask: Ask, say: Tools['say'], question: string, clean: (text: string) => string, valid: RegExp): Promise<string> {
  for (;;) {
    const text = clean(await ask(question));
    if (valid.test(text)) return text;
    say('Je ne reconnais pas cette réponse. Recommence.');
  }
}

async function findDomain(t: Tools): Promise<string> {
  const saved = t.read(LOCAL);
  const known = host(t.domain ?? '') || (saved ? parse(saved).routes?.[0]?.pattern : undefined);
  if (known) return known;
  if (!t.ask) throw new Error('Il manque VIGIE_DOMAIN, l’adresse de Vigie. Voir docs/installer.md.');
  return answer(
    t.ask,
    t.say,
    'Adresse de Vigie, sur un domaine géré par Cloudflare (exemple : vigie.mondomaine.fr) : ',
    host,
    /^[a-z0-9-]+(\.[a-z0-9-]+)+$/,
  );
}

function databases(t: Tools): { name: string; uuid: string }[] {
  const list = () => JSON.parse(t.wrangler(['d1', 'list', '--json'])) as { name: string; uuid: string }[];
  try {
    return list();
  } catch (e) {
    if (!t.ask) throw e;
    t.say('Connexion à Cloudflare : une page va s’ouvrir dans ton navigateur.');
    t.wrangler(['login']);
    return list();
  }
}

function findDatabase(t: Tools): string {
  const find = (list: { name: string; uuid: string }[]) => list.find((d) => d.name === DATABASE)?.uuid;
  const found = find(databases(t));
  if (found) return found;
  t.say('Création de la base.');
  t.wrangler(['d1', 'create', DATABASE]);
  const created = find(databases(t));
  if (!created) throw new Error('La base n’a pas été créée.');
  return created;
}

async function setSecrets(t: Tools, domain: string): Promise<void> {
  const names = new Set((JSON.parse(t.wrangler(['secret', 'list', '-c', LOCAL])) as { name: string }[]).map((s) => s.name));
  const values: Record<string, string> = {};
  if (!names.has(SETTINGS_KEY)) {
    // Chiffre les réglages faits dans Vigie. Personne n'a à la connaître : elle ne sert qu'au serveur.
    values[SETTINGS_KEY] = randomBytes(32).toString('hex');
    t.hide(values[SETTINGS_KEY]);
  }
  const save = () => Object.keys(values).length && t.wrangler(['secret', 'bulk', '-c', LOCAL], JSON.stringify(values));
  const missing = SECRETS.filter((s) => !names.has(s.name));
  if (!missing.length || !t.ask) save();
  if (!missing.length) return;
  if (!t.ask) {
    t.say(`Page de connexion à régler. Il manque : ${missing.map((s) => s.name).join(', ')}. Voir docs/installer.md.`);
    return;
  }
  t.say(guide(domain));
  for (const s of missing) values[s.name] = await answer(t.ask, t.say, s.question, s.clean, s.valid);
  save();
}

export async function goOnline(t: Tools): Promise<void> {
  const domain = await findDomain(t);
  t.hide(domain);
  const databaseId = findDatabase(t);
  t.hide(databaseId);
  const config = parse(t.read(BASE) ?? '');
  config.routes = [{ pattern: domain, custom_domain: true }];
  config.d1_databases = config.d1_databases.map((d) => ({ ...d, database_id: databaseId }));
  t.write(LOCAL, `${JSON.stringify(config, null, 2)}\n`);

  t.say('Construction de l’écran.');
  t.build();
  // La base d'abord : le nouveau code peut compter sur ses nouvelles tables, l'ancien les ignore.
  t.say('Mise à jour de la base.');
  t.wrangler(['d1', 'migrations', 'apply', 'DB', '--remote', '-c', LOCAL]);
  t.say('Mise en ligne.');
  t.wrangler(['deploy', '-c', LOCAL]);
  await setSecrets(t, domain);
  t.say(`Vigie est en ligne : https://${domain}`);
}

function run(args: string[], input?: string): string {
  // Seule une réponse à lire est retenue. Le reste s'affiche, et wrangler peut poser ses questions.
  const quiet = args.includes('list');
  const r = spawnSync('pnpm', args, {
    encoding: 'utf8',
    input,
    stdio: [input === undefined ? 'inherit' : 'pipe', quiet ? 'pipe' : 'inherit', 'inherit'],
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) throw new Error(`L’étape « ${args.slice(0, 5).join(' ')} » a échoué. Le motif est juste au-dessus.`);
  // `null` quand la sortie s'est affichée directement, malgré ce que dit le type.
  return quiet ? r.stdout : '';
}

if (import.meta.main) {
  process.chdir(join(import.meta.dirname, '..'));
  const ask = async (question: string) => {
    // Ouvert le temps d'une question : sinon il disputerait le clavier à wrangler.
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await prompt.question(question);
    } finally {
      prompt.close();
    }
  };
  try {
    await goOnline({
      wrangler: (args, input) => run(['exec', 'wrangler', ...args], input),
      build: () => void run(['--filter', 'web', 'build']),
      read: (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null),
      write: writeFileSync,
      say: console.log,
      hide: (value) => {
        if (process.env['GITHUB_ACTIONS']) console.log(`::add-mask::${value}`);
      },
      ask: process.stdin.isTTY ? ask : null,
      domain: process.env['VIGIE_DOMAIN'],
    });
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }
}
