import type { Delivery } from '../../../shared/contract.ts';
import type { Fetch } from '../domain/probe.ts';
import type { Message, Notifier, Post, Provider, Settings } from './notifier.ts';
import { ntfy } from './ntfy.ts';
import { telegram } from './telegram.ts';

/** Ajouter un fournisseur : un fichier à côté de ceux-ci, et son nom ici. Rien d'autre ne change. */
const PROVIDERS: readonly Provider[] = [ntfy, telegram];

const TIMEOUT = 8_000;

/** L'adresse peut contenir un jeton (Telegram) : elle n'apparaît dans aucune erreur. */
const poster =
  (fetch: Fetch): Post =>
  async (url, body, headers = {}) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    }).catch(() => {
      throw new Error('service injoignable');
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error(`réponse ${response.status}`);
  };

export function channelsFrom(settings: Settings, fetch: Fetch): Notifier[] {
  const post = poster(fetch);
  return PROVIDERS.flatMap((provider) => provider(settings, post) ?? []);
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
