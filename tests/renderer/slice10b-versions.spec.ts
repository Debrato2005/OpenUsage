import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import manifest from '../../package.json' with { type: 'json' };
import scanner from '../../packaging/ccusage-build.json' with { type: 'json' };
import { mockIpc } from './explore-fixture';
import { fixClock } from './fixed-inputs';
import { navigate } from './navigation';

for (const schemaVersion of [27, 41]) test(`AT-136 Versions identifies the app, commit, patched scanner and schema ${schemaVersion}`, async ({ page }) => {
  const commit = process.env.OPENUSAGE_ACCEPTANCE_COMMIT || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  await page.setViewportSize({ width: 360, height: 850 });
  await fixClock(page);
  await page.addInitScript(mockIpc, { theme: 'dark' });
  await page.addInitScript(schemaVersion => {
    const core = window.__TAURI__!.core, invoke = core.invoke;
    core.invoke = async <T,>(command: string, args?: Record<string, unknown>) => {
      const reply = await invoke<T>(command, args);
      return command === 'bootstrap' ? { ...reply, schemaVersion } : reply;
    };
  }, schemaVersion);
  await page.goto('/');
  await navigate(page, 'settings', 'privacy');
  const versions = page.locator('[data-settings-pane="privacy"] dl > div').filter({ has: page.locator('dt').filter({ hasText: 'Versions' }) });
  await expect(versions).toBeVisible();
  await expect.soft(versions).toContainText(manifest.version);
  await expect.soft(versions).toContainText(scanner.version);
  const hashes = (await versions.innerText()).match(/\b[0-9a-f]{7,40}\b/gi) ?? [];
  expect.soft(hashes.some(hash => commit.toLowerCase().startsWith(hash.toLowerCase()))).toBe(true);
  await expect(versions).toContainText(new RegExp(String.raw`schema(?: version)?\s*:?\s*${schemaVersion}\b`, 'i'));
});
