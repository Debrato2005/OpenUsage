import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { calendar, fingerprint, milestones } from '../../desktop/src/stage/calendar';
import { mockIpc } from './explore-fixture';
import { openScene, shownDays } from './navigation';
import { fixClock } from './fixed-inputs';

test('deterministic spokes, measured zero, missing days and ties after a correction', () => {
  const rows = [1, 2, 4, 5, 6].map(n => ({
    startDate: '2026-03-0' + n, tool: 'codex' as const, totalTokens: n === 6 ? '0' : '9007199254740993',
  }));
  const days = calendar('2026-03-01', '2026-03-06', rows);
  expect(days[0]?.total).toBe(9007199254740993n);
  expect(days[2]?.total).toBeNull();
  expect(days[5]?.total).toBe(0n);
  expect(fingerprint(days)).toEqual(fingerprint(calendar('2026-03-01', '2026-03-06', [...rows].reverse())));
  const best = (values: typeof days) => milestones(values).filter(m => m.name === 'Longest run').at(-1);
  expect(best(days)).toMatchObject({ count: 2, date: '2026-03-02', ties: ['2026-03-05'] });
  expect(best(calendar('2026-03-01', '2026-03-06', rows.slice(1)))).toMatchObject({ count: 2, date: '2026-03-05', ties: [] });
});

for (const [theme, width] of [['dark', 1366], ['light', 320]] as const) {
  test('unfold a fingerprint and revisit a record at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fixClock(page);
    await page.addInitScript(mockIpc, { theme });
    await page.goto('/');
    await openScene(page, 'days', 'Fingerprint');
    const day = page.getByRole('combobox', { name: 'Fingerprint day' });
    await expect(day).toBeVisible();
    await expect(page.getByRole('table', { name: 'Usage fingerprint' }).locator('tbody tr')).toHaveCount(30);
    await expect(page.locator('[data-stage=days]')).toHaveAttribute('data-stage-option', 'fingerprint');
    await expect(page.locator('[data-stage=days]')).not.toHaveAttribute('data-stage-squares', '0');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await day.scrollIntoViewIfNeeded();
    if (process.env.ART_OUT) await page.screenshot({ path: process.env.ART_OUT + '/art-' + width + '.png' });
    expect((await new AxeBuilder({ page }).include('.stage').analyze()).violations).toEqual([]);
    await day.selectOption({ index: 2 });
    const date = await day.inputValue();
    await page.getByRole('button', { name: 'Open day', exact: true }).press('Enter');
    await expect(shownDays(page)).toHaveAttribute('data-year-strip', `${date}:${date}`);
    await page.getByRole('button', { name: 'Back to Fingerprint' }).click();
    await expect(day).toHaveValue(date);
    await openScene(page, 'days', 'Records');
    await page.getByLabel('Personal record', { exact: true }).selectOption({ index: 0 });
    await page.getByRole('button', { name: 'Open days', exact: true }).click();
    await page.getByRole('button', { name: 'Back to Records' }).click();
    await expect(page.getByLabel('Personal record', { exact: true })).toBeVisible();
  });
}
