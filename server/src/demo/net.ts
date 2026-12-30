import type { Fetch } from '../domain/probe.ts';
import type { ReadCertificate } from '../domain/certificate.ts';
import { startCode } from '../notify/telegram.ts';

/** Répond à la place des services de notification : la démonstration n'envoie rien à personne. */
export function demoNet(): Fetch {
  let looks = 0;
  return async (url, init) => {
    const [, token, method] = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url) ?? [];
    if (token && method === 'getMe') return Response.json({ result: { username: 'vigie_demo_bot' } });
    // Le « Démarrer » arrive au troisième regard, comme si quelqu'un venait d'appuyer.
    if (token && method === 'getUpdates')
      return Response.json({
        result: ++looks % 3 ? [] : [{ message: { text: `/start ${await startCode(token)}`, chat: { id: 1, type: 'private' } } }],
      });
    // De quoi voir ce que dit l'écran d'une adresse mal choisie.
    if (/^https:\/\/[^/]*panne/.test(url)) return new Response(null, { status: 404 });
    if (typeof init.body === 'string') console.log(`[notification] ${init.body}`);
    return new Response('ok');
  };
}

const DAY = 24 * 60 * 60_000;

/** Des certificats de 90 jours, comme les plus courants. */
export const demoCertificate: ReadCertificate = async () => ({ from: Date.now() - 32 * DAY, to: Date.now() + 58 * DAY });
