import { expect, test, type Page } from '@playwright/test';
import { openMachine, type Scenario } from './machine-fixture';
import { openScene } from './navigation';

// SC-061 part 3: a value that is missing or very small is never written as zero (OU-STATE-002, AT-14). Synthetic IPC only.
const dock = (page: Page) => page.locator('[data-entity-dock]');
const fact = (page: Page, name: string) => dock(page).locator('dt', { hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]');
async function find(page: Page, scenario: Scenario, words: string) {
  await openMachine(page, scenario);
  await expect(page.locator('[data-overview-strip="tokens"]')).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.locator('[data-find][open]').getByRole('combobox').fill(words);
  await page.keyboard.press('Enter');
  await expect(dock(page)).toBeVisible();
}

test.describe('Models', () => {
  test('a model without a count has no value, no share and no place', async ({ page }) => {
    await find(page, { gaps: true }, 'model unmeasured');
    await expect(dock(page).locator('.entity-dock-value')).toContainText('Not available');
    for (const name of ['Estimated value', 'Per million tokens', 'Rank']) await expect(fact(page, name), name).toHaveText('Not available');
    expect(await dock(page).innerText()).not.toMatch(/\$0|(^|\s)0(\s|%|$)/);
    await dock(page).locator('.entity-dock-value').click();
    const detail = page.locator('[data-detail-panel][open]');
    await expect(detail).toContainText('Not available');
    expect(await detail.innerText()).not.toMatch(/\$0|(^|\s)0(\s|%|$)/);
  });

  const largest = 'model claude-opus';
  test('a model without a price says Not available', async ({ page }) => {
    await find(page, { pages: { price: null } }, largest);
    await expect(fact(page, 'Estimated value')).toHaveText('Not available');
    await expect(fact(page, 'Per million tokens')).toHaveText('Not available');
  });

  test('an estimate below one cent is not written as $0.00, and its details keep every digit', async ({ page }) => {
    await find(page, { pages: { price: '4200' } }, largest);
    await expect(fact(page, 'Estimated value')).toHaveText('<$0.01');
    await dock(page).locator('.entity-dock-value').click();
    await expect(page.locator('[data-detail-panel][open]')).toContainText('$0.0042');
  });

  test('a measured zero stays a zero', async ({ page }) => {
    await find(page, { pages: { price: '0' } }, largest);
    await expect(fact(page, 'Estimated value')).toHaveText('$0.00');
  });
});

test.describe('Planner and review', () => {
  test('a limit without a reserve says Not available where a margin would be', async ({ page }) => {
    await openMachine(page, { workbench: true, gaps: true });
    await openScene(page, 'left', 'Plan');
    const rules = page.locator('.quota-rule');
    await expect(rules.first()).toBeVisible();
    for (const rule of await rules.all()) {
      await expect(rule.locator('.margin strong')).toHaveText(/^(—|Not available)$/);
      await expect(rule.locator('.margin')).toContainText('No margin');
      await expect(rule.locator('[data-reserve]')).toHaveCount(0);
      expect(await rule.innerText()).not.toMatch(/(^|\s)[+-]?0\s?(%|$)|above 0%|null|undefined|NaN/m);
      await expect(rule.getByRole('spinbutton')).toHaveValue('');
    }
  });

  test('an account without a measured limit shows no plan made of zeros', async ({ page }) => {
    await openMachine(page, { readings: false });
    await openScene(page, 'left');
    expect(await page.locator('[data-overview]').innerText()).not.toMatch(/(^|\s)0\s?% left/);
  });
});
