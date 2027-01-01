import { expect, test } from '@playwright/test';
import type { State } from '../shared/contract.ts';

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('6 points à régler');
  expect(errors).toEqual([]);
});

test('aucun écran ne déborde en largeur', async ({ page }) => {
  for (const path of [
    '/',
    '/points',
    '/journal',
    '/reglages',
    '/ajouter',
    '/ajouter/details',
    '/applis/smash/bilan',
    '/applis/smash/bilan?mois=2020-01',
    '/applis/smash/metrics',
    '/applis/smash/modifier',
    '/applis/smash/clients?voir=montclair',
    '/applis/smash/link',
    '/applis/smash/reminders',
    '/applis/smash/health?voir=place:espace-d-exploitation',
    '/applis/la-boutique/jobs?voir=reminders',
    '/applis/la-boutique/jobs/regler?voir=reminders',
    '/applis/la-boutique-2/jobs',
    '/applis/mon-serveur/health?voir=script',
    '/applis/mon-serveur/health/regler?voir=check:reboot',
    '/applis/mon-serveur/modifier',
    '/applis/mon-serveur/deploys',
    '/applis/la-boutique-2/health?voir=check:disk',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test('un point urgent ouvre son détail, et le retour ramène à l’accueil', async ({ page }) => {
  await page.getByRole('link', { name: /AS Montclair : formule dépassée/ }).click();
  await expect(page.getByRole('heading', { name: 'AS Montclair' })).toBeVisible();
  await expect(page.getByText('7 sur 6')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('6 points à régler');
});

test('un serveur dit qu’il faut le redémarrer, comment, et donne la commande du script', async ({ page }, info) => {
  await page.goto('/applis/mon-serveur/health?voir=check:reboot');
  const sheet = page.locator('.sheet');
  await expect(sheet).toContainText('libc6, linux-image-amd64');
  await expect(sheet).toContainText('Attendre la sauvegarde de 3 h');
  await page.goto('/applis/mon-serveur/health?voir=script');
  await expect(sheet.locator('code').first()).toContainText('sha256sum -c - && sudo install');
  await expect(sheet.getByRole('link', { name: /ce qui change dans la 1\.1\.0/ })).toHaveAttribute('href', /vigie-script-1\.1\.0$/);

  await page.goto('/applis/mon-serveur/modifier');
  const steps = page.getByLabel('Marche à suivre');
  await steps.fill('Écrire à lea@exemple.fr');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Pas d’adresse e-mail')).toBeVisible();
  const text = `Attendre la sauvegarde de 3 h, ${info.project.name}.`;
  await steps.fill(text);
  await page.getByLabel('Temps laissé pour repartir').selectOption('20');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page).toHaveURL(/mon-serveur\/link/);
  await page.goto('/applis/mon-serveur/modifier');
  await expect(page.getByLabel('Temps laissé pour repartir')).toHaveValue('20');
  await page.goto('/applis/smash/modifier');
  await expect(page.getByLabel('Nom', { exact: true })).toBeVisible();
  await expect(steps).toHaveCount(0);
});

test('un déploiement se règle en suivant les étapes, et le jeton ne se voit qu’une fois', async ({ page }, info) => {
  const name = `Appli ${info.project.name}`;
  await page.goto('/applis/mon-serveur/deploys');
  await expect(page.getByRole('heading', { name: 'Ce qu’il te reste à faire' })).toBeVisible();
  await expect(page.locator('.steps-list')).toContainText('À faire. Il faut la version 1.1.0');
  await expect(page.getByText('6 connexions reconnues')).toBeVisible();
  await page.getByLabel('Nom', { exact: true }).fill('$(rm)');
  await page.getByLabel('Empreinte de la clé SSH').fill('ssh-ed25519 AAAA');
  await page.getByRole('button', { name: 'Créer l’accès' }).click();
  await expect(page.getByText('Seulement des lettres')).toBeVisible();
  await expect(page.getByText('suivi de 43 caractères')).toBeVisible();
  await page.getByLabel('Nom', { exact: true }).fill(name);
  // Une ligne entière de ssh-keygen convient.
  await page.getByLabel('Empreinte de la clé SSH').fill(`256 SHA256:${'z'.repeat(43)} ci (ED25519)`);
  await page.getByRole('button', { name: /À corriger|Créer l’accès/ }).click();
  const token = page.locator('.key code');
  await expect(token).toHaveText(/^vigie_deploy_[0-9a-f]{64}$/);
  await expect(token).toBeInViewport();
  // Les fiches se suivent, sans se couvrir.
  const boxes = await page
    .locator('.link > .panel')
    .evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map((r) => [r.top, r.bottom]));
  for (const [i, [top]] of boxes.entries()) expect(top).toBeGreaterThanOrEqual(boxes[i - 1]?.[1] ?? -Infinity);
  const mine = page.locator('.sheet', { has: page.getByRole('heading', { name, exact: true }) });
  await expect(mine).toContainText('secrets.VIGIE_DEPLOY_TOKEN');
  await expect(mine).toContainText('if: always()');
  await expect(mine).toContainText('mets son jeton et ses deux commandes dans ta CI');
  await expect(mine.locator('app-command')).toHaveCount(2);
  await expect(mine).not.toContainText(await token.innerText());
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await mine.getByRole('button', { name: 'Autre' }).click();
  await expect(mine).toContainText('$DEPLOY_ID');
  await page.reload();
  await expect(mine).toBeVisible();
  await expect(token).toHaveCount(0);
  await mine.getByRole('button', { name: /Révoquer/ }).click();
  await mine.getByRole('dialog').getByRole('button', { name: 'Révoquer l’accès' }).click();
  await expect(mine).toHaveCount(0);
});

test('le menu des applis s’ouvre et se ferme au clavier', async ({ page }) => {
  const button = page.getByRole('button', { name: 'Applis' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#apps-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#apps-menu')).toBeHidden();
  await button.click();
  await page
    .locator('#apps-menu')
    .getByRole('link', { name: /Boutique/ })
    .first()
    .click();
  await expect(page.locator('#apps-menu')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('La Boutique');
});

test('ajoute une appli, la renomme, puis la retire après confirmation', async ({ page }, info) => {
  let name = `Essai ${info.project.name}`;
  await page.getByRole('link', { name: 'Réglages' }).click();
  await page.getByRole('link', { name: 'Ajouter une appli' }).click();
  await page.getByRole('link', { name: 'Tout choisir moi-même' }).click();
  await page.getByLabel('Nom').fill(name);
  await page.getByRole('radio', { name: /ciel/ }).check();
  await page.getByRole('button', { name: 'Ajouter l’appli' }).click();
  await expect(page.locator('.secret')).toHaveText(/^VIGIE_URL=http:\/\/localhost:4200\s+VIGIE_KEY=vigie_[0-9a-f]{64}$/);
  await page.getByRole('link', { name: `Voir ${name}` }).click();
  await page.getByLabel('Rubriques').getByRole('link', { name: 'Rapports' }).click();
  await expect(page.locator('.secret')).toHaveCount(0);
  name = `Renommée ${info.project.name}`;
  await page.getByRole('link', { name: 'Modifier' }).click();
  await expect(page.getByRole('radio', { name: /ciel/ })).toBeChecked();
  await page.getByLabel('Nom').fill(name);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await page.getByRole('button', { name: 'Retirer de Vigie' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await page.getByRole('button', { name: 'Retirer de Vigie' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer de Vigie' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name })).toHaveCount(0);
});

test('coller une adresse suffit pour surveiller une appli', async ({ page }, info) => {
  const site = `site${info.project.name.replace(/\W/g, '').toLowerCase()}`;
  const name = site.charAt(0).toUpperCase() + site.slice(1);
  await page.goto('/ajouter');
  const address = page.getByLabel('Son adresse');
  await address.fill('panne.example');
  await address.press('Enter');
  await expect(page.getByRole('alert')).toContainText('(404)');
  await address.fill(`${site}.example`);
  await address.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${name} est surveillée`);
  await expect(page.getByText(/Certificat valable jusqu’au/)).toBeVisible();
  await page.getByRole('link', { name: `Voir ${name}` }).click();
  await expect(page.getByText('Le site répond').first()).toBeVisible();
  await expect(page.getByText(/^Contrôlée/)).toBeVisible();
  await page.getByLabel('Rubriques').getByRole('link', { name: 'Rapports' }).click();
  await page.getByRole('button', { name: 'Retirer de Vigie' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer de Vigie' }).click();
  await expect(page).toHaveURL('/');
});

test('le bilan du mois s’ouvre depuis l’appli, et s’imprime seul', async ({ page }) => {
  await page.goto('/applis/smash');
  await page.getByRole('link', { name: 'Bilan du mois' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Smash, bilan d/);
  await expect(page.getByRole('heading', { name: 'Disponibilité' })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('navigation', { name: 'Navigation' })).toBeHidden();
  await expect(page.getByRole('button', { name: /Imprimer/ })).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('une autre adresse s’ajoute, se contrôle et devient un lien', async ({ page }, info) => {
  const name = `Liens ${info.project.name}`;
  await page.goto('/ajouter/details');
  await page.getByLabel('Nom', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Ajouter une adresse' }).click();
  await expect(page.getByLabel('Nom de l’adresse')).toHaveValue('Espace d’exploitation');
  await expect(page.getByLabel('Les points à régler y mènent')).toBeChecked();
  await page.getByRole('button', { name: 'Ajouter l’appli' }).click();
  await expect(page.getByLabel('Adresse', { exact: true })).toBeFocused();
  await page.getByLabel('Adresse', { exact: true }).fill('https://essai.example/admin');
  await page.getByRole('button', { name: 'Ajouter une adresse' }).click();
  await page.getByLabel('Nom de l’adresse').nth(1).fill('Aide');
  await page.getByLabel('Adresse', { exact: true }).nth(1).fill('https://essai.example/aide');
  await page.getByLabel('Les points à régler y mènent').nth(1).check();
  await expect(page.getByLabel('Les points à régler y mènent').first()).not.toBeChecked();
  await page.getByRole('button', { name: /Retirer l’adresse Aide/ }).click();
  await page.getByRole('button', { name: /À corriger|Ajouter l’appli/ }).click();
  await page.getByRole('link', { name: `Voir ${name}` }).click();
  await expect(page.getByRole('link', { name: `Espace d’exploitation de ${name}` })).toHaveAttribute('href', 'https://essai.example/admin');
  await page.getByLabel('Rubriques').getByRole('link', { name: 'Rapports' }).click();
  await page.getByRole('button', { name: 'Retirer de Vigie' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer de Vigie' }).click();
  await expect(page).toHaveURL('/');
});

test('un rappel s’ajoute, se modifie, se coche et se retire', async ({ page }, info) => {
  const title = `Vérifier les accès ${info.project.name}`;
  await page.goto('/applis/la-boutique-2/reminders');
  await page.getByLabel('À faire').fill(title);
  await page.getByRole('radio', { name: 'Tous les 6 mois' }).check();
  await page.getByRole('button', { name: 'Ajouter le rappel' }).click();
  const row = page.locator('.reminder', { hasText: title });
  await expect(row).toContainText('Tous les 6 mois');
  await expect(page.getByLabel('À faire')).toHaveValue('');
  await row.getByRole('button', { name: 'Modifier' }).click();
  await expect(page.getByLabel('À faire')).toHaveValue(title);
  await page.getByRole('radio', { name: 'Tous les 3 mois' }).check();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(row).toContainText('Tous les 3 mois');
  await row.getByRole('button', { name: 'C’est fait' }).click();
  await page.getByRole('dialog').getByLabel('Une précision').fill('Rien à signaler');
  await page.getByRole('dialog').getByRole('button', { name: 'C’est fait' }).click();
  await expect(row).toContainText('Fait le');
  // Retiré pendant qu'on le modifie : le formulaire ne reste pas sur un rappel disparu.
  await row.getByRole('button', { name: 'Modifier' }).click();
  await expect(page.getByRole('heading', { name: 'Modifier le rappel' })).toBeVisible();
  await row.getByRole('button', { name: 'Retirer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer le rappel' }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Ajouter un rappel' })).toBeVisible();
  await expect(page.getByLabel('À faire')).toHaveValue('');
});

test('les mesures gardées se voient, sur la période choisie', async ({ page }) => {
  await page.goto('/applis/smash/metrics');
  await expect(page.getByRole('heading', { name: 'Disque' })).toBeVisible();
  await page.getByRole('button', { name: '1 an' }).click();
  await expect(page.getByRole('button', { name: '1 an' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Fréquentation' })).toBeVisible();
});

test('le thème sombre se choisit et se retient', async ({ page }) => {
  await page.goto('/reglages');
  await page.getByRole('radio', { name: 'Sombre' }).check();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Sombre' })).toBeChecked();
  await expect(page.locator('body')).toHaveCSS('color', 'rgb(251, 243, 247)');
});

test('la recherche s’ouvre au clavier et mène aux réglages d’une appli', async ({ page }) => {
  await page.keyboard.press('/');
  await page.keyboard.type('modifier smash');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Modifier Smash');
});

test('ouvre une appli d’un geste, depuis l’accueil ou la recherche', async ({ page, context }) => {
  // Ces adresses inventées n'existent pas : on leur répond ici.
  await context.route(/https:\/\/.*\.example/, (route) => route.fulfill({ body: 'ok' }));
  const links = page.locator('.card[data-app=smash] app-links a');
  const door = links.filter({ hasText: 'Espace d’exploitation' });
  await expect(door).toBeVisible();
  await expect(door).toHaveAttribute('href', 'https://smash.example/exploitation');
  // Toutes les adresses sont au même endroit, carte fermée ou ouverte, une fois chacune.
  await expect(links).toHaveText([/^Site/, /^Espace d’exploitation/, /^Espace des clubs/]);
  await page.locator('.card[data-app=smash] .card-head').click();
  await expect(links).toHaveCount(3);
  const search = page.getByRole('searchbox', { name: /^Chercher/ });
  await search.fill('exploitation smash');
  const [opened] = await Promise.all([context.waitForEvent('page'), search.press('Enter')]);
  await expect(opened).toHaveURL('https://smash.example/exploitation');
  await opened.close();
  // Le nom seul mène d'abord à l'appli dans Vigie.
  await search.fill('smash');
  await expect(page.locator('.hits a').first()).toHaveAttribute('href', /^\/applis\/smash/);
  await expect(page.locator('.hits')).toContainText('Ouvrir Site');
});

test('les rappels du mois sont sur l’accueil', async ({ page }) => {
  await page
    .getByRole('region', { name: 'À venir' })
    .getByRole('link', { name: /Relire le registre/ })
    .click();
  await expect(page).toHaveURL('/applis/smash/reminders');
});

test('au doigt, la valeur d’une heure reste affichée', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'Écran tactile seulement');
  await page.locator('.card-head').first().click();
  await page.locator('.bars span').nth(12).tap();
  await expect(page.locator('.chart figcaption').first()).toHaveText(/^Vers /);
});

test('annonce ce qui change entre deux actualisations, et l’œil suit', async ({ page }) => {
  const state = async () => (await page.request.get('/api/state')).json() as Promise<State>;
  await expect(page.locator('.eye')).toHaveClass(/points/);
  await expect(page.locator('.news-item')).toHaveCount(0);

  const next = await state();
  for (const a of next.apps) a.points = a.points.filter((p) => p.title !== 'E-mails');
  await page.route('/api/state', (route) => route.fulfill({ json: next }));
  await page.getByRole('button', { name: 'Actualiser' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('5 points à régler');
  await expect(page.locator('.news-item')).toContainText('N’est plus signalé');

  await page.unroute('/api/state');
  await page.route('/api/state', (route) => route.fulfill({ status: 500 }));
  await page.getByRole('button', { name: 'Actualiser' }).click();
  await expect(page.locator('.eye')).toHaveClass(/unsure/);
  await expect(page.locator('.ring.unknown').first()).toBeVisible();
});

test('« Actualiser » demande des nouvelles aux applis, et dit qui est à jour', async ({ page }) => {
  // Des rapports d'il y a deux minutes : sinon ils seraient déjà assez frais.
  let asked = false;
  await page.route('/api/refresh', (route) => ((asked = true), route.fulfill({ status: 204 })));
  await page.route('/api/state', async (route) => {
    const state = (await (await route.fetch()).json()) as State;
    const at = Date.parse(state.now) - (asked ? 0 : 120_000);
    for (const [i, a] of state.apps.filter((x) => x.reportAt).entries())
      a.reportAt = new Date(i === 0 ? at : Date.parse(state.now) - 120_000).toISOString();
    await route.fulfill({ json: state });
  });
  await page.reload();
  const scope = page.locator('.scope');
  await expect(scope).toContainText('Dernier rapport il y a 2 min');
  await page.clock.install();
  await page.getByRole('button', { name: 'Actualiser' }).click();
  await expect(scope).toContainText('Nouvelles demandées à tes applis');
  await page.clock.runFor(48_000);
  await expect(scope).toContainText(/1 appli sur \d+ à jour\. Pas encore de réponse des autres/);
  await page.clock.runFor(15_000);
  await expect(scope).toContainText('Dernier rapport');
});

test('une carte repliée n’est plus atteignable au clavier', async ({ page }) => {
  const card = page.locator('.card').first();
  await expect(card.locator('.rubric').first()).toBeHidden();
  await card.locator('.card-head').click();
  await expect(card.locator('.rubric').first()).toBeVisible();
  await card.locator('.card-head').click();
  await expect(card.locator('.rubric').first()).toBeHidden();
  await expect(card.locator('.fold')).toHaveAttribute('inert', '');
});

test('ouvrir une carte ne déplace ni son titre ni ses voisines sur le côté', async ({ page }) => {
  const heads = page.locator('.card .card-top');
  await expect(heads.first()).toBeVisible();
  const places = () => heads.evaluateAll((all) => all.map((e) => [e.getBoundingClientRect().left, e.clientWidth, e.clientHeight]));
  const before = await places();
  expect(new Set(before.map(([left]) => left)).size).toBe(1);
  await page.locator('.card-head').first().click();
  await expect(page.locator('.card').first().locator('.rubric').first()).toBeVisible();
  expect(await places()).toEqual(before);
});

test('un essai de notification montre l’envoi, puis la réussite ou l’échec', async ({ page }) => {
  await page.goto('/reglages');
  const button = page.locator('app-notification-panel app-action-button').first();
  let error: string | null = null;
  await page.route('/api/notifications/test', async (route) => {
    await new Promise((done) => setTimeout(done, 300));
    await route.fulfill({ json: [{ channel: 'ntfy', error }] });
  });
  await button.click();
  await expect(button).toHaveClass(/busy/);
  await expect(button.getByRole('button')).toHaveAccessibleName('Essai envoyé');
  await expect(button.getByRole('button')).toHaveAccessibleName('Envoyer un essai');
  error = 'réponse 401';
  await button.click();
  await expect(button.getByRole('button')).toHaveAccessibleName('Échec');
  await expect(page.getByText('ntfy : réponse 401')).toBeVisible();
});

test('un formulaire incomplet ramène au champ à corriger', async ({ page }) => {
  await page.goto('/ajouter/details');
  await page.getByRole('button', { name: 'Ajouter l’appli' }).click();
  await expect(page.getByLabel('Nom')).toBeFocused();
  await expect(page.getByRole('button', { name: 'À corriger' })).toBeVisible();
});

test('des clics rapides pendant les passages ne laissent rien en suspens', async ({ page }) => {
  const crashes: string[] = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  const nav = page.getByRole('navigation', { name: 'Navigation' });
  await page.getByRole('link', { name: /AS Montclair : formule dépassée/ }).click();
  await nav.getByRole('link', { name: 'Journal' }).click();
  await nav.getByRole('link', { name: 'Réglages' }).click();
  await nav.getByRole('link', { name: 'Journal' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Journal');
  const leftovers = () => page.evaluate(() => document.querySelectorAll('[style*="view-transition-name"], html[data-move]').length);
  await expect.poll(leftovers).toBe(0);
  await page.goBack();
  await page.goBack();
  await expect.poll(leftovers).toBe(0);
  expect(crashes).toEqual([]);
});

test('des onglets et des fiches enchaînés ne pâlissent jamais et ne superposent pas deux images', async ({ page }) => {
  await page.goto('/applis/la-boutique/health');
  await expect(page.locator('.row').first()).toBeVisible();
  // À chaque image : aucun passage photographié en cours, et un contenu toujours plein.
  await page.evaluate(() => {
    const seen = ((window as unknown as { seen: string[] }).seen = []) as string[];
    const look = () => {
      for (const a of document.getAnimations()) {
        const pseudo = a.effect instanceof KeyframeEffect ? a.effect.pseudoElement : null;
        if (pseudo?.startsWith('::view-transition')) seen.push(pseudo);
      }
      const pane = document.querySelector('.pane');
      if (!pane || getComputedStyle(pane).opacity !== '1') seen.push('contenu absent ou pâle');
      requestAnimationFrame(look);
    };
    look();
  });
  const click = async (selector: string, at: number) => {
    await page
      .locator(selector)
      .nth(at)
      .evaluate((e: HTMLElement) => {
        e.click();
      });
    await page.waitForTimeout(100);
  };
  for (const at of [0, 1, 2]) await click('.row', at);
  for (const at of [0, 1, 2]) await click('nav.tabs .tab', at);
  await expect(page.locator('nav.tabs .tab').nth(2)).toHaveClass(/on/);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
});

test('d’un écran du menu à l’autre, rien ne se superpose et rien ne saute', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Navigation' });
  // Une première visite : ensuite, tout est déjà connu.
  await nav.getByRole('link', { name: 'Réglages' }).click();
  await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
  await nav.getByRole('link', { name: 'Journal' }).click();
  await expect(page.locator('.day h2').first()).toBeVisible();
  await page.evaluate(() => {
    const seen = ((window as unknown as { seen: string[] }).seen = []) as string[];
    const look = () => {
      for (const a of document.getAnimations()) {
        const pseudo = a.effect instanceof KeyframeEffect ? a.effect.pseudoElement : null;
        if (pseudo?.startsWith('::view-transition')) seen.push(pseudo);
      }
      const title = document.querySelector('h1')?.textContent;
      if (title === 'Réglages' && !document.querySelector('#notifications-title')) seen.push('réglages incomplets');
      if (title === 'Journal' && !document.querySelector('.day h2')) seen.push('journal vide');
      requestAnimationFrame(look);
    };
    look();
  });
  for (const name of ['Réglages', 'Journal', 'Réglages']) {
    await nav.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await page.waitForTimeout(350);
  }
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
});

test('avec les mouvements réduits, les écrans changent sans passage', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('link', { name: /AS Montclair : formule dépassée/ }).click();
  await expect(page.getByRole('heading', { name: 'AS Montclair' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset['move'])).toBeUndefined();
});

test('Telegram se règle avec son jeton et un appui sur « Démarrer »', async ({ page }) => {
  await page.goto('/reglages');
  await page.getByRole('button', { name: 'Régler Telegram' }).click();
  const token = page.getByLabel('Jeton du robot');
  await token.fill('123');
  await page.getByRole('button', { name: 'Brancher' }).click();
  await expect(page.getByRole('alert')).toContainText('incomplet');
  await token.fill(`123456:${'A'.repeat(35)}`);
  await expect(page.getByRole('button', { name: 'Brancher' })).toBeVisible();
  await page.getByRole('button', { name: 'Brancher' }).click();
  await expect(page.getByRole('link', { name: /Ouvrir mon robot/ })).toHaveAttribute('href', /^https:\/\/t\.me\/vigie_demo_bot\?start=/);
  await expect(page.getByText(/Vigie te prévient sur .*Telegram/)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Changer Telegram' }).click();
  await expect(token).toHaveValue('');
  await page.locator('.channel').first().getByRole('button', { name: 'Retirer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer' }).click();
  await expect(page.getByRole('button', { name: 'Régler Telegram' })).toBeVisible();
});

test('le retour arrière retrouve la page où elle était, sans la recharger', async ({ page }) => {
  await page.goto('/journal');
  await expect(page.locator('.day h2').first()).toBeVisible();
  await page.evaluate(() => {
    window.scrollTo(0, 200);
  });
  const top = await page.evaluate(() => window.scrollY);
  expect(top).toBeGreaterThan(0);
  // Sans passer par la souris de Playwright, qui remonterait la page pour atteindre le menu.
  const settings = page.getByRole('navigation', { name: 'Navigation' }).getByRole('link', { name: 'Réglages' });
  await settings.evaluate((link: HTMLElement) => {
    link.click();
  });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Réglages');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  // Sans réponse du serveur, seul ce qui a été gardé peut s'afficher.
  await page.route('/api/journal', () => new Promise(() => undefined));
  await page.goBack();
  await expect(page.locator('.day h2').first()).toBeVisible();
  await expect(page.locator('.ghost')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top);
});

test('le staging se range à part et mène à la même page en production', async ({ page }) => {
  const card = page.getByRole('region', { name: 'Staging' }).locator('.card');
  await expect(card).toHaveCount(1);
  await page.goto('/applis/la-boutique-2/features');
  await page.getByRole('link', { name: 'Voir en production' }).click();
  await expect(page).toHaveURL('/applis/la-boutique/features');
  await expect(page.getByRole('link', { name: 'Voir en staging' })).toBeVisible();
});

test('une longue liste de tâches se range par rythme et se filtre', async ({ page }) => {
  await page.goto('/applis/la-boutique/jobs');
  await expect(page.locator('.group').first()).toContainText('À régler');
  await expect(page.getByRole('heading', { name: 'Plusieurs fois par heure' })).toBeVisible();
  const filter = page.getByRole('searchbox', { name: 'Filtrer la liste' });
  await filter.fill('comptable');
  await expect(page.locator('.row')).toHaveCount(2);
  await filter.fill('zzz');
  await expect(page.getByText('Rien ne correspond.')).toBeVisible();
  await page.getByLabel('Rubriques').getByRole('link', { name: 'Santé' }).click();
  await expect(page.locator('.row').first()).toBeVisible();
});

test('un groupe de tâches se replie, se retient, et s’ouvre quand on y cherche', async ({ page }) => {
  await page.goto('/applis/la-boutique/jobs');
  const head = page.getByRole('button', { name: /^Chaque jour/ });
  const row = page.locator('.row', { hasText: 'Export comptable' });
  await expect(row).toBeVisible();
  await head.click();
  await expect(row).toBeHidden();
  await page.reload();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await expect(row).toBeHidden();
  // Ce qui est à régler ne se cache pas.
  await expect(page.locator('.group.bad')).toBeVisible();
  await expect(page.locator('.group.bad button')).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Filtrer la liste' }).fill('export');
  await expect(row).toBeVisible();
  const key = (await row.getAttribute('data-key')) ?? '';
  // Arriver droit sur une tâche ouvre son groupe.
  await page.goto(`/applis/la-boutique/jobs?voir=${key}`);
  await page.getByRole('link', { name: 'Fermer' }).click();
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  await expect(row).toBeVisible();
});

test('un guide mène du problème à la note gardée pour la prochaine fois', async ({ page }) => {
  await page.goto('/applis/la-boutique/jobs?voir=reminders');
  await page.getByRole('link', { name: 'Comprendre et régler' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rappels de rendez-vous');
  await expect(page.locator('.clues > li > span').filter({ hasText: 'La messagerie refusait' })).toBeVisible();
  await expect(page.getByText('Vu par Vigie. Le passage d’avant avait réussi.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Peut-on la relancer sans risque ?' })).toBeVisible();
  await page.getByRole('button', { name: 'Oui', exact: true }).click();
  await expect(page.getByText('Relance-la maintenant')).toBeVisible();
  await page.getByRole('button', { name: 'Changer la réponse : Peut-on la relancer sans risque ?' }).click();
  await page.getByRole('button', { name: 'Non', exact: true }).click();
  await expect(page.getByText('Attends son prochain passage')).toBeVisible();

  const text = `Relancée le soir, projet ${test.info().project.name}`;
  await page.getByLabel('Ce qui a marché').fill(text);
  await page.getByRole('button', { name: 'Garder la note' }).click();
  await expect(page.locator('.clues > li > span').filter({ hasText: text })).toBeVisible();
  await page.getByRole('button', { name: `Retirer la note : ${text}` }).click();
  await expect(page.locator('.clues > li > span').filter({ hasText: text })).toBeHidden();
});
