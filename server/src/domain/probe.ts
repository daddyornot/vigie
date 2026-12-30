import type { Answer, Store } from '../store/store.ts';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const TIMEOUT = 8_000;

/** Assez peu à la fois pour qu'une adresse qui traîne ne fasse pas dépasser le délai aux suivantes. */
const AT_ONCE = 5;

async function ask(fetch: Fetch, url: string): Promise<Answer> {
  try {
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT), headers: { 'User-Agent': 'vigie' } });
    await r.body?.cancel();
    if (r.status === 200) return 'ok';
    return (r.status >= 300 && r.status < 400) || r.status === 401 || r.status === 403 ? 'gated' : 'none';
  } catch {
    return 'none';
  }
}

/**
 * Interroge chaque adresse de l'extérieur. Un échec est vérifié une seconde fois avant d'être retenu.
 *
 * L'adresse principale doit répondre 200. Un espace d'exploitation demande presque toujours de se connecter : sa page de
 * connexion compte comme une réponse, et l'écran dit que Vigie ne voit pas derrière.
 */
export async function probeAll(store: Store, fetch: Fetch, now: () => number): Promise<void> {
  const targets = await store.targets();
  const one = async (t: (typeof targets)[number]) => {
    const good = (a: Answer) => a === 'ok' || (a === 'gated' && t.place !== undefined);
    let start = now();
    let answer = await ask(fetch, t.url);
    if (!good(answer)) {
      start = now();
      answer = await ask(fetch, t.url);
    }
    const end = now();
    if (t.place) await store.placeProbed({ ...t, place: t.place }, answer, end - start, end);
    else await store.probed(t, good(answer), end - start, end);
  };
  for (let i = 0; i < targets.length; i += AT_ONCE)
    for (const d of await Promise.allSettled(targets.slice(i, i + AT_ONCE).map(one)))
      if (d.status === 'rejected') console.error('Contrôle externe non enregistré');
}
