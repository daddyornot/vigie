import type { Look } from '../../../shared/contract.ts';
import type { ReadCertificate } from './certificate.ts';
import type { Fetch } from './probe.ts';

const TIMEOUT = 8_000;
const MAX_HOPS = 5;
/** Le titre est toujours au début de la page. */
const MAX_PAGE = 64 * 1024;

/** Ici, le nom du site est celui du client, pas celui de l'hébergeur. */
const SHARED =
  /\.(?:vercel\.app|netlify\.app|pages\.dev|workers\.dev|github\.io|gitlab\.io|fly\.dev|onrender\.com|herokuapp\.com|web\.app|firebaseapp\.com|cleverapps\.io)$/;
const SECOND_LEVEL = /\.(?:co|com|org|net|gouv|asso|ac|gov)\.[a-z]{2}$/;

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();

const ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  lt: '<',
  gt: '>',
  '#39': "'",
  '#039': "'",
  '#x27': "'",
};

/** Le nom vient de l'adresse. Le titre de la page ne sert qu'à bien l'écrire : « laboutique » devient « La Boutique ». */
export function nameOf(host: string, page: string): string {
  const site = host.replace(/^www\./, '');
  const labels = site.replace(SHARED, '').replace(SECOND_LEVEL, '.x').split('.');
  const label = (SHARED.test(site) ? labels.at(-1) : labels.at(-2)) ?? site;
  const title = (/<title[^>]*>([^<]*)/i.exec(page)?.[1] ?? '').replace(
    /&(#?\w+);/g,
    (all, name: string) => ENTITIES[name.toLowerCase()] ?? all,
  );
  const written = title
    .split(/\s+[-–—|:·•]\s+|\s*[|:]\s+/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .find((part) => plain(part) === plain(label));
  return (written ?? label.charAt(0).toUpperCase() + label.slice(1)).slice(0, 40);
}

async function startOf(response: Response): Promise<string> {
  const body = response.body as ReadableStream<Uint8Array> | null;
  const reader = body?.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (let size = 0; reader && size < MAX_PAGE;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    text += decoder.decode(value, { stream: true });
  }
  await reader?.cancel().catch(() => undefined);
  return text;
}

const bare = (host: string) => host.replace(/^www\./, '');

/**
 * Regarde une adresse avant de la surveiller. Un renvoi sur le même site est suivi : la surveillance, elle, demande une
 * réponse directe. Un renvoi vers un autre site est dit, jamais suivi.
 */
export async function lookAt(url: string, fetch: Fetch, certificate: ReadCertificate, now: () => number): Promise<Look> {
  const refuse = (why: string): Look => ({ ok: false, why });
  let at = new URL(url);
  const home = bare(at.hostname);
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const start = now();
    let r: Response;
    try {
      r = await fetch(at.href, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT), headers: { 'User-Agent': 'vigie' } });
    } catch {
      return refuse('Cette adresse ne répond pas. Vérifie qu’elle est bien écrite.');
    }
    const ms = now() - start;
    const location = r.headers.get('Location');
    if (r.status >= 300 && r.status < 400 && location && URL.canParse(location, at.href)) {
      await r.body?.cancel();
      const next = new URL(location, at);
      if (next.protocol !== 'https:' || next.port !== at.port || bare(next.hostname) !== home)
        return refuse(`Cette adresse renvoie vers ${next.origin}. Si c’est bien ton appli, colle celle-là.`);
      at = next;
      continue;
    }
    if (r.status === 401 || r.status === 403) {
      await r.body?.cancel();
      return refuse('Cette adresse demande une connexion. Colle une page que tout le monde peut ouvrir.');
    }
    if (r.status !== 200) {
      await r.body?.cancel();
      return refuse(`Cette adresse répond par une erreur (${r.status}). Colle une page qui s’ouvre normalement.`);
    }
    const [page, dates] = await Promise.all([startOf(r).catch(() => ''), certificate(at.hostname)]);
    return { ok: true, url: at.href, name: nameOf(at.hostname, page), ms, certificateTo: dates && new Date(dates.to).toISOString() };
  }
  return refuse('Cette adresse renvoie sans fin d’une page à l’autre.');
}
