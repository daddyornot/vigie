import { describe, expect, it, vi } from 'vitest';
import type { Fetch } from '../src/domain/probe.ts';
import { channelsFrom, deliver } from '../src/notify/channels.ts';
import type { Message, Settings } from '../src/notify/notifier.ts';

const MESSAGE: Message = { title: 'Phare ne répond plus', body: 'Détail.', priority: 'high' };
const NTFY = { NTFY_URL: 'https://ntfy.example/ops', NTFY_TOKEN: 'tk_secret' };
const TELEGRAM = { TELEGRAM_BOT_TOKEN: '123:secret', TELEGRAM_CHAT_ID: '42' };

async function send(settings: Settings, status = 200) {
  const fetch = vi.fn<Fetch>(async () => new Response(null, { status }));
  const deliveries = await deliver(channelsFrom(settings, fetch), MESSAGE);
  const calls = fetch.mock.calls.map(([url, init]) => ({
    url,
    body: JSON.parse(init.body as string) as unknown,
    auth: new Headers(init.headers).get('Authorization'),
  }));
  return { deliveries, calls };
}

describe('canaux de notification', () => {
  it('n’active que les canaux réglés', () => {
    const names = (s: Settings) => channelsFrom(s, fetch).map((c) => c.name);
    expect(names({ DB: {} })).toEqual([]);
    expect(names(TELEGRAM)).toEqual(['Telegram']);
    expect(names({ ...NTFY, ...TELEGRAM })).toEqual(['ntfy', 'Telegram']);
  });

  it('parle à chaque service dans son format', async () => {
    const { calls, deliveries } = await send({ ...NTFY, ...TELEGRAM });
    expect(calls).toEqual([
      {
        url: 'https://ntfy.example',
        body: { topic: 'ops', title: MESSAGE.title, message: MESSAGE.body, priority: 5 },
        auth: 'Bearer tk_secret',
      },
      {
        url: 'https://api.telegram.org/bot123:secret/sendMessage',
        body: { chat_id: '42', text: 'Phare ne répond plus\n\nDétail.', disable_notification: false },
        auth: null,
      },
    ]);
    expect(deliveries.every((d) => d.error === null)).toBe(true);
  });

  it.each([
    ['un réglage oublié', { TELEGRAM_BOT_TOKEN: '123:secret' }, 'réglage TELEGRAM_CHAT_ID manquant'],
    ['une adresse sans https', { NTFY_URL: 'http://ntfy.example/ops' }, 'NTFY_URL doit être de la forme https://serveur/sujet'],
  ])('signale %s sans rien envoyer', async (_, settings, error) => {
    const { deliveries, calls } = await send(settings);
    expect(deliveries[0]!.error).toBe(error);
    expect(calls).toEqual([]);
  });

  it('ne laisse jamais échapper un jeton dans une erreur', async () => {
    const refused = (await send({ ...NTFY, ...TELEGRAM }, 401)).deliveries;
    const down = await deliver(
      channelsFrom({ ...NTFY, ...TELEGRAM }, (url) => Promise.reject(new Error(`échec vers ${url}`))),
      MESSAGE,
    );
    expect(refused.map((d) => d.error)).toEqual(['réponse 401', 'réponse 401']);
    expect(down.map((d) => d.error)).toEqual(['service injoignable', 'service injoignable']);
  });
});
