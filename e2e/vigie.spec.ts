import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('4 points à régler');
  expect(errors).toEqual([]);
});

test('aucun écran ne déborde en largeur', async ({ page }) => {
  for (const path of [
    '/',
    '/points',
    '/journal',
    '/reglages',
    '/ajouter',
    '/applis/smash/metrics',
    '/applis/smash/modifier',
    '/applis/smash/clients?voir=montclair',
    '/applis/smash/link',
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
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('4 points à régler');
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
    .click();
  await expect(page.locator('#apps-menu')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('La Boutique');
});

test('ajoute une appli, la renomme, puis la retire après confirmation', async ({ page }, info) => {
  let name = `Essai ${info.project.name}`;
  await page.getByRole('link', { name: 'Réglages' }).click();
  await page.getByRole('link', { name: 'Ajouter une appli' }).click();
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
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(27, 15, 23)');
});

test('la recherche s’ouvre au clavier et mène aux réglages d’une appli', async ({ page }) => {
  await page.keyboard.press('/');
  await page.keyboard.type('modifier smash');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Modifier Smash');
});

test('au doigt, la valeur d’une heure reste affichée', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'Écran tactile seulement');
  await page.locator('.bars span').nth(12).tap();
  await expect(page.locator('.chart figcaption').first()).toHaveText(/^Vers /);
});
