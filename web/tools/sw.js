/* Installe Vigie sur l'appareil, la tient à jour et montre ses notifications.
 * FILES et VERSION sont remplis à chaque construction : un seul fichier qui change donne une nouvelle version. */
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `vigie-${VERSION}`;

/** Une page de connexion ou une page d'accueil renvoyée à la place d'un fichier ne doit jamais être gardée. */
async function keep(cache, path) {
  const response = await fetch(path, path === '/' ? { cache: 'reload' } : {});
  const page = (response.headers.get('Content-Type') ?? '').includes('text/html');
  if (!response.ok || response.redirected || page !== (path === '/')) throw new Error('Version incomplète');
  await cache.put(path, response);
}

// Tout ou rien : une version à moitié téléchargée est abandonnée, puis retentée.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(FILES.map((path) => keep(cache, path)))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith('vigie-') && n !== CACHE).map((n) => caches.delete(n)))),
  );
});

// L'écran choisit le moment : rien ne change sous les doigts.
self.addEventListener('message', (event) => {
  if (event.data === 'apply') event.waitUntil(self.skipWaiting());
});

/**
 * Les données ne sont jamais gardées : Vigie ne montre pas un état ancien comme s'il était frais.
 * Une page vient d'abord du réseau, pour que la connexion expirée mène bien à la page de connexion.
 */
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || /^\/(?:api|ingest|cdn-cgi)\//.test(url.pathname)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.match('/')) ?? Response.error()));
  } else if (url.pathname !== '/' && FILES.includes(url.pathname)) {
    // Sauf « / » : c'est en la relisant que l'écran sait s'il est à jour.
    event.respondWith(caches.match(url.pathname).then((found) => found ?? fetch(request)));
  }
});

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // Un message illisible se montre quand même : il s'est passé quelque chose.
  }
  event.waitUntil(
    self.registration.showNotification(message.title ?? 'Vigie', {
      body: message.body ?? 'Ouvre Vigie pour voir ce qui se passe.',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      lang: 'fr',
      silent: message.priority === 'low',
      requireInteraction: message.priority === 'high',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(([open]) => (open ? open.focus() : self.clients.openWindow('/'))));
});
