import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockIpc } from './explore-fixture';
import { openScene } from './navigation';

// Synthetic renderer IPC only. The fixture answers every range from one set of daily model rows.
type Call = { command: string; args: { since?: string; until?: string; days?: number; period?: string } };
type Usage = { tools: { tool: string; totalTokens: string }[]; models: { tool: string; model: string; totalTokens: string }[]; sessions: unknown[] };
async function open(page: Page, { theme = 'dark', failRanges = false, width = 1280 }: { theme?: 'light' | 'dark'; failRanges?: boolean; width?: number } = {}) {
  await page.setViewportSize({ width, height: 850 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(mockIpc, { theme, failRanges });
  await page.goto('/');
  await expect(page.locator('[data-scene="total"]')).toBeVisible();
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as { exploreCalls: Call[] }).exploreCalls);
const read = (page: Page, args: Record<string, unknown>) => page.evaluate(args => (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: unknown) => Promise<unknown> } } }).__TAURI__.core.invoke('load_local_usage', args), args) as Promise<Usage>;
async function device(page: Page) {
  await page.locator('[data-workspace-nav="usage"]').click();
  await page.getByRole('group', { name: 'Source', exact: true }).getByRole('button', { name: 'This device', exact: true }).click();
  return page.locator('[data-local-usage]');
}
const dock = (page: Page) => page.locator('[data-entity-dock]');
const exact = new Intl.NumberFormat('en-US');
const opus = 'model:claude:claude-opus-5-5';

test('the map shows the exact tokens of each tool for every grouping', async ({ page }) => {
  await open(page);
  await openScene(page, 'map', 'Accounts');
  const usage = await read(page, { days: 30, period: 'day' });
  const map = page.locator('[data-flow-map]');
  for (const [name, mode] of [['Projects', 'project'], ['Token types', 'type'], ['Weekdays', 'weekday'], ['Models', 'model']] as const) {
    await map.getByRole('button', { name, exact: true }).click();
    await expect(page.locator(`[data-flow-map="${mode}"]`)).toBeVisible();
    for (const tool of usage.tools) {
      const cells = await map.locator('table tbody tr').filter({ hasText: tool.tool === 'claude' ? /^Claude Code/ : /^Codex/ }).locator('td:last-child').allTextContents();
      // Every grouping places every token of the tool once.
      expect(cells.reduce((sum, cell) => sum + BigInt(cell.replaceAll(',', '')), 0n), `${mode} ${tool.tool}`).toBe(BigInt(tool.totalTokens));
    }
  }
});

test('a pinned entity dims what it does not touch, and the dock walks its relations', async ({ page }) => {
  await open(page);
  await openScene(page, 'map', 'Accounts');
  await page.locator(`[data-flow-node="${opus}"]`).click();
  await page.mouse.move(2, 2);
  await expect(dock(page)).toHaveAttribute('data-entity-dock', opus);
  await expect(page.locator('[data-flow-node="tool:codex"]')).toHaveAttribute('data-dim', '');
  await expect(page.locator('[data-flow-node="tool:claude"]')).not.toHaveAttribute('data-dim', '');
  await openScene(page, 'days', 'Bars');
  await expect(page.locator('[data-local-tool="codex"]')).toHaveAttribute('data-dim', '');
  // Up the tree, then down to a project, then across to a session of that project.
  await dock(page).getByRole('navigation', { name: 'Path' }).getByRole('button', { name: 'Claude Code' }).click();
  await expect(dock(page)).toHaveAttribute('data-entity-dock', 'tool:claude');
  await dock(page).locator('[data-entity-link="project:claude:openusage"]').click();
  await expect(dock(page)).toHaveAttribute('data-entity-dock', 'project:claude:openusage');
  await dock(page).locator('[data-entity-link^="session:claude:"]').first().click();
  await expect(dock(page)).toHaveAttribute('data-entity-dock', /^session:claude:/);
  // The step keys walk the sessions, and Escape lets the page go.
  const before = await dock(page).getAttribute('data-entity-dock');
  await page.keyboard.press(']');
  await expect(dock(page)).not.toHaveAttribute('data-entity-dock', before!);
  await page.keyboard.press('[');
  await expect(dock(page)).toHaveAttribute('data-entity-dock', before!);
  await page.keyboard.press('Escape');
  await expect(dock(page)).toHaveCount(0);
  await expect(page.locator('[data-local-tool="codex"]')).not.toHaveAttribute('data-dim', '');
});

test('the dock number opens the detail panel with the exact value', async ({ page }) => {
  await open(page);
  await openScene(page, 'map', 'Accounts');
  const model = (await read(page, { days: 30, period: 'day' })).models.find(m => m.model === 'claude-opus-5-5')!;
  await page.locator(`[data-flow-node="${opus}"]`).click();
  await dock(page).locator('.entity-dock-value').click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText(exact.format(BigInt(model.totalTokens)));
  await page.keyboard.press('Escape');
  // The first Escape closes the panel only.
  await expect(page.locator('[data-detail-panel][open]')).toHaveCount(0);
  await expect(dock(page)).toBeVisible();
});

test('models over time read each day from Rust once, and every picture shows the same totals', async ({ page }) => {
  await open(page);
  const river = page.locator('[data-model-river]');
  expect((await calls(page)).some(call => call.command === 'load_local_usage' && call.args.since !== undefined && call.args.since === call.args.until)).toBe(false);
  // The squares of Days read each day, and Models over time takes the same reads.
  await openScene(page, 'days');
  await expect(page.locator('[data-overview]')).toHaveAttribute('data-facts', 'ready');
  await openScene(page, 'days', 'Models');
  await expect(river.locator('[data-model-rank]').first()).toBeVisible();
  const usage = await read(page, { days: 30, period: 'day' });
  const single = (await calls(page)).filter(call => call.command === 'load_local_usage' && call.args.since !== undefined && call.args.since === call.args.until).map(call => call.args.since!);
  expect(new Set(single).size).toBe(single.length);
  // Each named column sums to the exact total of that model in the range.
  const headers = await river.locator('table thead th').allTextContents();
  for (const model of usage.models.filter(m => headers.includes(m.model))) {
    const cells = await river.locator(`table tbody tr td:nth-child(${headers.indexOf(model.model) + 1})`).allTextContents();
    expect(cells.reduce((sum, cell) => sum + (/^[\d,]+$/.test(cell) ? BigInt(cell.replaceAll(',', '')) : 0n), 0n), model.model).toBe(BigInt(model.totalTokens));
  }
  for (const mode of ['share', 'river', 'race', 'bars'] as const) {
    await river.getByRole('group', { name: 'Chart' }).getByRole('button', { name: mode[0]!.toUpperCase() + mode.slice(1), exact: true }).click();
    await expect(page.locator(`[data-model-river="${mode}"]`)).toBeVisible();
  }
  // A day with no saved usage is a gap, never a zero.
  await expect(river.locator('table')).toContainText('No saved usage');
  const last = river.locator('.viz-hits button').last();
  await last.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-viz-tooltip]')).toContainText('Total');
});

test('the race replays the range from its first slice', async ({ page }) => {
  await open(page);
  const river = page.locator('[data-model-river]');
  await openScene(page, 'days', 'Models');
  await river.getByRole('button', { name: 'Race', exact: true }).click();
  const slider = river.getByRole('slider', { name: 'Replay position' });
  await expect(slider).toHaveValue('29');
  const end = await river.locator(`[data-race-row="${opus}"] b`).textContent();
  await slider.fill('0');
  await expect(river.locator(`[data-race-row="${opus}"] b`)).not.toHaveText(end!);
  await river.locator('[data-race-play]').click();
  await expect(river.locator('[data-race-play]')).toHaveText('Pause');
  await expect(slider).toHaveValue('29', { timeout: 15_000 });
  await expect(river.locator('[data-race-play]')).toHaveText('Replay');
  await expect(river.locator(`[data-race-row="${opus}"] b`)).toHaveText(end!);
});

test('a failed model read shows Not available and leaves the other charts', async ({ page }) => {
  await open(page, { failRanges: true });
  const river = page.locator('[data-model-river]');
  await openScene(page, 'days', 'Models');
  await expect(river.getByRole('alert')).toContainText('Not available');
  await openScene(page, 'map', 'Accounts');
  await expect(page.locator('[data-flow-map]')).toBeVisible();
  await openScene(page, 'sessions', 'Sunburst');
  await expect(page.locator('[data-sunburst]')).toBeVisible();
});

test('sessions measure three ways, and the floor fades the small ones', async ({ page }) => {
  await open(page);
  await device(page);
  const field = page.locator('[data-session-field]');
  await field.scrollIntoViewIfNeeded();
  const total = (await read(page, { days: 30, period: 'day' })).sessions.length;
  await expect(field.locator('[data-session-point]')).toHaveCount(total);
  // Codex reports no start, so its sessions have no duration. They are counted, not drawn as zero.
  await field.getByRole('button', { name: 'Duration', exact: true }).click();
  const timed = await field.locator('[data-session-point]').count();
  expect(timed).toBeLessThan(total);
  await expect(field).toContainText(`${total - timed} of ${total}: Not available`);
  await field.getByRole('button', { name: 'Tokens', exact: true }).click();
  await field.getByRole('slider').fill('60');
  await expect(field.locator('output')).not.toContainText('All');
  expect(await field.locator('circle[data-dim]').count()).toBeGreaterThan(0);
  const point = field.locator('[data-session-point]').first();
  await point.focus();
  await page.keyboard.press('Enter');
  await expect(dock(page)).toHaveAttribute('data-entity-dock', /^session:/);
});

test('the sunburst goes one level in and back out', async ({ page }) => {
  await open(page);
  const burst = page.locator('[data-sunburst]');
  await openScene(page, 'sessions', 'Sunburst');
  await burst.locator('.sunburst-list').getByRole('button', { name: /^Claude Code/ }).click();
  await expect(page.locator('[data-sunburst="tool:claude"]')).toBeVisible();
  await expect(dock(page)).toHaveAttribute('data-entity-dock', 'tool:claude');
  await burst.locator('.sunburst-list').getByRole('button', { name: /^openusage/ }).click();
  await expect(page.locator('[data-sunburst="project:claude:openusage"]')).toBeVisible();
  await burst.locator('.sunburst-center').click();
  await expect(page.locator('[data-sunburst="tool:claude"]')).toBeVisible();
  await burst.locator('.sunburst-center').click();
  await expect(page.locator('[data-sunburst="root"]')).toBeVisible();
});

test('the clock marks a tool that reports no hours, and the arrow keys read it', async ({ page }) => {
  await open(page);
  const clock = page.locator('[data-day-clock]');
  await openScene(page, 'week', 'Average');
  await expect(clock.locator('table tbody tr')).toHaveCount(24);
  await expect(clock.locator('.explore-silent')).toContainText('CodexNot available');
  await clock.locator('svg').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-viz-tooltip]')).toContainText('00:00 to 01:00');
});

test('quota history loads only on request, and each step is a saved reading', async ({ page }) => {
  await open(page);
  const lines = page.locator('[data-quota-lines]');
  await openScene(page, 'left', 'Over time');
  const asked = async () => (await calls(page)).filter(call => call.command === 'load_profile_quota_history').length;
  expect(await asked()).toBe(0);
  await lines.getByRole('button', { name: 'Show history', exact: true }).click();
  await expect(lines.locator('.quota-lines-path')).toHaveCount(2);
  expect(await asked()).toBe(6);
  // The missing readings break the line. Two move commands mean two separate pieces.
  expect((await lines.locator('.quota-lines-path').first().getAttribute('d'))!.match(/M/g)!.length).toBeGreaterThan(1);
  await lines.locator('.quota-lines-hit').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-viz-tooltip]')).toContainText('Five-hour left');
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('the reset track lists every window, soonest first', async ({ page }) => {
  await open(page);
  await openScene(page, 'left', 'Over time');
  const rows = page.locator('[data-reset-row]');
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText('Personal Five-hour');
  await expect(rows.first()).toHaveAttribute('data-attention', 'low');
  await rows.first().click();
  await expect(dock(page)).toContainText('Five-hour');
});

test('Find reaches an entity and a view with the keyboard alone', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Control+k');
  const find = page.locator('[data-find][open]');
  await expect(find.getByRole('combobox')).toBeFocused();
  await page.keyboard.type('model opus');
  await expect(find.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(find).toHaveCount(0);
  await expect(dock(page)).toHaveAttribute('data-entity-dock', opus);
  await page.keyboard.press('/');
  await page.keyboard.type('zzzz');
  await expect(page.locator('[data-find][open]')).toContainText('No match');
  await page.keyboard.press('Escape');
  // Escape closes Find and keeps the pin.
  await expect(page.locator('[data-find][open]')).toHaveCount(0);
  await expect(dock(page)).toBeVisible();
  await page.keyboard.press('/');
  await page.keyboard.type('view sessions');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-scene="sessions"]')).toHaveAttribute('aria-pressed', 'true');
});

test('Usage, This device, has the same explore charts and the dock', async ({ page }) => {
  await open(page);
  const usage = await device(page);
  for (const chart of ['[data-flow-map]', '[data-model-river]', '[data-day-clock]', '[data-session-field]', '[data-sunburst]']) await expect(usage.locator(chart)).toBeVisible();
  await usage.locator('[data-flow-node="tool:codex"]').click();
  await expect(usage.locator('[data-entity-dock]')).toHaveAttribute('data-entity-dock', 'tool:codex');
});

for (const theme of ['light', 'dark'] as const) for (const width of [1280, 360]) {
  test(`the explore charts have no accessibility violations or page scroll in ${theme} at ${width}`, async ({ page }) => {
    await open(page, { theme, width });
    const audit = async (name: string) => {
      await page.mouse.move(1, 1);
      expect((await new AxeBuilder({ page }).include('[data-overview]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations, name).toEqual([]);
      expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1), name).toBe(true);
    };
    for (const [scene, option, ready] of [['days', 'Models', '[data-model-rank]'], ['days', 'Bars', '[data-local-bars]'], ['week', 'Average', '[data-day-clock] svg'], ['year', 'Months', '[data-year-heatmap]'], ['parts', 'Waffle', '[data-token-square]'], ['sessions', 'Sunburst', '[data-sunburst]'], ['sessions', 'Table', 'table'], ['left', 'Over time', '[data-reset-row]'], ['map', 'Accounts', '[data-flow-node]']] as const) {
      await openScene(page, scene, option);
      // A chart with many reads waits until it is in view.
      await page.locator('.stage-panel > *').last().evaluate(node => (node.lastElementChild ?? node).scrollIntoView({ block: 'end' }));
      await expect(page.locator('.stage-panel').locator(ready).first()).toBeVisible();
      await audit(`${scene}, ${option}`);
    }
    await page.locator('[data-flow-node="tool:claude"]').click();
    await expect(dock(page)).toBeVisible();
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1)).toBe(true);
    // A dimmed mark steps back on purpose while an entity is pinned. Axe reads the page at rest and the dock on its own.
    expect((await new AxeBuilder({ page }).include('[data-entity-dock]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
    await page.locator('[data-entity-unpin]').click();
  });
}
