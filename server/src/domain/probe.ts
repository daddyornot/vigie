import type { Store } from '../store/store.ts';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const TIMEOUT = 8_000;

async function answers(fetch: Fetch, url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT), headers: { 'User-Agent': 'vigie' } });
    await r.body?.cancel();
    return r.status === 200;
  } catch {
    return false;
  }
}

/** Interroge chaque appli de l'extérieur. Un échec est vérifié une seconde fois avant d'être retenu. */
export async function probeAll(store: Store, fetch: Fetch, now: () => number): Promise<void> {
  const targets = await store.targets();
  const done = await Promise.allSettled(
    targets.map(async (t) => {
      let start = now();
      let ok = await answers(fetch, t.url);
      if (!ok) {
        start = now();
        ok = await answers(fetch, t.url);
      }
      const end = now();
      await store.probed(t, ok, end - start, end);
    }),
  );
  for (const d of done) if (d.status === 'rejected') console.error('Contrôle externe non enregistré');
}
