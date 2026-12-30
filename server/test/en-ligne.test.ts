import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { goOnline, parse, type Tools } from '../scripts/en-ligne.ts';

const BASE = readFileSync('wrangler.jsonc', 'utf8');
const AUD = 'a'.repeat(64);

function setup(over: {
  databases?: string[];
  secrets?: string[];
  loggedIn?: boolean;
  answers?: string[] | null;
  saved?: string;
  domain?: string;
}) {
  const { databases = [], secrets = [], answers = [] } = over;
  let loggedIn = over.loggedIn ?? true;
  const files: Record<string, string> = { 'wrangler.jsonc': BASE, ...(over.saved ? { 'wrangler.local.json': over.saved } : {}) };
  const calls: string[] = [];
  const said: string[] = [];
  const hidden: string[] = [];
  let sent: unknown;
  const tools: Tools = {
    wrangler(args, input) {
      const call = args.join(' ').replace(' -c wrangler.local.json', '');
      calls.push(call);
      if (call === 'login') loggedIn = true;
      if (!loggedIn) throw new Error('non connecté');
      if (call === 'd1 create vigie') databases.push('vigie');
      if (call === 'd1 list --json') return JSON.stringify(databases.map((name) => ({ name, uuid: `id-${name}` })));
      if (call === 'secret list') return JSON.stringify(secrets.map((name) => ({ name })));
      if (input) sent = JSON.parse(input);
      return '';
    },
    build: () => calls.push('build'),
    read: (file) => files[file] ?? null,
    write: (file, content) => (files[file] = content),
    say: (text) => said.push(text),
    hide: (value) => hidden.push(value),
    ask:
      answers &&
      (async () => {
        const next = answers.shift();
        if (next === undefined) throw new Error('question inattendue');
        return next;
      }),
    domain: over.domain,
  };
  return { tools, calls, said, hidden, sent: () => sent, config: () => parse(files['wrangler.local.json']!) };
}

const ALL = ['SETTINGS_KEY', 'ACCESS_TEAM', 'ACCESS_AUD', 'OWNER_EMAILS'];

describe('mise en ligne', () => {
  it('ne contient aucun réglage personnel dans le fichier partagé', () => {
    const base = parse(BASE);
    expect(base).not.toHaveProperty('account_id');
    expect(base).not.toHaveProperty('routes');
    expect(base.d1_databases[0]).not.toHaveProperty('database_id');
    expect(base['workers_dev']).toBe(false);
  });

  it('installe tout la première fois, en reposant une question mal comprise', async () => {
    const s = setup({
      loggedIn: false,
      databases: ['autre'],
      answers: ['nimporte', 'https://Vigie.Exemple.fr/', 'https://equipe.cloudflareaccess.com/', AUD, 'moi@exemple.fr'],
    });
    await goOnline(s.tools);
    expect(s.calls).toEqual([
      'd1 list --json',
      'login',
      'd1 list --json',
      'd1 create vigie',
      'd1 list --json',
      'build',
      'd1 migrations apply DB --remote',
      'deploy',
      'secret list',
      'secret bulk',
    ]);
    expect(s.config()).toMatchObject({
      name: 'vigie',
      workers_dev: false,
      routes: [{ pattern: 'vigie.exemple.fr', custom_domain: true }],
      d1_databases: [{ binding: 'DB', database_id: 'id-vigie' }],
    });
    expect(s.sent()).toEqual({
      ACCESS_TEAM: 'equipe.cloudflareaccess.com',
      ACCESS_AUD: AUD,
      OWNER_EMAILS: 'moi@exemple.fr',
      SETTINGS_KEY: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
    });
  });

  it('met à jour sans rien redemander', async () => {
    const saved = JSON.stringify({ routes: [{ pattern: 'vigie.exemple.fr', custom_domain: true }], d1_databases: [] });
    const s = setup({ databases: ['vigie'], secrets: ALL, saved });
    await goOnline(s.tools);
    expect(s.calls).toEqual(['d1 list --json', 'build', 'd1 migrations apply DB --remote', 'deploy', 'secret list']);
    expect(s.config().routes![0]!.pattern).toBe('vigie.exemple.fr');
  });

  it('dans GitHub Actions, ne pose aucune question et dit ce qui manque', async () => {
    await expect(goOnline(setup({ answers: null }).tools)).rejects.toThrow('VIGIE_DOMAIN');
    const s = setup({ answers: null, domain: 'vigie.exemple.fr', databases: ['vigie'], secrets: ['ACCESS_TEAM'] });
    await goOnline(s.tools);
    expect(s.said.join('\n')).toContain('Il manque : ACCESS_AUD, OWNER_EMAILS');
    // La clé des réglages se crée toute seule, sans apparaître dans le journal.
    const { SETTINGS_KEY, ...others } = s.sent() as Record<string, string>;
    expect(others).toEqual({});
    expect(s.hidden).toEqual(['vigie.exemple.fr', 'id-vigie', SETTINGS_KEY]);
  });
});
