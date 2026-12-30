import { expect, test, type Page } from '@playwright/test';

test.use({ baseURL: 'http://localhost:4300' });

/** Installée, puis rouverte : à partir de là, c'est l'appli gardée sur l'appareil qui répond. */
async function open(page: Page, path = '/') {
  await page.goto(path);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

const versions = (page: Page) => page.evaluate(() => caches.keys());

async function publish(page: Page, version: string) {
  await page.context().addCookies([{ name: 'version', value: version, url: 'http://localhost:4300' }]);
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
}

test('le navigateur peut l’installer', async ({ page }) => {
  await open(page);
  const session = await page.context().newCDPSession(page);
  const { errors } = await session.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
  // Une fenêtre de navigation privée, comme ici, ne permet jamais l'installation.
  expect(installabilityErrors.map((e) => e.errorId).filter((e) => e !== 'in-incognito')).toEqual([]);
});

test('une nouvelle version se propose, puis remplace l’ancienne', async ({ page }) => {
  await open(page, '/reglages');
  const [before] = await versions(page);
  await publish(page, 'suivante');
  await expect(page.getByText('Une nouvelle version de Vigie est prête.')).toBeVisible();
  expect(await versions(page)).toContain(before);
  await page.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect.poll(() => versions(page).catch(() => [])).toEqual(['vigie-suivante']);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Réglages');
  await expect(page.getByText('Une nouvelle version de Vigie est prête.')).toHaveCount(0);
});

test('ouverte juste après une mise en ligne, elle ne propose rien', async ({ page }) => {
  await open(page, '/reglages');
  await page.context().addCookies([{ name: 'version', value: 'suivante', url: 'http://localhost:4300' }]);
  await page.reload();
  await expect.poll(() => versions(page)).toEqual(['vigie-suivante']);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Réglages');
  await expect(page.getByText('Une nouvelle version de Vigie est prête.')).toHaveCount(0);
});

test('sans réseau, elle s’ouvre et dit qu’elle ne sait pas', async ({ page, context }) => {
  await open(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Impossible de charger tes applis');
  await expect(page.getByText('Tout va bien')).toHaveCount(0);
});

test('une notification reçue s’affiche, même illisible', async ({ page, context }) => {
  await context.grantPermissions(['notifications'], { origin: 'http://localhost:4300' });
  await open(page);
  const session = await context.newCDPSession(page);
  const found = new Promise<string>((done) => {
    session.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const mine = registrations.find((r) => r.scopeURL.startsWith('http://localhost:4300'));
      if (mine) done(mine.registrationId);
    });
  });
  await session.send('ServiceWorker.enable');
  const registrationId = await found;
  // Le navigateur allégé des tests n'affiche rien : on relève ce que Vigie lui demande d'afficher.
  const worker = context.serviceWorkers().find((w) => w.url() === 'http://localhost:4300/sw.js')!;
  await worker.evaluate(() => {
    const scope = globalThis as unknown as { registration: ServiceWorkerRegistration; shown: unknown[] };
    scope.shown = [];
    scope.registration.showNotification = async (title, options) => {
      scope.shown.push([title, options?.body, options?.requireInteraction]);
    };
  });
  for (const data of [JSON.stringify({ title: 'Phare ne répond plus', body: 'Depuis 5 minutes', priority: 'high' }), 'illisible'])
    await session.send('ServiceWorker.deliverPushMessage', { origin: 'http://localhost:4300', registrationId, data });
  await expect
    .poll(() => worker.evaluate(() => (globalThis as unknown as { shown: unknown[] }).shown))
    .toEqual([
      ['Phare ne répond plus', 'Depuis 5 minutes', true],
      ['Vigie', 'Ouvre Vigie pour voir ce qui se passe.', false],
    ]);
});
