import { serve } from '@hono/node-server';
import { newKey } from '../domain/keys.ts';
import { demoCertificate, demoNet } from '../demo/net.ts';
import { seed } from '../demo/data.ts';
import { createApp } from '../http/app.ts';
import { NotificationCenter } from '../notify/center.ts';
import type { Notifier } from '../notify/notifier.ts';
import { Store } from '../store/store.ts';
import { sqlite } from './sqlite.ts';

// Démonstration sur ce poste seulement : aucune connexion demandée, données inventées, base en mémoire.
const store = new Store(sqlite());
const tick = await seed(store, Date.now());
setInterval(() => void tick(Date.now()), 5 * 60_000);

const channel: Notifier = { name: 'la console', send: async (m) => console.log(`[notification] ${m.title}\n${m.body}`) };

const fetch = demoNet();
const notifications = new NotificationCenter({
  store,
  now: Date.now,
  fetch,
  env: { SETTINGS_KEY: newKey().replace('vigie_', '') },
  extra: [channel],
});

const port = Number(process.env['PORT'] ?? 8788);
serve(
  {
    fetch: createApp({ store, isOwner: async () => true, now: Date.now, notifications, fetch, certificate: demoCertificate }).fetch,
    port,
    hostname: '127.0.0.1',
  },
  () => console.log(`Démonstration : http://127.0.0.1:${port}/api/state`),
);
