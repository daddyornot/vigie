import { announce } from '../domain/alerts.ts';
import { probeAll } from '../domain/probe.ts';
import { createApp } from '../http/app.ts';
import { channelsFrom } from '../notify/channels.ts';
import { setting, type Settings } from '../notify/notifier.ts';
import { Store } from '../store/store.ts';
import { cloudflareAccess } from './access.ts';
import { d1 } from './d1.ts';

/** Les réglages des notifications ne sont pas listés ici : chaque fournisseur connaît les siens. */
interface Env extends Settings {
  DB: D1Database;
  ACCESS_TEAM?: string;
  ACCESS_AUD?: string;
  OWNER_EMAILS?: string;
}

const send = (url: string, init: RequestInit) => fetch(url, init);

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch(request, env) {
    app ??= createApp({
      store: new Store(d1(env.DB)),
      isOwner: cloudflareAccess({ team: env.ACCESS_TEAM, audience: env.ACCESS_AUD, owners: env.OWNER_EMAILS }),
      now: Date.now,
      channels: channelsFrom(env, send),
    });
    return app.fetch(request);
  },
  async scheduled(event, env) {
    const store = new Store(d1(env.DB));
    await probeAll(store, send, Date.now);
    const at = new Date(event.scheduledTime);
    if (at.getUTCHours() === 3 && at.getUTCMinutes() < 5) await store.tidy(event.scheduledTime);
    const told = await announce(store, channelsFrom(env, send), Date.now());
    // Un service extérieur attend ce signal et prévient s'il manque : Vigie ne peut pas annoncer sa propre panne.
    const heartbeat = setting(env, 'HEARTBEAT_URL');
    if (told && heartbeat)
      await send(heartbeat, { signal: AbortSignal.timeout(8_000) }).catch(() => console.error('Signal de vie non envoyé'));
  },
} satisfies ExportedHandler<Env>;
