import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { navigate, openScene } from './navigation';
import { localUsage } from './local-usage-fixture';

// Synthetic renderer IPC only. Every load_local_usage call gets the same 30-day fixture.
type Usage = ReturnType<typeof localUsage>;
const ready = { storage: 'ready', theme: 'light', schemaVersion: 10, activeProfiles: 0, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'os_store', storageIssue: null };

async function open(page: Page, usage: Usage, theme: 'light' | 'dark' = 'light') {
  await page.addInitScript(({ boot, usage, theme }) => {
    window.__TAURI__ = { core: { invoke: async <T>(command: string) => {
      if (command === 'load_time_zone') return { timeZone: 'UTC' } as T;
      if (command === 'bootstrap') return { ...boot, theme } as T;
      if (command === 'get_display_scale') return { percent: 100 } as T;
      if (command === 'list_profiles') return { activeProfiles: 0, profiles: [] } as T;
      if (command === 'load_monitoring') return { state: 'stopped', readingRevision: '11111111-1111-4111-8111-111111111111', profiles: [] } as T;
      if (command === 'load_local_logs') return { consentRequired: false, tools: [{ tool: 'claude', detected: true, granted: true }, { tool: 'codex', detected: true, granted: true }], scan: { state: 'idle', lastScanAtUtc: null } } as T;
      if (command === 'load_local_usage') return usage as T;
      if (command.startsWith('load_profile') || command === 'load_activity_dashboard') throw 'provider_unavailable';
      throw new Error(`Unexpected synthetic command ${command}`);
    } } };
  }, { boot: ready, usage, theme });
  await page.goto('/');
  await openScene(page, 'days', 'Bars');
}
const device = (page: Page) => page.locator('[data-local-overview]');
const tooltip = (page: Page) => page.locator('[data-viz-tooltip]:not([hidden])');
const exact = (value: bigint) => value.toLocaleString('en-US');

test('a legend chip turns a tool off in the chart and the tooltip, and one chip stays on', async ({ page }) => {
  await open(page, localUsage());
  const chart = device(page).locator('[data-local-bars]');
  const chips = chart.locator('.local-rank');
  // 2026-11-07 has both tools.
  const column = chart.locator('[data-local-column="2026-11-07"]');
  await column.hover();
  await expect(tooltip(page)).toContainText('Codex');
  await chips.getByRole('button', { name: 'Codex', exact: true }).click();
  await expect(chips.getByRole('button', { name: 'Codex', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await column.hover({ position: { x: 2, y: 40 } });
  await expect(tooltip(page)).toContainText('Claude Code');
  await expect(tooltip(page)).not.toContainText('Codex');
  await expect(chart.locator('svg rect[data-tint="1"]')).toHaveCount(0);
  // The last chip on cannot turn off.
  const claude = chips.getByRole('button', { name: 'Claude Code', exact: true });
  await expect(claude).toBeDisabled();
  await expect(claude).toHaveAttribute('aria-pressed', 'true');
  await chips.getByRole('button', { name: 'Codex', exact: true }).click();
  await expect(claude).toBeEnabled();
});

test('Share mode draws every column with saved usage as 100%', async ({ page }) => {
  await open(page, localUsage());
  const chart = device(page).locator('[data-local-bars]');
  await chart.getByRole('group', { name: 'Values', exact: true }).getByRole('button', { name: 'Share', exact: true }).click();
  await expect(chart).toHaveAttribute('data-local-mode', 'share');
  await expect(chart.locator('[data-local-peak]')).toHaveCount(0);
  const tops = await chart.locator('[data-local-stack]').evaluateAll(stacks => stacks.map(g => {
    const rects = [...g.querySelectorAll('rect')];
    if (!rects.length) return null;
    const svg = g.closest('svg')!, height = svg.viewBox.baseVal.height;
    return { top: Math.min(...rects.map(r => r.y.baseVal.value)), bottom: Math.max(...rects.map(r => r.y.baseVal.value + r.height.baseVal.value)), height };
  }).filter(x => x !== null));
  expect(tops.length).toBe(26);
  // The plot starts 22 units below the top and ends 26 units above the bottom.
  for (const t of tops) { expect(t!.top).toBeCloseTo(22, 1); expect(t!.bottom).toBeGreaterThan(t!.height - 26 - 2); }
});

test('the weekday averages match the fixture with BigInt arithmetic', async ({ page }) => {
  const usage = localUsage();
  await open(page, usage);
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const d = new Date(`${usage.startDate}T00:00:00Z`); d <= new Date(`${usage.endDate}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) counts[(d.getUTCDay() + 6) % 7]! += 1;
  const sums = counts.map(() => ({ claude: 0n, codex: 0n }));
  for (const b of usage.buckets) sums[(new Date(`${b.startDate}T00:00:00Z`).getUTCDay() + 6) % 7]![b.tool] += BigInt(b.totalTokens);
  const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const expected = names.map((name, i) => { const n = BigInt(counts[i]!), s = sums[i]!; return `${name}${exact(s.claude / n)}${exact(s.codex / n)}${exact((s.claude + s.codex) / n)}`; });
  await openScene(page, 'week', 'Average');
  await expect(page.locator('[data-report-weekday-table] tbody tr')).toHaveText(expected);
  await page.locator('[data-report-weekday="Sat"]').click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText(`Average${exact((sums[5]!.claude + sums[5]!.codex) / BigInt(counts[5]!))}`);
});

test('the year heatmap draws an empty day as an outline, and the slider dims lower days', async ({ page }) => {
  await open(page, localUsage());
  await openScene(page, 'year', 'Months');
  const year = page.locator('[data-year-heatmap]');
  // The fixture skips 2026-11-05.
  const empty = year.locator('[data-year-day="2026-11-05"]');
  await expect(empty).toHaveAttribute('data-level', 'none');
  await expect(empty).toHaveAttribute('aria-label', 'Thu, Nov 5, 2026: no saved usage');
  // WebKit does not serialize a live CSSStyleDeclaration, so the test reads the two values it checks.
  const style = await empty.evaluate(node => { const computed = getComputedStyle(node); return { backgroundColor: computed.backgroundColor, boxShadow: computed.boxShadow }; });
  expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(style.boxShadow).not.toBe('none');
  await expect(year.locator('[data-year-day]')).toHaveCount(30);
  await expect(year.locator('[data-year-day][data-dim]')).toHaveCount(0);
  await year.locator('[data-year-threshold]').fill('3');
  const levels = await year.locator('[data-year-day]').evaluateAll(cells => cells.map(c => ({ level: c.getAttribute('data-level'), dim: c.hasAttribute('data-dim') })));
  for (const cell of levels) expect(cell.dim).toBe(cell.level === 'none' || Number(cell.level) < 3);
  expect(levels.some(c => c.dim && c.level !== 'none')).toBe(true);
  expect(levels.some(c => !c.dim)).toBe(true);
  await year.locator('[data-year-day="2026-11-07"]').click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText('Claude Code');
});

test('sorting the Models table by tokens reverses on a second click and sets aria-sort', async ({ page }) => {
  await open(page, localUsage());
  await navigate(page, 'usage');
  const usage = page.locator('[data-local-usage]');
  await usage.getByRole('group', { name: 'Table', exact: true }).getByRole('button', { name: 'Models', exact: true }).click();
  const models = usage.getByRole('region', { name: 'Models', exact: true });
  const header = models.getByRole('columnheader', { name: 'Tokens' });
  const names = () => models.locator('tbody th').allTextContents();
  await expect(header).toHaveAttribute('aria-sort', 'descending');
  const first = await names();
  expect(first.at(-1)).toBe('totally-unknown-model-x');
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  expect(await names()).toEqual([...first].reverse());
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'descending');
  expect(await names()).toEqual(first);
  await models.getByRole('columnheader', { name: 'Model' }).getByRole('button').click();
  await expect(header).not.toHaveAttribute('aria-sort');
  await expect(models.getByRole('columnheader', { name: 'Model' })).toHaveAttribute('aria-sort', 'ascending');
});

for (const theme of ['light', 'dark'] as const) test(`the report charts have no accessibility violations, ${theme}`, async ({ page }) => {
  const usage = localUsage(7);
  usage.startUtc = '2026-11-01T18:30:00.000Z'; usage.endUtc = '2026-11-08T18:30:00.000Z';
  usage.hours = [{ startUtc: '2026-11-07T04:00:00.000Z', tool: 'claude', totalTokens: '125000' }];
  Object.assign(usage, { activeDays: 6, longestStreakDays: 6, busiestDay: { date: '2026-11-07', totalTokens: '6912345' } });
  await open(page, usage, theme);
  await page.getByRole('group', { name: 'Period', exact: true }).getByRole('button', { name: '7 days', exact: true }).click();
  await openScene(page, 'week', 'Average');
  const hours = page.locator('[data-report-hours]');
  await expect(hours.locator('[data-report-hour]')).toHaveCount(168);
  // 04:00 UTC is 9:30 on Saturday in Asia/Kolkata. Codex reports no hours.
  await expect(hours.locator('[data-report-hour="5:9"]')).toHaveAttribute('aria-label', 'Saturday, Nov 7, 9:30 AM: 125,000 tokens');
  await expect(hours.locator('[data-report-no-hours="codex"]')).toHaveText('CodexNot available');
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  await openScene(page, 'days', 'Bars');
  await device(page).getByRole('group', { name: 'Grouping', exact: true }).getByRole('button', { name: 'Hourly', exact: true }).click();
  await expect(device(page).locator('[data-local-bars="hour"] [data-local-column]')).toHaveCount(168);
  await expect(device(page).locator('[data-local-no-hours="codex"]')).toHaveText('CodexNot available');
  await openScene(page, 'year', 'Months');
  await expect(page.locator('[data-report-monthly]')).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});
