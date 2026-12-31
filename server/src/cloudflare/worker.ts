import { announce } from '../domain/alerts.ts';
import { certificateReader } from '../domain/certificate.ts';
import { probeAll, readCertificates } from '../domain/probe.ts';
import { readRelease } from '../domain/release.ts';
import { createApp } from '../http/app.ts';
import { NotificationCenter } from '../notify/center.ts';
import type { Settings } from '../notify/notifier.ts';
import { Store } from '../store/store.ts';
import { cloudflareAccess } from './access.ts';
import { d1 } from './d1.ts';
import { dial } from './dial.ts';

/** Les réglages des notifications ne sont pas listés ici : chaque fournisseur connaît les siens. */
interface Env extends Settings {
  DB: D1Database;
  ACCESS_TEAM?: string;
  ACCESS_AUD?: string;
  OWNER_EMAILS?: string;
}

const send = (url: string, init: RequestInit) => fetch(url, init);
const certificate = certificateReader(dial);

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch(request, env) {
    const store = new Store(d1(env.DB));
    app ??= createApp({
      store,
      isOwner: cloudflareAccess({ team: env.ACCESS_TEAM, audience: env.ACCESS_AUD, owners: env.OWNER_EMAILS }),
      now: Date.now,
      notifications: new NotificationCenter({ store, now: Date.now, fetch: send, env }),
      fetch: send,
      certificate,
    });
    return app.fetch(request);
  },
  async scheduled(event, env) {
    const store = new Store(d1(env.DB));
    const notifications = new NotificationCenter({ store, now: Date.now, fetch: send, env });
    await Promise.all([
      probeAll(store, send, Date.now),
      readCertificates(store, certificate, Date.now),
      readRelease(store, send, Date.now()),
    ]);
    const at = new Date(event.scheduledTime);
    if (at.getUTCHours() === 3 && at.getUTCMinutes() < 5) await store.tidy(event.scheduledTime);
    const told = await announce(store, await notifications.channels(), Date.now());
    if (told) await notifications.beat();
  },
} satisfies ExportedHandler<Env>;
