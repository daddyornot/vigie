import { z } from 'zod';
import type { ScriptUpdate } from '../../../shared/contract.ts';
import type { Store } from '../store/store.ts';
import type { Fetch } from './probe.ts';

/** La dernière version publiée du script « vigie ». Vigie la lit et la montre : elle n'installe jamais rien. */

const REPO = 'https://github.com/daddyornot/vigie';
const LATEST = 'https://raw.githubusercontent.com/daddyornot/vigie/publications/script.json';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// Ces valeurs finissent dans une commande à coller : rien d'autre que des chiffres et des points n'y entre.
const version = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
const releaseSchema = z.object({ version, sha256: z.string().regex(/^[0-9a-f]{64}$/), security: version.nullable() });

/** `security` : la dernière version qui corrige une faille, `null` s'il n'y en a pas eu. */
export type Release = z.infer<typeof releaseSchema>;
export interface Known {
  release: Release | null;
  /** Depuis quand Vigie n'arrive plus à la lire. */
  failingSince: number | null;
}

export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]];
  const i = x.findIndex((n, k) => n !== (y[k] ?? 0));
  return i >= 0 && (x[i] ?? 0) > (y[i] ?? 0);
}

export function updateOf(r: Release, script: string | null): ScriptUpdate {
  const file = `vigie-${r.version}`;
  const tag = `vigie-script-${r.version}`;
  return {
    version: r.version,
    // Une version sautée compte aussi : c'est la faille encore présente sur le serveur qui importe.
    security: r.security !== null && (script === null || isNewer(r.security, script)),
    notes: `${REPO}/releases/tag/${tag}`,
    // D'un seul tenant : rien ne s'installe si le contrôle échoue.
    command: [
      `curl -fsSL ${REPO}/releases/download/${tag}/vigie -o ${file}`,
      `echo "${r.sha256}  ${file}" | sha256sum -c -`,
      `sudo install -m 755 ${file} /usr/local/bin/vigie`,
      `rm ${file}`,
    ].join(' && '),
  };
}

/** Une fois par jour, et seulement si un serveur est suivi. Un échec se retente une heure plus tard. */
export async function readRelease(store: Store, fetch: Fetch, now: number): Promise<void> {
  if (!(await store.releaseDue(now - DAY, now - HOUR))) return;
  let release: Release | null = null;
  try {
    const r = await fetch(LATEST, { signal: AbortSignal.timeout(8_000), headers: { 'User-Agent': 'vigie' } });
    if (r.ok) release = releaseSchema.safeParse(await r.json()).data ?? null;
    else await r.body?.cancel();
  } catch {
    // Dit à l'écran si cela dure.
  }
  await store.released(release, now);
}
