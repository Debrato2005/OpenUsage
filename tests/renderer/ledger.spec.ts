import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockIpc } from './explore-fixture';
import { atRest } from './navigation';

// Synthetic renderer IPC only. The fixture answers every range from one set of daily model rows.
type Session = { key: string; tool: string; project: string | null; startUtc: string | null; endUtc: string | null; totalTokens: string };
type Usage = { tools: { tool: string; totalTokens: string; inputTokens: string | null; reasoningTokens: string | null }[]; sessions: Session[]; projects: { tool: string; project: string }[]; buckets: { startDate: string }[] };
type Options = { theme?: 'light' | 'dark'; width?: number; height?: number; reduced?: boolean; failRanges?: boolean; many?: boolean };
async function open(page: Page, { theme = 'dark', width = 1538, height = 938, reduced = true, failRanges = false, many = false }: Options = {}) {
  await page.setViewportSize({ width, height });
  if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(mockIpc, { theme, failRanges, many });
  await page.goto('/');
  await expect(page.locator('[data-stage="total"]')).toBeVisible();
  await page.locator('[data-workspace-nav="usage"]').click();
  await page.getByRole('group', { name: 'Source', exact: true }).getByRole('button', { name: 'This device', exact: true }).click();
  await expect(page.locator('[data-ledger]')).toBeVisible();
  if (!failRanges) await expect(page.locator('[data-ledger][data-facts="ready"]')).toBeVisible();
}
const read = (page: Page, args: Record<string, unknown>) => page.evaluate(args => (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: unknown) => Promise<unknown> } } }).__TAURI__.core.invoke('load_local_usage', args), args) as Promise<Usage>;
const ledger = (page: Page) => page.locator('[data-ledger]');
const stage = (page: Page) => page.getByRole('group', { name: 'Session timeline', exact: true });
const caption = (page: Page) => stage(page).locator('.stage-caption');
const rows = (page: Page) => ledger(page).locator('[data-report-table] tbody tr');
const table = (page: Page, name: string) => ledger(page).getByRole('group', { name: 'Table', exact: true }).getByRole('button', { name, exact: true }).click();
const dates = (page: Page, name: string) => ledger(page).getByRole('group', { name: 'Dates', exact: true }).getByRole('button', { name, exact: true }).click();
// Sums a column of exact counts. A cell that is Not available counts for nothing.
const column = async (page: Page, name: string) => {
  const heads = await ledger(page).locator('[data-report-table] thead th').allTextContents(), at = heads.findIndex(h => h.replace(/[↑↓]/, '') === name);
  const cells = await rows(page).evaluateAll((rows, at) => rows.map(row => row.children[at]?.textContent ?? ''), at);
  return cells.reduce((sum, text) => sum + (/^[\d,]+$/.test(text) ? BigInt(text.replaceAll(',', '')) : 0n), 0n);
};
const total = (usage: Usage) => usage.tools.reduce((sum, t) => sum + BigInt(t.totalTokens), 0n);
const exact = new Intl.NumberFormat('en-US');

test('every saved session is one mark on the timeline and one row below it', async ({ page }) => {
  await open(page);
  const usage = await read(page, { days: 30, period: 'day' });
  await expect(rows(page)).toHaveCount(usage.sessions.length);
  await expect(stage(page).locator('[data-stage]')).toHaveAttribute('data-stage-squares', String(usage.sessions.length));
  await expect(caption(page)).toContainText(`${usage.sessions.length} sessions`);
  // A tool that reports no start has a mark and a row, and no invented duration.
  await expect(caption(page)).toContainText(`${usage.sessions.filter(s => s.startUtc === null).length}: start not available`);
  await expect(rows(page).filter({ hasText: 'Codex' }).first()).toContainText('Not available');
  expect(await column(page, 'Tokens')).toBe(usage.sessions.reduce((sum, s) => sum + BigInt(s.totalTokens), 0n));
  // Each project has one lane, and so does the tool that reports no project.
  await expect(stage(page).locator('[data-stage-label^="lane:"]')).toHaveCount(usage.projects.length + 1);
});

test('the keys and the wheel zoom the timeline, and the rows follow it', async ({ page }) => {
  await open(page);
  const all = await rows(page).count();
  await expect(stage(page)).toHaveAttribute('data-ledger-window', 'all');
  await stage(page).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('+');
  await expect(stage(page)).not.toHaveAttribute('data-ledger-window', 'all');
  const zoomed = Number((await caption(page).locator('b').textContent())!);
  expect(zoomed).toBeLessThan(all);
  await expect(rows(page)).toHaveCount(zoomed);
  const at = async () => (await stage(page).getAttribute('data-ledger-window'))!.split(':').map(Number) as [number, number];
  const [from, to] = await at();
  await page.keyboard.press('ArrowLeft');
  const [moved, end] = await at();
  expect(moved).toBeLessThan(from);
  // A pan keeps the length of the window.
  expect(Math.abs(end - moved - (to - from))).toBeLessThanOrEqual(2);
  await page.keyboard.press('0');
  await expect(stage(page)).toHaveAttribute('data-ledger-window', 'all');
  await expect(rows(page)).toHaveCount(all);
  const box = (await stage(page).boundingBox())!;
  await page.mouse.move(box.x + box.width * .6, box.y + box.height * .5);
  await page.mouse.wheel(0, -400);
  await expect(stage(page)).not.toHaveAttribute('data-ledger-window', 'all');
  await ledger(page).getByRole('button', { name: 'Fit', exact: true }).click();
  await expect(stage(page)).toHaveAttribute('data-ledger-window', 'all');
  await expect(rows(page)).toHaveCount(all);
});

test('a drag moves the window with the hand', async ({ page }) => {
  await open(page);
  await stage(page).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('+');
  const before = (await stage(page).getAttribute('data-ledger-window'))!.split(':').map(Number)[0]!;
  const box = (await stage(page).boundingBox())!;
  await page.mouse.move(box.x + box.width * .5, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .7, box.y + 62, { steps: 5 });
  await page.mouse.up();
  const after = (await stage(page).getAttribute('data-ledger-window'))!.split(':').map(Number)[0]!;
  // The hand moves right, so the window moves to earlier time. A drag selects nothing.
  expect(after).toBeLessThan(before);
  await expect(page.locator('[data-entity-dock]')).toHaveCount(0);
});

test('a row opens its session, the keys step through its project, and Escape closes it', async ({ page }) => {
  await open(page);
  const usage = await read(page, { days: 30, period: 'day' }), own = usage.sessions.find(s => s.project !== null)!;
  const row = rows(page).filter({ hasText: exact.format(BigInt(own.totalTokens)) }).first();
  await row.click();
  const dock = ledger(page).locator('[data-entity-dock]');
  await expect(dock).toHaveAttribute('data-entity-dock', `session:${own.tool}:${own.key}`);
  await expect(row).toHaveAttribute('data-pinned', 'true');
  await dock.locator('.entity-dock-value').click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText(exact.format(BigInt(own.totalTokens)));
  await page.keyboard.press('Escape');
  await page.keyboard.press(']');
  await expect(dock).not.toHaveAttribute('data-entity-dock', `session:${own.tool}:${own.key}`);
  await expect(dock).toHaveAttribute('data-entity-dock', /^session:/);
  await page.keyboard.press('Escape');
  await expect(dock).toHaveCount(0);
});

test('a lane pins its project', async ({ page }) => {
  await open(page);
  const usage = await read(page, { days: 30, period: 'day' }), own = usage.projects[0]!;
  await stage(page).locator(`[data-stage-label="lane:project:${own.tool}:${own.project}"]`).click();
  await expect(ledger(page).locator('[data-entity-dock]')).toHaveAttribute('data-entity-dock', `project:${own.tool}:${own.project}`);
});

test('the floor and the filter narrow the marks and the rows together', async ({ page }) => {
  await open(page);
  const all = await rows(page).count(), slider = stage(page).getByRole('slider', { name: 'Smallest session', exact: true });
  await slider.fill('80');
  await expect(stage(page).locator('output')).not.toHaveText('All');
  await expect.poll(() => rows(page).count()).toBeLessThan(all);
  await expect(stage(page).locator('[data-stage]')).toHaveAttribute('data-stage-squares', String(await rows(page).count()));
  await slider.fill('0');
  await expect(rows(page)).toHaveCount(all);
  await ledger(page).getByRole('searchbox').fill('codex');
  const codex = (await read(page, { days: 30, period: 'day' })).sessions.filter(s => s.tool === 'codex').length;
  await expect(rows(page)).toHaveCount(codex);
  await ledger(page).getByRole('searchbox').fill('no such project');
  await expect(rows(page)).toHaveCount(0);
  await expect(stage(page)).toContainText('No saved sessions');
});

test('sessions measure three ways, and the sessions without a value are counted', async ({ page }) => {
  await open(page);
  const show = (name: string) => stage(page).getByRole('group', { name: 'Show as', exact: true }).getByRole('button', { name, exact: true }).click();
  await show('Tokens');
  const all = Number(await caption(page).locator('b').textContent());
  expect(all).toBe(await rows(page).count());
  // Codex reports no start, so its sessions have no duration.
  await show('Duration');
  const timed = Number(await caption(page).locator('b').textContent());
  expect(timed).toBeLessThan(all);
  await expect(caption(page)).toContainText(`${all - timed}: duration not available`);
});

test('each kind of row holds the exact total of the range', async ({ page }) => {
  await open(page);
  const all = total(await read(page, { days: 30, period: 'day' }));
  for (const name of ['Days', 'Weeks', 'Months', 'Models', 'Projects', 'Tools']) {
    await table(page, name);
    await expect(ledger(page).locator(`[data-report-table="${name}"]`)).toBeVisible();
    if (name === 'Projects') continue;
    await expect.poll(() => column(page, 'Tokens'), { message: name }).toBe(all);
  }
});

test('days and tools list each token type, and a type that a tool does not report is not zero', async ({ page }) => {
  await open(page);
  const usage = await read(page, { days: 30, period: 'day' });
  const dates = [...new Set(usage.buckets.map(b => b.startDate))], perDay = await Promise.all(dates.map(date => read(page, { since: date, until: date, period: 'day' })));
  for (const [name, from] of [['Tools', [usage]], ['Days', perDay]] as const) {
    await table(page, name);
    const sum = (type: 'inputTokens' | 'reasoningTokens') => from.flatMap(u => u.tools).reduce((all, t) => all + BigInt(t[type] ?? 0), 0n);
    expect(await column(page, 'Input'), name).toBe(sum('inputTokens'));
    expect(await column(page, 'Reasoning'), name).toBe(sum('reasoningTokens'));
  }
  expect(usage.tools.find(t => t.tool === 'claude')!.reasoningTokens).toBeNull();
  await expect(rows(page).filter({ hasText: 'Claude Code' }).first()).toContainText('Not available');
  await table(page, 'Tools');
  await rows(page).filter({ hasText: 'Codex' }).getByRole('button').click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText('at public API prices, not money paid');
});

test('a failed day read keeps the totals and leaves out the types', async ({ page }) => {
  await open(page, { failRanges: true });
  const all = total(await read(page, { days: 30, period: 'day' }));
  await table(page, 'Days');
  await expect.poll(() => column(page, 'Tokens')).toBe(all);
  await expect(ledger(page).getByRole('button', { name: 'Input', exact: true })).toHaveCount(0);
});

test('a long list draws 200 rows and adds more on request', async ({ page }) => {
  // Rust gives at most 100 sessions of a range. The day reads give the others.
  await open(page, { many: true });
  await dates(page, 'Year');
  const count = async () => Number((await caption(page).locator('b').textContent())!.replaceAll(',', ''));
  await expect.poll(count).toBeGreaterThan(200);
  const usage = await count();
  await expect(ledger(page).locator('[data-local-session]')).toHaveCount(200);
  await ledger(page).locator('[data-report-more]').click();
  await expect(ledger(page).locator('[data-local-session]')).toHaveCount(Math.min(400, usage));
});

for (const [width, height] of [[1538, 938], [1100, 720], [620, 900]] as const) test(`Usage fits one screen at ${width} by ${height}`, async ({ page }) => {
  await open(page, { width, height });
  await rows(page).first().click();
  expect(await page.evaluate(() => [document.scrollingElement!.scrollHeight <= innerHeight, document.scrollingElement!.scrollWidth <= innerWidth])).toEqual([true, true]);
  await expect(ledger(page).locator('[data-entity-dock]')).toBeVisible();
  const boxes = await page.evaluate(() => ['.ledger-stage', '.year-strip', '.ledger-table'].map(s => document.querySelector(`[data-ledger] ${s}`)!.getBoundingClientRect()).map(b => [b.top, b.bottom, b.height]));
  for (const [top, bottom, size] of boxes) { expect(top).toBeGreaterThanOrEqual(0); expect(bottom).toBeLessThanOrEqual(height); expect(size).toBeGreaterThan(40); }
  await page.getByRole('group', { name: 'Source', exact: true }).getByRole('button', { name: 'Provider', exact: true }).click();
  await expect(page.locator('[data-quota-history-run]').first()).toBeVisible();
  expect(await page.evaluate(() => [document.scrollingElement!.scrollHeight <= innerHeight, document.scrollingElement!.scrollWidth <= innerWidth])).toEqual([true, true]);
});

for (const theme of ['light', 'dark'] as const) for (const width of [1280, 360]) test(`Usage has no accessibility violations or side scroll in ${theme} at ${width}`, async ({ page }) => {
  await open(page, { theme, width, height: 850 });
  const audit = async (name: string) => {
    await page.mouse.move(1, 1); await atRest(page);
    expect((await new AxeBuilder({ page }).include('[data-workspace-view="usage"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations, name).toEqual([]);
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1), name).toBe(true);
  };
  for (const name of ['Sessions', 'Days', 'Tools']) { await table(page, name); await audit(name); }
  await page.getByRole('group', { name: 'Source', exact: true }).getByRole('button', { name: 'Provider', exact: true }).click();
  await audit('Provider');
});
