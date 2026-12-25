import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import scanner from '../../packaging/ccusage-build.json' with { type: 'json' };
import { openMachine } from './machine-fixture';
import { navigate } from './navigation';

test('AT-136 Versions identifies this commit, patched scanner and running schema', async ({ page }) => {
  const commit = process.env.OPENUSAGE_ACCEPTANCE_COMMIT ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  await openMachine(page, { width: 360 });
  await navigate(page, 'settings', 'privacy');
  const versions = page.locator('[data-settings-pane="privacy"] dt').filter({ hasText: 'Versions' });
  await expect(versions).toBeVisible();
  await expect.soft(versions).toContainText(scanner.version);
  const shown = /\b[0-9a-f]{7,40}\b/i.exec(await versions.innerText())?.[0];
  expect.soft(shown && commit.startsWith(shown)).toBe(true);
  const { schemaVersion } = await page.evaluate(() => window.__TAURI__!.core.invoke<{ schemaVersion: number }>('bootstrap'));
  await expect(versions).toContainText(new RegExp(String.raw`schema(?: version)?\s*:?\s*${schemaVersion}\b`, 'i'));
});
