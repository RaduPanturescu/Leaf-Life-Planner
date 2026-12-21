import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 60000,
  use: {
    actionTimeout: 8500,
    baseURL: 'http://127.0.0.1:5196',
    browserName: 'chromium',
    launchOptions: { executablePath: process.env.LEAF_BROWSER }
  },
  webServer: {
    command: 'npm run db:test && npm run dev -- --port 5196 --strictPort',
    url: 'http://127.0.0.1:5196/icon.svg',
    env: { LEAF_E2E: '1', LEAF_DEV_EMAIL: 'admin@example.test' },
    timeout: 120000
  }
});
