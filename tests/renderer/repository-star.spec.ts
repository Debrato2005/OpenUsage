import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockIpc } from './explore-fixture';
import { fixClock } from './fixed-inputs';

const calls = (page: Page) => page.evaluate(() => (window as unknown as { exploreCalls: { command: string; args: unknown }[] }).exploreCalls
  .filter(call => call.command === 'open_repository_page'));

for (const width of [1366, 760]) {
  test('the workspace offers a GitHub star link that opens only the repository at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fixClock(page);
    await page.addInitScript(mockIpc, { theme: 'dark' });
    await page.addInitScript(() => {
      const core = (window as unknown as { __TAURI__: { core: { invoke: (command: string, args?: unknown) => Promise<unknown> } } }).__TAURI__.core;
      const invoke = core.invoke;
      core.invoke = async (command, args) => command === 'open_repository_page' ? (invoke(command, args).catch(() => null), null) : invoke(command, args);
    });
    await page.goto('/');
    const header = page.locator('header.workspace-header');
    await expect(header).toBeVisible();
    const star = header.getByRole('button', { name: 'Star OpenUsage on GitHub', exact: true });
    await expect(star).toBeVisible();
    await expect(star).toHaveText('Star on GitHub');
    expect(await calls(page)).toEqual([]);

    await star.focus();
    await expect(star).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => calls(page)).toEqual([{ command: 'open_repository_page', args: {} }]);
    await star.click();
    await expect.poll(() => calls(page).then(list => list.length)).toBe(2);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const audit = await new AxeBuilder({ page }).include('header.workspace-header').analyze();
    expect(audit.violations).toEqual([]);
  });
}
