import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountIds, commands, openMachine } from './machine-fixture';
import { audit, focusRing, helperText, moving, outside } from './machine-checks';
import { navigate, openAccount, selectedCard } from './navigation';

async function shortFacts(cells: Locator, count: number) {
  await expect(cells).toHaveCount(count);
  for (const cell of await cells.all()) {
    const lines = (await cell.innerText()).split(/\n+/).map(line => line.trim()).filter(Boolean);
    expect(lines.length, lines.join(' | ')).toBeLessThanOrEqual(3);
    expect(lines.every(line => line.length <= 48), lines.join(' | ')).toBe(true);
    await expect(cell.locator('dt')).toHaveText(/\S/);
    await expect(cell.locator('dd')).toHaveText(/\S/);
  }
}

async function details(key: Locator, title: string, value?: RegExp) {
  const page = key.page(), panel = page.locator('[data-detail-panel][open]');
  await expect(key).toBeVisible();
  await expect(key).toHaveAccessibleName(/\S/);
  expect(await key.evaluate((button: HTMLElement) => button.tabIndex)).toBeGreaterThanOrEqual(0);
  await key.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toHaveCount(1);
  await expect(panel).toHaveAccessibleName(title + ' details');
  await expect(panel.locator('dd').first()).toHaveText(/\S/);
  if (value) await expect(panel.locator('dd').filter({ hasText: value }).first()).toBeVisible();
  expect(await panel.evaluate(node => node.contains(document.activeElement))).toBe(true);
  expect(await outside(page, '[data-detail-panel][open]')).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(key).toBeFocused();
}

for (const width of [1280, 360]) {
  test(`AT-85 Overview opens each of the eight summaries at ${width}`, async ({ page }) => {
    await openMachine(page, { width, workbench: true });
    await expect(page.locator('[data-overview-strip="tokens"] [data-exact-value]')).toHaveAttribute('data-exact-value', /[1-9]/);
    expect(await helperText(page, '[data-workspace-view="overview"]')).toEqual([]);
    for (const name of ['Tokens used', 'Estimated value', 'Top model', 'Active days', 'Longest streak', 'Busiest day', 'Cache reads', 'Least left now']) {
      const cell = page.locator('[data-overview-strip]').filter({ has: page.getByText(name, { exact: true }) });
      await details(cell.getByRole('button'), name);
    }
  });

  test(`AT-85 Accounts activity and reset credits at ${width}`, async ({ page }) => {
    await openMachine(page, { width, pages: { credits: true } });
    await openAccount(page, accountIds[0]);
    const facts = selectedCard(page).getByRole('region', { name: 'Account summary' });
    await shortFacts(facts.locator('dl > div').filter({ has: page.locator('[data-account-fact]') }), 4);
    for (const name of ['Lifetime', 'Peak day', 'Streak', 'Longest task', 'Reset credits']) {
      await details(facts.getByRole('button', { name: name + ' details', exact: true }), name, name === 'Reset credits' ? /^2$/ : undefined);
    }
  });

  test(`AT-85 Rank standing and distances at ${width}`, async ({ page }) => {
    await openMachine(page, { width, pages: {} });
    await navigate(page, 'rank');
    await shortFacts(page.locator('[data-rank-side] dl > [data-rank-strip]'), 5);
    for (const [id, title] of Object.entries({ rank: 'Rank', people: 'People', ahead: 'Ahead of', behind: 'Over', tokens: 'Tokens', value: 'Estimated value', pass: 'To pass' })) {
      const cell = page.locator(`[data-rank-strip="${id}"]`);
      const name = id === 'behind' ? (await cell.locator('dt').textContent())!.trim() : title;
      await details(cell.getByRole('button'), name);
    }
  });
}

const profile = (page: Page) => page.getByRole('dialog', { name: 'Public profile', exact: true });
const preview = (page: Page) => profile(page).getByRole('article', { name: 'Preview' });
const sharing = (page: Page) => page.locator('[data-sharing="public_profile"]');

test('Settings and Rank share one public choice, including after Stop all sharing', async ({ page }) => {
  await openMachine(page, { width: 360, pages: {} });
  await navigate(page, 'settings', 'sharing');
  const key = sharing(page).getByRole('button', { name: 'Open Public profile' });
  expect(await focusRing(key)).toBe(true);
  await page.keyboard.press('Enter');
  const toggle = profile(page).getByRole('switch', { name: 'Public profile' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(await commands(page)).not.toContain('set_public_profile');
  await toggle.press('Space');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(key).toBeFocused();
  await expect(sharing(page).getByText('On', { exact: true })).toBeVisible();
  await navigate(page, 'rank');
  const rankKey = page.getByRole('button', { name: 'Public profile', exact: true });
  await rankKey.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await navigate(page, 'settings', 'sharing');
  await page.getByRole('button', { name: 'Stop all sharing', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Stop all', exact: true }).click();
  await expect(sharing(page).getByText('Off', { exact: true })).toBeVisible();
  await expect(page.locator('[data-sharing="rank"]').getByText('Off', { exact: true })).toBeVisible();
  expect((await commands(page)).filter(name => name === 'stop_all_sharing')).toHaveLength(1);
  expect((await commands(page)).filter(name => name === 'set_public_profile')).toHaveLength(1);
});

test('the Shown list names every preview measure before consent', async ({ page }) => {
  await openMachine(page, { pages: {} });
  await navigate(page, 'rank');
  await page.getByRole('button', { name: 'Public profile', exact: true }).click();
  const shown = profile(page).getByRole('list', { name: 'Shown', exact: true });
  for (const field of [/GitHub name/i, /tokens.*day.*tool/i, /estimated value/i, /active days/i]) await expect(shown).toContainText(field);
  expect(await commands(page)).not.toContain('set_public_profile');
});

test('an unreadable public state cannot be switched or copied', async ({ page }) => {
  await openMachine(page, { pages: { errors: { load_public_profile: 'remote_unavailable' } } });
  await navigate(page, 'rank');
  await page.getByRole('button', { name: 'Public profile', exact: true }).click();
  await expect(profile(page).getByRole('alert')).toHaveText(/\S/);
  await expect(profile(page)).toContainText('Not available');
  await expect(profile(page).getByRole('switch')).toHaveCount(0);
  await expect(profile(page).getByRole('button', { name: 'Copy link' }).and(page.locator(':enabled'))).toHaveCount(0);
  expect(await commands(page)).not.toContain('set_public_profile');
});

for (const width of [1280, 360]) {
  test(`AT-85 public preview details stay within the consent flow at ${width}`, async ({ page }) => {
    await openMachine(page, { width, pages: {} });
    await navigate(page, 'settings', 'sharing');
    await sharing(page).getByRole('button').click();
    const card = preview(page);
    await expect(card).toContainText('30 days');
    await expect(card).toContainText('Self-reported');
    await shortFacts(card.locator('dl > div'), 3);
    await expect(card.locator('dt')).toHaveText(['Tokens', 'Estimated value', 'Active days']);
    await expect(card.locator('dd')).toHaveText(['46.2M', '$12.34', '12']);
    expect(await card.innerText()).not.toMatch(/Work|Personal|@|\/home\/|[\da-f]{8}-[\da-f]{4}-/i);
    expect(await helperText(page, 'dialog[open]')).toEqual([]);
    expect(await moving(page)).toEqual([]);
    for (const [i, name] of ['Tokens', 'Estimated value', 'Active days'].entries()) {
      const key = card.locator('dd').nth(i).getByRole('button');
      await expect(key).toBeVisible();
      expect(await focusRing(key)).toBe(true);
      await details(key, name, [/\b46,?200,?000\b/, /\$12\.34/, /^12(?: days)?$/][i]);
      await expect(profile(page)).toBeVisible();
      await expect(profile(page).getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    }
    expect(await commands(page)).not.toContain('set_public_profile');
  });
}

test('Profile without a daily breakdown never draws invented days', async ({ page }) => {
  await openMachine(page, { pages: { profile: { withoutValue: true } } });
  await navigate(page, 'rank');
  await page.getByRole('button', { name: 'Public profile', exact: true }).click();
  await expect(preview(page).locator('dd')).toHaveText(['46.2M', 'Not available', '12']);
  await expect(preview(page).locator('canvas, img, svg:not([aria-hidden=true]), [role=img], table tbody tr')).toHaveCount(0);
});

test('SC-061 profile shows the 30-day picture with exact daily values, gaps and a measured zero', async ({ page }) => {
  await openMachine(page, { width: 360, pages: {} });
  await page.clock.setSystemTime(new Date('2026-12-21T01:00:00Z'));
  await navigate(page, 'rank');
  const days = [
    { date: '2026-11-21', totalTokens: '0' },
    { date: '2026-12-18', totalTokens: '9007199254740993' },
    { date: '2026-12-19', totalTokens: '7' },
  ];
  await page.evaluate(days => {
    type Core = { invoke: (command: string, args?: unknown) => Promise<unknown> };
    const core = (window as unknown as { __TAURI__: { core: Core } }).__TAURI__.core, invoke = core.invoke;
    core.invoke = async (command, args) => {
      const reply = await invoke(command, args);
      if (command !== 'load_public_profile') return reply;
      const view = reply as { preview: object };
      return { ...view, preview: { ...view.preview, totalTokens: '9007199254741000', activeDays: '3', windowEnd: '2026-12-20', days } };
    };
  }, days);
  await page.getByRole('button', { name: 'Public profile', exact: true }).click();
  const card = preview(page);
  const picture = card.getByRole('img', { name: /30 days/i });
  await expect(picture).toBeVisible();
  expect(await picture.evaluate(node => {
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.left >= 0 && box.right <= innerWidth;
  })).toBe(true);
  const rows = card.getByRole('table').locator('tbody tr');
  await expect(rows).toHaveCount(30);
  const dates = await rows.evaluateAll(rows => rows.map(row => row.querySelector('time')?.dateTime ?? row.firstElementChild!.textContent!.trim()));
  expect(dates).toEqual(Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, 21 + i)).toISOString().slice(0, 10)));
  const values = await rows.evaluateAll(rows => rows.map(row => row.lastElementChild!.textContent!.trim().replaceAll(',', '')));
  expect(values).toEqual(['0', ...Array(26).fill('Not available'), '9007199254740993', '7', 'Not available']);
  expect(await outside(page, 'dialog[open]')).toEqual([]);
  await audit(page, 'Public profile chart');
  expect(await commands(page)).not.toContain('set_public_profile');
});

test('Report a problem allows a keyboard retry after clipboard refusal', async ({ page }) => {
  await page.addInitScript(() => {
    let denied = true;
    Object.defineProperty(navigator, 'clipboard', { value: { async writeText(text: string) {
      if (denied) { denied = false; throw new Error('denied'); }
      document.documentElement.dataset.report = text;
    } } });
  });
  await openMachine(page, { width: 360 });
  await navigate(page, 'settings', 'privacy');
  const report = page.getByRole('button', { name: 'Report a problem' });
  await report.press('Enter');
  const retry = page.getByRole('button', { name: 'Copy failed' });
  await expect(retry).toBeFocused();
  await expect(page.locator('html')).not.toHaveAttribute('data-report');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Diagnostics copied' })).toBeVisible();
  const text = await page.locator('html').getAttribute('data-report');
  expect(text).toMatch(/OpenUsage/);
  expect(text).not.toMatch(/@|synthetic-user|Bearer |\/home\/|[\da-f]{8}-[\da-f]{4}-/i);
});
