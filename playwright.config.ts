import { defineConfig, devices } from '@playwright/test';

// PLAYWRIGHT_CHROMIUM : chemin d'un Chromium déjà installé, sinon celui de Playwright.
const executablePath = process.env['PLAYWRIGHT_CHROMIUM'];

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  use: {
    baseURL: 'http://localhost:4200',
    locale: 'fr-FR',
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    { name: 'ordinateur', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } },
    { name: 'téléphone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: 'pnpm dev', url: 'http://localhost:4200/api/state', reuseExistingServer: !process.env['CI'], timeout: 90_000 },
});
