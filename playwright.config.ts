import { defineConfig } from '@playwright/test';

// Renderer checks use synthetic IPC only. Native Tauri acceptance runs separately.
// Two worktrees can test at the same time when each one sets its own port.
const port = Number(process.env.OPENUSAGE_RENDERER_PORT ?? 1420);
export default defineConfig({
  testDir: './tests/renderer',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  workers: 2,
  reporter: 'list',
  // A fixed zone and locale keep dates and number formats the same on every machine.
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'retain-on-failure', timezoneId: 'UTC', locale: 'en-US' },
  projects: [
    { name: 'chromium-renderer', use: { browserName: 'chromium' } },
    { name: 'webkit-renderer', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: `bun run dev --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
