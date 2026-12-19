import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test',
  testMatch: '**/*.spec.mjs',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  workers: 2,
  reporter: 'list',
  use: { ignoreHTTPSErrors: true },
  projects: [
    { name: 'chromium-phone', use: { browserName: 'chromium', viewport: { width: 320, height: 720 }, hasTouch: true } },
    { name: 'chromium-laptop', use: { browserName: 'chromium', viewport: { width: 1366, height: 900 } } },
    { name: 'webkit-phone', use: { browserName: 'webkit', viewport: { width: 320, height: 720 }, hasTouch: true } },
    { name: 'webkit-laptop', use: { browserName: 'webkit', viewport: { width: 1366, height: 900 } } },
  ],
});
