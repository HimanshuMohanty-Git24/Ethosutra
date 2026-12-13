import { defineConfig, devices } from '@playwright/test';
import { chromiumLaunchOptions } from './scripts/browser.mjs';

// End-to-end tests run against the production build served by `vite preview`:
//   npm run build && npm run test:e2e
// Set E2E_BASE_URL to test a server you started yourself (for example the dev server on :5173).
// No browser is downloaded: scripts/browser.mjs finds a local Chromium (or uses ETHOSUTRA_CHROMIUM).
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:4173';
const launchOptions = { ...chromiumLaunchOptions(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 3,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL,
    launchOptions,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, launchOptions } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, launchOptions } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: 'npm run preview', url: baseURL, reuseExistingServer: true, timeout: 60_000 },
});
