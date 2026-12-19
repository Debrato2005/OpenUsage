import { expect, test } from '@playwright/test';
import { mockIpc } from './explore-fixture';
import { navigate } from './navigation';
import manifest from '../../package.json' with { type: 'json' };

const { version } = manifest;

test.use({ timezoneId: 'UTC' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-19T12:00:00Z'));
  await page.addInitScript(mockIpc, { theme: 'light' });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (text: string) => { document.documentElement.dataset.copied = text; },
    } });
  });
  await page.goto('/');
  await navigate(page, 'settings', 'privacy');
});

test('AT-136 Settings identifies the modified scanner and links both source and patches', async ({ page }, info) => {
  const pane = page.locator('[data-settings-pane="privacy"]');
  await pane.screenshot({ path: info.outputPath('versions.png') });
  await expect(pane).toContainText(version);
  await expect(pane).toContainText(/ccusage/i);
  await expect(pane).toContainText(/MIT/);
  await expect(pane).toContainText(/modified|patched/i);
  const links = await pane.getByRole('link').evaluateAll(nodes => nodes.map(link => link.getAttribute('href')));
  expect.soft(links).toEqual(expect.arrayContaining([expect.stringMatching(/github\.com\/ryoppippi\/ccusage\b/i)]));
  expect(links).toEqual(expect.arrayContaining([expect.stringMatching(/patches\/ccusage\b/i)]));
});

test('AT-136 Report a problem copies version information without profile labels or fixture IDs', async ({ page }, info) => {
  const button = page.getByRole('button', { name: 'Report a problem', exact: true });
  await button.click();
  await expect(page.getByRole('button', { name: 'Diagnostics copied' })).toBeVisible();
  const text = await page.locator('html').getAttribute('data-copied');
  expect(text).toContain(version);
  expect(text).not.toMatch(/\b(?:Work|Personal)\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\/home\//i);
  await page.locator('[data-settings-pane="privacy"]').screenshot({ path: info.outputPath('copied.png') });
});
