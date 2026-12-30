import type { Delivery } from '../../../shared/contract.ts';
import type { Fetch } from '../domain/probe.ts';
import { Refused, type Message, type Net, type Notifier, type Provider, type Settings } from './notifier.ts';
import { ntfy } from './ntfy.ts';
import { telegram } from './telegram.ts';

/** Ajouter un fournisseur : un fichier à côté de ceux-ci, et son nom ici. Rien d'autre ne change, même à l'écran. */
export const PROVIDERS: readonly Provider[] = [telegram, ntfy];

const TIMEOUT = 8_000;

/** L'adresse peut contenir un jeton (Telegram) : elle n'apparaît dans aucune erreur. */
export function netFrom(fetch: Fetch): Net {
  const call = async (url: string, init: RequestInit) => {
    const response = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT) }).catch(() => {
      throw new Error('service injoignable');
    });
    if (response.ok) return response;
    await response.body?.cancel();
    throw new Refused(response.status);
  };
  return {
    async post(url, body, headers = {}) {
      const init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body instanceof Uint8Array ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body),
      };
      await (await call(url, init)).body?.cancel();
    },
    get: async (url) => (await call(url, {})).text(),
  };
}

export function channelsFrom(settings: Settings, fetch: Fetch): Notifier[] {
  const net = netFrom(fetch);
  return PROVIDERS.flatMap((provider) => provider.channel(settings, net) ?? []);
}

/** Envoie sur tous les canaux. L'échec de l'un ne prive pas des autres. */
export async function deliver(channels: readonly Notifier[], message: Message): Promise<Delivery[]> {
  return Promise.all(
    channels.map(async (channel) => {
      try {
        await channel.send(message);
        return { channel: channel.name, error: null };
      } catch (e) {
        return { channel: channel.name, error: e instanceof Error ? e.message : 'erreur inconnue' };
      }
    }),
  );
}
