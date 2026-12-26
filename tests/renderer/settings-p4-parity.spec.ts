import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountIds, type Scenario } from './machine-fixture';
import { audit, focusRing, focusState, moving, outside } from './machine-checks';
import { atRest, navigate } from './navigation';
import { key, keys, openApp, openSettings, pane, sections, sent, settingsLink, shownPanes, sizes, type Section, type SettingsScenario, type SettingsWindow } from './settings-p4-fixture';

// SC-061: Settings follows Prototype 4. Synthetic IPC and a fixed clock only.
const views = Object.entries(sizes) as [keyof typeof sizes, { width: number; height: number }][];
const button = (root: Page | Locator, name: string | RegExp) => root.getByRole('button', { name, exact: true });
/** A choice that is on or off, drawn as a switch or as a box. */
const toggle = (root: Page | Locator, name: string | RegExp) => root.getByRole('switch', { name, exact: true }).or(root.getByRole('checkbox', { name, exact: true }));
const dialog = (root: Page | Locator) => root.locator('dialog[open], [role="dialog"], [role="alertdialog"]').filter({ visible: true });

async function go(page: Page, id: Section) {
  await key(page, id).click();
  await expect(pane(page, id)).toBeVisible();
  await atRest(page);
}
async function openAt(page: Page, id: Section, scenario: SettingsScenario = {}) {
  await openSettings(page, scenario);
  await go(page, id);
}
/** The words of a node that a person can see, without those for a screen reader. */
const seen = (node: Locator) => node.evaluate(root => {
  const words: string[] = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const parent = walk.currentNode.parentElement!, text = walk.currentNode.textContent!.trim();
    if (text && !parent.closest('.sr-only') && parent.checkVisibility({ visibilityProperty: true, opacityProperty: true })) words.push(text);
  }
  return words.join(' ');
});
const rect = (node: Locator) => node.evaluate(n => { const { left, right, top, bottom, width, height } = n.getBoundingClientRect(); return { left, right, top, bottom, width, height }; });
/** Controls of Settings that lie on top of each other. A part that a scroller hides does not count. */
const overlapping = (page: Page) => page.evaluate(() => {
  type Box = { name: string; node: Element; left: number; right: number; top: number; bottom: number };
  const root = document.querySelector('[data-workspace-view="settings"]')!, boxes: Box[] = [];
  for (const node of root.querySelectorAll('button, input, select, textarea, a[href], summary, [role="switch"], [role="slider"]')) {
    if (!node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || node.closest('.sr-only, [aria-hidden="true"]')) continue;
    // A link inside a text can wrap, and its box then covers its neighbours.
    if (getComputedStyle(node).display === 'inline') continue;
    let { left, right, top, bottom } = node.getBoundingClientRect();
    for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up), box = up.getBoundingClientRect();
      if (style.overflowX !== 'visible') { left = Math.max(left, box.left); right = Math.min(right, box.right); }
      if (style.overflowY !== 'visible') { top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom); }
    }
    if (right - left > 2 && bottom - top > 2) boxes.push({ name: (node.getAttribute('aria-label') || node.textContent || node.id || node.tagName).trim().slice(0, 40), node, left, right, top, bottom });
  }
  return boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b => !a.node.contains(b.node) && !b.node.contains(a.node)
    && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1).map(b => `${a.name} / ${b.name}`));
});

test.use({ actionTimeout: 5_000 });

test.describe('The Settings page', () => {
  for (const [name, size] of views) test(`SP-01 opens General with its sections at ${name} size`, async ({ page }) => {
    await openSettings(page, size);
    await expect(pane(page, 'general')).toBeVisible();
    expect(await shownPanes(page)).toEqual(['general']);
    await expect(keys(page)).toBeVisible();
    await expect(key(page, 'general')).toHaveAttribute('aria-current', /^(true|page)$/);
    await expect(keys(page).locator('[aria-current]')).toHaveCount(1);
    await expect(button(page, 'All settings')).toHaveCount(0);
    // No picture of one hundred squares stands for a section.
    await expect(keys(page).locator('rect[data-cell], rect[data-tint]').filter({ visible: true })).toHaveCount(0);
  });

  test('SP-01 pressing Settings during the start opens General', async ({ page }) => {
    await openApp(page);
    await settingsLink(page).click();
    await expect(pane(page, 'general')).toBeVisible();
    await expect(page.locator('[data-workspace-view="overview"]')).toBeHidden();
  });

  test('SP-02 the sections have the names and the order of the design', async ({ page }) => {
    await openSettings(page);
    expect(await keys(page).locator('[data-settings-tile]').evaluateAll(nodes => nodes.map(node => (node as HTMLElement).dataset.settingsTile))).toEqual(sections.map(([id]) => id));
    for (const [id, name] of sections) {
      expect(await seen(key(page, id)), 'the key shows its name and nothing else').toBe(name);
      expect(await key(page, id).locator('svg').filter({ visible: true }).count(), `${name}: one icon`).toBe(1);
      await go(page, id);
      expect(await shownPanes(page)).toEqual([id]);
      await expect(pane(page, id)).toHaveAccessibleName(name);
      await expect(keys(page), 'the keys stay').toBeVisible();
    }
  });

  test('SP-03 leaving Settings keeps the section, and a new start opens General', async ({ page }) => {
    await openAt(page, 'privacy');
    await navigate(page, 'overview');
    await settingsLink(page).click();
    await expect(pane(page, 'privacy')).toBeVisible();
    await page.reload();
    await settingsLink(page).click();
    await expect(pane(page, 'general')).toBeVisible();
  });

  test('SP-09 no section has a Save button for its switches', async ({ page }) => {
    await openSettings(page);
    // The choice on Website is a consent about what leaves the computer (OU-SYNC-004), so it keeps its own answer.
    for (const [id, name] of sections.filter(([id]) => id !== 'website')) {
      await go(page, id);
      await expect(button(pane(page, id), /^Save( preferences| changes)?$/), name).toHaveCount(0);
      expect(await seen(pane(page, id)), name).not.toMatch(/Unsaved|Not saved/);
    }
  });

  for (const width of [1440, 1360, 1280, 1140]) test(`SP-04 at ${width} px the keys are one rail of 236 px`, async ({ page }) => {
    await openSettings(page, { width, height: 850 });
    await expect(pane(page, 'general')).toBeVisible();
    await atRest(page);
    const rail = await rect(keys(page)), boxes = await Promise.all(sections.map(([id]) => rect(key(page, id))));
    expect(Math.abs(rail.width - 236), `rail ${rail.width}`).toBeLessThanOrEqual(1);
    for (const [i, box] of boxes.entries()) {
      expect(box.height, `${sections[i]![1]} height`).toBeGreaterThanOrEqual(44);
      expect(Math.abs(box.left - boxes[0]!.left), 'one column').toBeLessThanOrEqual(1);
      if (i) expect(box.top, 'below the key before it').toBeGreaterThanOrEqual(boxes[i - 1]!.bottom - 1);
    }
    const open = await rect(pane(page, 'general'));
    expect(open.left).toBeGreaterThanOrEqual(rail.right - 1);
    expect(open.top, 'beside the rail').toBeLessThan(rail.bottom);
  });

  for (const width of [1139, 768, 390]) test(`SP-05 at ${width} px the keys are one row above the section`, async ({ page }) => {
    await openSettings(page, { width, height: 850 });
    await expect(pane(page, 'general')).toBeVisible();
    const tops = await Promise.all(sections.map(async ([id]) => (await rect(key(page, id))).top));
    expect(Math.max(...tops) - Math.min(...tops), 'one row').toBeLessThanOrEqual(1);
    for (const [id, name] of sections) {
      await go(page, id);
      await expect.poll(async () => {
        const row = await rect(keys(page)), own = await rect(key(page, id));
        return own.left >= row.left - 1 && own.right <= row.right + 1 && own.height >= 44;
      }, `${name}: the current key is in view`).toBe(true);
      const row = await rect(keys(page)), open = await rect(pane(page, id));
      expect(open.top, `${name}: under the row`).toBeGreaterThanOrEqual(row.bottom - 1);
      if (width < 800) expect(open.width, `${name}: full width`).toBeGreaterThanOrEqual(width * .85);
      expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - innerWidth), `${name}: only the row scrolls sideways`).toBeLessThanOrEqual(1);
    }
  });

  for (const [name, size] of views) test(`SP-06 the arrow keys walk the sections at ${name} size`, async ({ page }) => {
    await openSettings(page, size);
    await expect(pane(page, 'general')).toBeVisible();
    const [next, back] = name === 'desktop' ? ['ArrowDown', 'ArrowUp'] : ['ArrowRight', 'ArrowLeft'];
    await key(page, 'general').focus();
    for (const [id] of [...sections.slice(1), sections[0]]) {
      await page.keyboard.press(next!);
      await expect(key(page, id)).toBeFocused();
      expect(await shownPanes(page)).toEqual([id]);
      expect(await focusState(page)).toBe('shown');
    }
    await page.keyboard.press(back!);
    await expect(key(page, sections.at(-1)![0])).toBeFocused();
    expect(await focusRing(key(page, 'privacy')), 'the focus is visible').toBe(true);
  });

  test('SP-06 Tab goes from the keys into the open section', async ({ page }) => {
    await openAt(page, 'general');
    await key(page, 'privacy').focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('[data-settings-pane]')?.getAttribute('data-settings-pane'))).toBe('general');
    expect(await focusState(page)).toBe('shown');
  });

  for (const [name, size] of views) test(`SP-07 search works beside an open section at ${name} size`, async ({ page }) => {
    await openAt(page, 'time', size);
    const field = page.getByRole('searchbox', { name: 'Find a setting', exact: true });
    await expect(field).toBeVisible();
    await field.fill('quiet hours');
    await expect(page.locator('[data-workspace-view="settings"]').getByRole('status').filter({ hasText: '1 match' })).toBeVisible();
    expect(await shownPanes(page), 'typing opens nothing').toEqual(['time']);
    await field.press('Enter');
    await expect(pane(page, 'notifications')).toBeVisible();
    expect(await shownPanes(page)).toEqual(['notifications']);
    await field.fill('no such setting');
    await expect(page.getByText('No matching settings', { exact: true })).toBeVisible();
    await field.press('Escape');
    await expect(field).toHaveValue('');
    expect(await shownPanes(page)).toEqual(['notifications']);
  });

  test('SP-08 no section offers an appearance, and none is called new', async ({ page }) => {
    await openSettings(page);
    const root = page.locator('[data-workspace-view="settings"]');
    for (const [id, name] of sections) {
      await go(page, id);
      for (const word of [/^(Appearance|Theme|Panel color)$/, /^(Light|System|Dark)$/]) {
        for (const role of ['button', 'radio', 'combobox', 'group', 'switch', 'tab'] as const) await expect(root.getByRole(role, { name: word }), `${name}: ${role} ${word}`).toHaveCount(0);
      }
      expect(await seen(page.locator('body')), name).not.toMatch(/New screens/i);
    }
    expect(await sent(page, 'set_theme')).toEqual([]);
  });
});

test.describe('General and Presentation', () => {
  test('SP-10 General holds Display, Background and Presentation', async ({ page }) => {
    await openAt(page, 'general');
    const general = pane(page, 'general');
    await expect(general.getByRole('heading', { level: 3 })).toHaveText(['Display', 'Background', 'Presentation']);
    await expect(general.getByRole('combobox')).toHaveCount(1);
    await expect(general.getByRole('combobox', { name: 'Display scale', exact: true })).toBeVisible();
    await expect(toggle(general, 'Keep running in the tray when the window closes')).toBeChecked();
    await expect(toggle(general, 'Start at login, in the tray')).not.toBeChecked();
    await expect(general.locator('[data-presentation-mode]')).not.toBeChecked();
    await go(page, 'tray');
    for (const name of ['Background', 'Presentation']) await expect(pane(page, 'tray').getByRole('heading', { name, exact: true }), `${name} has one place`).toHaveCount(0);
  });

  test('SP-10 the background choices save what they say', async ({ page }) => {
    await openAt(page, 'general');
    const keep = toggle(pane(page, 'general'), 'Keep running in the tray when the window closes'), login = toggle(pane(page, 'general'), 'Start at login, in the tray');
    await keep.click();
    await expect(keep).not.toBeChecked();
    await expect.poll(async () => (await sent(page, 'save_tray_preferences')).map(args => (args.preferences as { enabled: boolean }).enabled)).toEqual([false]);
    await login.click();
    await expect(login).toBeChecked();
    expect(await sent(page, 'set_start_at_login')).toEqual([{ enabled: true }]);
  });

  test('SP-11 Presentation starts and ends in General and leaves the totals alone (SC-067, OU-PROJ-004)', async ({ page }) => {
    await openApp(page);
    const total = page.locator('[data-overview-strip="tokens"] [data-exact-value]').first();
    await expect(total).toBeVisible();
    const exact = await total.getAttribute('data-exact-value');
    await settingsLink(page).click();
    await go(page, 'general');
    const mode = pane(page, 'general').locator('[data-presentation-mode]');
    await mode.click();
    await expect(mode).toBeChecked();
    expect(await sent(page, 'set_presentation_mode')).toEqual([{ enabled: true }]);
    await navigate(page, 'overview');
    await expect(total).toHaveAttribute('data-exact-value', exact!);
    const pill = button(page, 'Names hidden');
    await settingsLink(page).click();
    await go(page, 'tools');
    await pill.click();
    await expect(pane(page, 'general')).toBeVisible();
    await mode.click();
    await expect(mode).not.toBeChecked();
    await expect(pill).toHaveCount(0);
  });
});

test.describe('Tools', () => {
  const row = (page: Page, tool: string) => pane(page, 'tools').locator(`[data-tool-row="${tool}"]`);

  test('SP-20 each tool is one row with its tokens and its share of the total', async ({ page }) => {
    await openAt(page, 'tools');
    for (const [tool, name, tokens, share] of [['claude', 'Claude Code', '750', .75], ['codex', 'Codex', '250', .25]] as const) {
      await expect(row(page, tool)).toContainText(name);
      await expect(row(page, tool)).toContainText(new RegExp(`\\b${tokens} tokens\\b.*30 days`));
      await expect(toggle(row(page, tool), name)).toBeChecked();
      const meter = row(page, tool).locator('.leds');
      await expect(meter).toBeVisible();
      expect(await meter.evaluate(node => Number(getComputedStyle(node).getPropertyValue('--w'))), `${name}: share`).toBeCloseTo(share, 2);
    }
    await expect(pane(page, 'tools').locator('svg rect').filter({ visible: true }), 'no picture of one hundred squares').toHaveCount(0);
  });

  test('SP-20 a tool that is not here has no number and no meter', async ({ page }) => {
    await openAt(page, 'tools');
    const gemini = row(page, 'gemini');
    await expect(gemini).toContainText('Gemini CLI');
    await expect(gemini).toContainText(/not found/i);
    await expect(gemini).not.toContainText(/\d+ tokens/);
    await expect(gemini.locator('.leds').filter({ visible: true })).toHaveCount(0);
  });

  test('SP-20 counts that are not known are never zero', async ({ page }) => {
    await openAt(page, 'tools', { hold: ['load_local_usage'] });
    await expect(row(page, 'claude')).toContainText('Claude Code');
    await expect(pane(page, 'tools')).not.toContainText(/\b0 tokens/);
    await expect(pane(page, 'tools').locator('.leds').filter({ visible: true })).toHaveCount(0);
  });

  test('SP-22 a tool switch saves at once', async ({ page }) => {
    await openAt(page, 'tools');
    const codex = toggle(pane(page, 'tools'), 'Codex');
    await codex.click();
    await expect.poll(() => sent(page, 'save_local_log_consent')).toEqual([{ tools: ['claude'], withdrawn: ['codex'] }]);
    await expect(codex).not.toBeChecked();
    await codex.click();
    await expect.poll(async () => (await sent(page, 'save_local_log_consent')).length).toBe(2);
    expect(new Set((await sent(page, 'save_local_log_consent')).at(-1)!.tools as string[])).toEqual(new Set(['claude', 'codex']));
    await expect(codex).toBeChecked();
  });

  test('SP-22 a tool switch that cannot be saved goes back and says so', async ({ page }) => {
    await openAt(page, 'tools', { refuse: ['save_local_log_consent'] });
    const codex = toggle(pane(page, 'tools'), 'Codex');
    await codex.click();
    await expect(pane(page, 'tools').getByRole('alert')).toBeVisible();
    await expect(codex).toBeChecked();
  });

  test('SP-21 scan, project names and Claude Code activity are in Tools', async ({ page }) => {
    await openAt(page, 'tools');
    const tools = pane(page, 'tools');
    await expect(button(tools, /^Scan (local )?logs$/)).toBeVisible();
    await expect(toggle(tools, 'Claude Code projects')).not.toBeChecked();
    await expect(toggle(tools, 'Claude Code activity')).not.toBeChecked();
    await expect(toggle(page, 'Claude Code activity')).toHaveCount(1);
  });

  test('SP-21 the table of providers stays reachable, in Connection', async ({ page }) => {
    await openAt(page, 'connection');
    await expect(pane(page, 'connection').getByRole('table', { name: 'Provider capabilities', exact: true })).toBeVisible();
  });
});

test.describe('Accounts and plans', () => {
  test('SP-30 one plate for each account holds its plan, price and renewal', async ({ page }) => {
    await openAt(page, 'accounts', { plans: true });
    const plates = pane(page, 'accounts').locator('[data-account-plate]');
    await expect(plates).toHaveCount(2);
    const [work, personal] = accountIds.map(id => pane(page, 'accounts').locator(`[data-account-plate="${id}"]`)) as [Locator, Locator];
    await expect(work).toContainText('Work');
    await expect(work).toContainText('Synthetic Pro');
    await expect(work).toContainText('200.00');
    await expect(work.locator('time[datetime="2026-12-28"]')).toBeVisible();
    await expect(work).not.toContainText('Personal');
    await expect(personal).toContainText('Synthetic Plus');
    await expect(personal, 'a missing price is not zero').toContainText(/not entered/i);
    await expect(personal).not.toContainText(/\b0(\.00)?\b/);
    await expect(button(pane(page, 'accounts'), 'Manage accounts')).toBeVisible();
  });

  test('SP-30 no plan is read before the section opens', async ({ page }) => {
    await openAt(page, 'general', { plans: true });
    expect(await sent(page, 'list_subscriptions')).toEqual([]);
    await go(page, 'accounts');
    await expect.poll(async () => new Set((await sent(page, 'list_subscriptions')).map(args => args.profileId)).size).toBe(2);
  });
});

test.describe('Alerts', () => {
  const saved: NonNullable<SettingsScenario['alerts']> = [
    // 00:30 on the 20th in Asia/Kolkata, the zone of the display, and still the 19th in UTC.
    { id: '62000000-0000-4000-8000-000000000041', label: 'Night reset', kind: 'quota_reset', at: '2026-12-19T19:00:00.000Z' },
    { id: '62000000-0000-4000-8000-000000000042', label: 'High use', kind: 'quota_threshold', percent: 90, at: '2026-12-19T11:00:00.000Z' },
    { id: '62000000-0000-4000-8000-000000000043', label: 'First warning', kind: 'quota_threshold', percent: 80, at: '2026-12-19T10:00:00.000Z' },
    { id: '62000000-0000-4000-8000-000000000044', label: 'Old sign in', kind: 'authentication_required', at: '2026-12-01T05:00:00.000Z' },
  ];
  const day = (page: Page, date: string) => pane(page, 'notifications').locator(`[data-alert-day="${date}"]`);
  const listed = (page: Page) => pane(page, 'notifications').locator('[data-alert-history-event]').filter({ visible: true });

  const usage = (args: Record<string, unknown> | undefined) => (args?.preferences as { usage: { enabled: boolean; lowPercentLeft?: number; veryLowPercentLeft?: number } } | undefined)?.usage;
  const saves = (page: Page) => sent(page, 'save_notification_preferences');

  test('SP-40 Low and Very low are sliders that start at 80% and 90% used (SC-061, OU-ALERT-001)', async ({ page }) => {
    await openAt(page, 'notifications');
    const sliders = pane(page, 'notifications').getByRole('slider');
    await expect(sliders).toHaveCount(2);
    for (const [i, [name, left]] of ([['Low', '20'], ['Very low', '10']] as const).entries()) {
      await expect(sliders.nth(i)).toHaveAccessibleName(name);
      await expect(sliders.nth(i)).toHaveValue(left);
      await expect(pane(page, 'notifications')).toContainText(`${left}% left`);
    }
    expect(await saves(page), 'opening saves nothing').toEqual([]);
  });

  test('SP-40 a slider takes the keyboard and saves its own level at once', async ({ page }) => {
    await openAt(page, 'notifications');
    const low = pane(page, 'notifications').getByRole('slider', { name: 'Low', exact: true });
    await low.focus();
    await page.keyboard.press('ArrowRight');
    await expect(low).toHaveValue('21');
    await expect(pane(page, 'notifications')).toContainText('21% left');
    await expect.poll(async () => usage((await saves(page)).at(-1))).toMatchObject({ enabled: true, lowPercentLeft: 21 });
    expect(usage((await saves(page)).at(-1))!.veryLowPercentLeft ?? 10, 'the other level stays').toBe(10);
    await go(page, 'general');
    await go(page, 'notifications');
    await expect(low).toHaveValue('21');
  });

  test('SP-40 Very low always stays under Low', async ({ page }) => {
    await openAt(page, 'notifications');
    const alerts = pane(page, 'notifications'), low = alerts.getByRole('slider', { name: 'Low', exact: true }), veryLow = alerts.getByRole('slider', { name: 'Very low', exact: true });
    const both = async () => [Number(await low.inputValue()), Number(await veryLow.inputValue())] as const;
    await veryLow.focus();
    await page.keyboard.press('End');
    expect((await both())[1]).toBeLessThan((await both())[0]);
    await low.focus();
    await page.keyboard.press('Home');
    expect((await both())[1]).toBeLessThan((await both())[0]);
    expect((await both())[1]).toBeGreaterThan(0);
    await expect.poll(async () => { const last = usage((await saves(page)).at(-1)); return [last?.lowPercentLeft, last?.veryLowPercentLeft]; }).toEqual([...await both()]);
  });

  test('SP-43 an alert switch saves at once', async ({ page }) => {
    await openAt(page, 'notifications');
    const enabled = page.locator('#usage-notifications-enabled');
    await expect(enabled).toBeChecked();
    await enabled.click();
    await expect.poll(async () => (await saves(page)).map(args => usage(args)!.enabled)).toEqual([false]);
    await go(page, 'general');
    await go(page, 'notifications');
    await expect(enabled).not.toBeChecked();
  });

  test('SP-43 an alert switch that cannot be saved goes back and says so', async ({ page }) => {
    await openAt(page, 'notifications', { refuse: ['save_notification_preferences'] });
    const enabled = page.locator('#usage-notifications-enabled');
    await enabled.click();
    await expect(pane(page, 'notifications').getByRole('alert')).toBeVisible();
    await expect(enabled).toBeChecked();
  });

  test('SP-44 the fields of quiet hours are open, and one that is not finished is not saved', async ({ page }) => {
    await openAt(page, 'notifications');
    const alerts = pane(page, 'notifications'), start = alerts.getByLabel('Start time', { exact: true });
    for (const [name, value] of [['Start time', '22:00'], ['End time', '07:00'], ['Time zone', 'Asia/Kolkata']] as const) {
      await expect(alerts.getByLabel(name, { exact: true })).toBeVisible();
      await expect(alerts.getByLabel(name, { exact: true })).toHaveValue(value);
    }
    await start.fill('');
    await start.fill('23:30');
    await start.press('Tab');
    await expect.poll(async () => (await saves(page)).map(args => (args.preferences as { reset: { quietStart: string } }).reset.quietStart)).toEqual(['23:30']);
  });

  for (const [name, size] of views) test(`SP-41 the dial of quiet hours is whole at ${name} size`, async ({ page }) => {
    await openAt(page, 'notifications', size);
    const dial = button(pane(page, 'notifications'), 'Edit quiet hours');
    await dial.scrollIntoViewIfNeeded();
    await expect(dial).toHaveAccessibleDescription(/22:00.07:00/);
    const wrong = await dial.evaluate(node => {
      const all = [...node.querySelectorAll('text')].filter(text => text.checkVisibility()).map(text => ({ words: text.textContent!, box: text.getBoundingClientRect() })), outer = node.getBoundingClientRect();
      return [
        ...all.filter(({ box }) => box.left < outer.left - 1 || box.right > outer.right + 1 || box.top < outer.top - 1 || box.bottom > outer.bottom + 1).map(({ words }) => `outside: ${words}`),
        ...all.flatMap((a, i) => all.slice(i + 1).filter(b => Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 1 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 1).map(b => `${a.words} / ${b.words}`)),
        ...(outer.left < -1 || outer.right > innerWidth + 1 ? ['the dial leaves the window'] : []),
      ];
    });
    expect(wrong).toEqual([]);
  });

  test('SP-42 the history shows thirty days, each in the zone of the display', async ({ page }) => {
    await openAt(page, 'notifications', { alerts: saved });
    const days = pane(page, 'notifications').locator('[data-alert-day]');
    await expect(days).toHaveCount(30);
    await expect(days.first()).toHaveAttribute('data-alert-day', '2026-11-21');
    await expect(days.last()).toHaveAttribute('data-alert-day', '2026-12-20');
    for (const [date, says] of [['2026-12-20', /Dec\w* 20.*\b1 alert\b/], ['2026-12-19', /Dec\w* 19.*\b2 alerts\b/], ['2026-12-18', /Dec\w* 18.*\bNo alerts\b/], ['2026-12-01', /Dec\w* 1\b.*\b1 alert\b/]] as const) await expect(day(page, date)).toHaveAccessibleName(says);
    await expect(listed(page)).toHaveCount(4);
  });

  test('SP-42 a day filters the list, and All days ends it', async ({ page }) => {
    await openAt(page, 'notifications', { alerts: saved });
    await day(page, '2026-12-19').click();
    await expect(day(page, '2026-12-19')).toHaveAttribute('aria-pressed', 'true');
    await expect(listed(page)).toHaveCount(2);
    await expect(listed(page).first()).toContainText('High use');
    await day(page, '2026-12-20').focus();
    await page.keyboard.press('Enter');
    await expect(listed(page)).toHaveCount(1);
    await expect(listed(page)).toContainText('Night reset');
    await button(pane(page, 'notifications'), 'All days').click();
    await expect(listed(page)).toHaveCount(4);
    await expect(pane(page, 'notifications').locator('[data-alert-day][aria-pressed="true"]')).toHaveCount(0);
  });

  test('SP-42 days before a cut list are not available, not quiet', async ({ page }) => {
    await openAt(page, 'notifications', { cut: true });
    await expect(day(page, '2026-12-18')).toHaveAccessibleName(/\b24 alerts\b/);
    for (const date of ['2026-12-15', '2026-11-21']) {
      await expect(day(page, date)).toHaveAccessibleName(/Not available/);
      await expect(day(page, date)).not.toHaveAccessibleName(/No alerts/);
    }
  });

  test('SP-42 no history is read before Alerts opens', async ({ page }) => {
    await openAt(page, 'general', { alerts: saved });
    expect(await sent(page, 'load_alert_history')).toEqual([]);
    await go(page, 'notifications');
    await expect(listed(page)).toHaveCount(4);
  });
});

test.describe('Widgets and tray', () => {
  const surfaces = [['icon', 'Tray icon'], ['panel', 'Tray panel'], ['widget', 'Widgets'], ['plasma', 'Panel entry'], ['waybar', 'Waybar'], ['tmux', 'tmux']] as const;
  const group = (page: Page) => pane(page, 'tray').getByRole('group', { name: 'Surface', exact: true });
  const picture = (page: Page) => pane(page, 'tray').locator('[data-surface-picture]').filter({ visible: true });
  const choose = async (page: Page, name: string) => { await button(group(page), name).click(); await expect(button(group(page), name)).toHaveAttribute('aria-pressed', 'true'); await atRest(page); };

  for (const [name, size] of views) test(`SP-50 each surface shows one picture of a sample at ${name} size`, async ({ page }) => {
    await openAt(page, 'tray', size);
    await expect(group(page).getByRole('button')).toHaveText(surfaces.map(([, label]) => label));
    for (const [id, label] of surfaces) {
      await choose(page, label);
      await expect(picture(page)).toHaveCount(1);
      await expect(picture(page)).toHaveAttribute('data-surface-picture', id);
      await expect(picture(page), `${label}: the sample`).toContainText('8%');
      await expect(picture(page), `${label}: no real account or reading`).not.toContainText(/Work|Personal|62%|41%/);
      await picture(page).scrollIntoViewIfNeeded();
      const box = await rect(picture(page));
      expect(box.width, label).toBeGreaterThan(20);
      expect(box.left, label).toBeGreaterThanOrEqual(-1);
      expect(box.right, label).toBeLessThanOrEqual(size.width + 1);
    }
    expect(await outside(page, '[data-settings-pane="tray"]')).toEqual([]);
  });

  test('SP-51 the picture follows a choice before the save ends', async ({ page }) => {
    await openAt(page, 'tray', { holdSaves: true });
    await choose(page, 'Tray panel');
    const percentages = pane(page, 'tray').getByLabel('Percentages', { exact: true });
    await percentages.selectOption('used');
    await expect(picture(page)).toContainText('92%');
    await expect(picture(page)).not.toContainText(/\b8%/);
    await percentages.selectOption('remaining');
    await expect(picture(page)).toContainText(/\b8%/);
  });

  test('SP-51 the picture of the icon follows the percentage beside it', async ({ page }) => {
    await openAt(page, 'tray');
    await choose(page, 'Tray icon');
    const beside = toggle(pane(page, 'tray'), 'Show the percentage beside the icon');
    await expect(picture(page)).toContainText('8%');
    await beside.click();
    await expect(picture(page)).not.toContainText('8%');
    await beside.click();
    await expect(picture(page)).toContainText('8%');
  });
});

test.describe('Sharing', () => {
  const names = { rank: 'Rank', public_profile: 'Public profile', private_sync: 'Your website', leagues: 'Leagues', weather: 'Weather' } as const;
  const row = (page: Page, id: keyof typeof names) => pane(page, 'sharing').locator(`[data-sharing="${id}"]`);
  const state = (page: Page, id: keyof typeof names) => row(page, id).getByRole('switch', { name: names[id], exact: true });
  /** Commands that change something outside this page. */
  const changes = (page: Page) => page.evaluate(() => (window as unknown as SettingsWindow).machine.calls.map(call => call.command).filter(name => /^(set|save|begin|stop|change|link|unlink|delete|leave|join|start|apply)_/.test(name)));

  test('SP-60 every way out has a switch with its true state', async ({ page }) => {
    await openAt(page, 'sharing', { pages: { profile: { public: false } } });
    for (const [id, on] of [['rank', true], ['public_profile', false], ['private_sync', true], ['leagues', false], ['weather', true]] as const) await expect(state(page, id), id).toHaveAttribute('aria-checked', String(on));
    await expect(button(pane(page, 'sharing'), 'Stop all sharing')).toBeEnabled();
  });

  test('SP-60 a state that is not known is neither on nor off', async ({ page }) => {
    await openAt(page, 'sharing', { pages: { sharing: { leagues: null } } });
    await expect(row(page, 'leagues')).toContainText('Not available');
    await expect(row(page, 'rank').getByRole('switch', { name: 'Rank', exact: true })).toBeVisible();
    await expect(row(page, 'leagues').locator('[role="switch"]:enabled')).toHaveCount(0);
  });

  for (const id of ['rank', 'private_sync'] as const) test(`SP-61 the switch of ${names[id]} asks before it ends anything`, async ({ page }) => {
    await openAt(page, 'sharing');
    const before = await changes(page);
    await state(page, id).click();
    await expect(dialog(page)).toBeVisible();
    expect(await changes(page), 'nothing ends yet').toEqual(before);
    await button(dialog(page), 'Cancel').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await changes(page)).toEqual(before);
    await navigate(page, 'settings');
    await expect(state(page, id)).toHaveAttribute('aria-checked', 'true');
  });

  test('SP-61 the switch of Leagues opens the consent and sends nothing', async ({ page }) => {
    await openAt(page, 'sharing');
    const before = await changes(page);
    await state(page, 'leagues').click();
    await expect(dialog(page).or(page.locator('[data-workspace-view="rank"]')).filter({ visible: true }).first()).toBeVisible();
    expect(await changes(page)).toEqual(before);
  });

  test('SP-61 the switch of Public profile ends it with one command, and shows what it shares before it starts', async ({ page }) => {
    await openAt(page, 'sharing', { pages: { profile: { public: true } } });
    await state(page, 'public_profile').click();
    await expect(state(page, 'public_profile')).toHaveAttribute('aria-checked', 'false');
    expect(await sent(page, 'set_public_profile')).toEqual([{ public: false }]);
    await state(page, 'public_profile').click();
    await expect(dialog(page)).toContainText('Tokens by day and tool');
    expect(await sent(page, 'set_public_profile'), 'starting it needs one more answer').toHaveLength(1);
  });
});

test.describe('Backup and restore', () => {
  const data = (page: Page) => pane(page, 'data'), password = 'a synthetic password';

  test('SP-70 a backup is made in a dialog', async ({ page }) => {
    await openAt(page, 'data');
    await button(data(page), 'Create a backup').click();
    const step = dialog(data(page));
    await expect(step).toHaveCount(1);
    await expect(step).toHaveAccessibleName(/backup/i);
    expect(await step.evaluate(node => node.contains(document.activeElement)), 'the focus is in the dialog').toBe(true);
    await step.locator('#backup-password').fill(password);
    await step.locator('#backup-confirmation').fill(password);
    await toggle(step, 'Application records').check();
    await step.locator('button[type="submit"]').click();
    await expect(step.locator('.backup-receipt')).toContainText('openusage-backup-Synthetic1234567.oubackup');
    expect(await sent(page, 'create_backup')).toHaveLength(1);
  });

  for (const [open, field] of [['Create a backup', '#backup-password'], ['Inspect a backup', '#backup-inspection-password']] as const) test(`SP-70 Escape and Cancel leave "${open}" and forget the password`, async ({ page }) => {
    await openAt(page, 'data');
    for (const leave of ['Escape', 'Cancel']) {
      await button(data(page), open).click();
      const step = dialog(data(page));
      await step.locator(field).fill(password);
      if (leave === 'Escape') await page.keyboard.press('Escape'); else await button(step, 'Cancel').click();
      await expect(step).toHaveCount(0);
      await expect(button(data(page), open), `${leave}: the focus returns`).toBeFocused();
      await button(data(page), open).click();
      await expect(step.locator(field), `${leave}: no password stays`).toHaveValue('');
      await page.keyboard.press('Escape');
    }
    expect([...await sent(page, 'create_backup'), ...await sent(page, 'inspect_backup')]).toEqual([]);
  });

  test('SP-71 a wrong password stays in the dialog and replaces nothing', async ({ page }) => {
    await openAt(page, 'data', { pages: { errors: { inspect_backup: 'backup_password_or_file_invalid' } } });
    await button(data(page), 'Inspect a backup').click();
    const step = dialog(data(page));
    await step.locator('#backup-inspection-password').fill(password);
    await button(step, 'Inspect backup').click();
    await expect(step.locator('#backup-inspection-error')).toBeVisible();
    await expect(step.locator('#backup-inspection-password')).toHaveValue('');
    expect(await sent(page, 'prepare_restore_preview')).toEqual([]);
  });

  test('SP-71 a restore compares first, needs consent, and ends with Undo', async ({ page }) => {
    await openAt(page, 'data');
    await button(data(page), 'Inspect a backup').click();
    const step = dialog(data(page));
    await step.locator('#backup-inspection-password').fill(password);
    await button(step, 'Inspect backup').click();
    await button(step, 'Preview restore').click();
    await step.locator('#restore-preview-password').fill(password);
    await step.locator('#restore-preview-password').press('Enter');
    await expect(step.locator('.restore-comparison [data-restore-count]')).toHaveText(['2', '3', '0', '1', '2', '2']);
    await expect(button(step, 'Restore records')).toBeDisabled();
    expect(await sent(page, 'apply_restore')).toEqual([]);
    await step.locator('#restore-confirmed').check();
    await button(step, 'Restore records').click();
    const result = data(page).locator('.restore-result');
    await expect(result).toBeVisible();
    await expect(button(result, /^Undo( restore)?$/)).toBeEnabled();
    expect(await sent(page, 'apply_restore')).toHaveLength(1);
  });
});

test.describe('Connection', () => {
  const connection = (page: Page) => pane(page, 'connection');
  const finish = (page: Page, how: 'ready' | 'unavailable' | 'unverified') => page.evaluate(how => { const { settings } = window as unknown as SettingsWindow; settings.download = how; settings.finish(); }, how);
  const ask = async (page: Page) => { await button(connection(page), 'Download Codex').click(); await expect(dialog(page)).toHaveAccessibleName(/^Download Codex/); };

  test('SP-80 access for other programs keeps the exact name of its fields (CB-01)', async ({ page }) => {
    await openAt(page, 'connection');
    const mcp = connection(page).getByRole('region', { name: 'MCP access', exact: true });
    await expect(mcp).toBeVisible();
    await toggle(mcp, 'Work').click();
    await expect(toggle(mcp, 'Limits and balances')).toHaveCount(1);
    await expect(toggle(mcp, 'Limits')).toHaveCount(0);
  });

  test('SP-81 state one, needed: the download names its source and waits for consent (SC-066)', async ({ page }) => {
    await openAt(page, 'connection');
    await ask(page);
    await expect(dialog(page)).toContainText('github.com/openai/codex');
    expect(await sent(page, 'prepare_provider_connection')).toEqual([]);
    await button(dialog(page), 'Cancel').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(button(connection(page), 'Download Codex')).toBeFocused();
    expect(await sent(page, 'prepare_provider_connection')).toEqual([]);
  });

  test('SP-81 state two, running: no invented progress and no second download', async ({ page }) => {
    await openAt(page, 'connection', { download: 'waits' });
    await ask(page);
    await button(dialog(page), 'Download').click();
    const running = page.getByRole('status').filter({ hasText: /Downloading/ });
    await expect(running).toBeVisible();
    await expect(running).not.toContainText('%');
    await expect(page.getByRole('button', { name: 'Download', exact: true }).and(page.locator(':enabled'))).toHaveCount(0);
    expect(await sent(page, 'prepare_provider_connection')).toHaveLength(1);
  });

  test('SP-81 state three, ready: Codex is approved', async ({ page }) => {
    await openAt(page, 'connection', { download: 'waits' });
    await ask(page);
    await button(dialog(page), 'Download').click();
    await expect.poll(async () => (await sent(page, 'prepare_provider_connection')).length).toBe(1);
    await finish(page, 'ready');
    await expect(connection(page).getByText('Ready to sign in', { exact: true })).toBeVisible();
    await expect(button(connection(page), 'Download Codex')).toHaveCount(0);
  });

  test('SP-81 state four, not finished: it says so and can start again', async ({ page }) => {
    await openAt(page, 'connection', { download: 'waits' });
    await ask(page);
    await button(dialog(page), 'Download').click();
    await expect.poll(async () => (await sent(page, 'prepare_provider_connection')).length).toBe(1);
    await finish(page, 'unavailable');
    await expect(page.getByRole('alert').filter({ hasText: /did not finish/i })).toBeVisible();
    await button(page, 'Try again').click();
    await expect.poll(async () => (await sent(page, 'prepare_provider_connection')).length).toBe(2);
  });

  test('SP-81 state five, refused: a file that fails its check did not run', async ({ page }) => {
    await openAt(page, 'connection', { download: 'waits' });
    await ask(page);
    await button(dialog(page), 'Download').click();
    await expect.poll(async () => (await sent(page, 'prepare_provider_connection')).length).toBe(1);
    await finish(page, 'unverified');
    const refused = page.getByRole('alert').filter({ hasText: /did not run|was not run|nothing ran/i });
    await expect(refused).toBeVisible();
    await expect(refused).toContainText(/check|verif/i);
    await expect(connection(page).getByText('Ready to sign in', { exact: true })).toHaveCount(0);
  });
});

test.describe('Fit, focus and rest in every section', () => {
  for (const [name, size] of [...views, ['1440 px', { width: 1440, height: 900 }], ['1280 px', { width: 1280, height: 800 }]] as const) test(`SP-90 nothing overlaps or leaves the window at ${name} size`, async ({ page }) => {
    await openSettings(page, { ...size, plans: true });
    for (const [id, label] of sections) {
      await go(page, id);
      expect(await outside(page, '[data-workspace-view="settings"]'), `${label}: outside`).toEqual([]);
      expect(await overlapping(page), `${label}: overlap`).toEqual([]);
    }
    await go(page, 'privacy');
    await expect(pane(page, 'privacy').locator('dt').filter({ hasText: 'Versions' })).toBeVisible();
  });

  test('SP-91 every section passes the accessibility audit', async ({ page }) => {
    test.slow();
    await openSettings(page, { plans: true });
    await expect(pane(page, 'general')).toBeVisible();
    for (const [id, label] of sections) { await go(page, id); await audit(page, label); }
  });

  for (const [name, size] of [views[0]!, views[2]!]) test(`SP-91 Tab reaches every control of every section at ${name} size`, async ({ page }) => {
    test.slow();
    await openSettings(page, size);
    for (const [id, label] of sections) {
      await go(page, id);
      await key(page, 'privacy').focus();
      const reached = new Set<string>();
      for (let i = 0; i < 160; i++) {
        await page.keyboard.press('Tab');
        const at = await page.evaluate(id => {
          const node = document.activeElement as HTMLElement | null;
          if (!node?.closest(`[data-settings-pane="${id}"]`)) return null;
          const all = [...document.querySelectorAll(`[data-settings-pane="${id}"] *`)];
          return String(all.indexOf(node));
        }, id);
        if (at === null || reached.has(at)) break;
        reached.add(at);
        expect(await focusState(page), label).toBe('shown');
      }
      expect(reached.size, `${label}: controls reached`).toBeGreaterThan(0);
    }
  });

  test('SP-92 with reduced motion nothing moves when a section opens', async ({ page }) => {
    await openSettings(page);
    await expect(pane(page, 'general')).toBeVisible();
    for (const [id, label] of sections) {
      await key(page, id).click();
      expect(await moving(page), label).toEqual([]);
    }
  });

  test('SP-93 a section at rest draws nothing (OU-DES-002, OU-ACC-007)', async ({ page }) => {
    await openSettings(page, { motion: 'no-preference' } satisfies Scenario);
    await expect(pane(page, 'general')).toBeVisible();
    await page.evaluate(() => {
      const work = { frames: 0, draws: 0 };
      Object.assign(window, { work });
      const ask = window.requestAnimationFrame;
      window.requestAnimationFrame = callback => { work.frames++; return ask.call(window, callback); };
      const pen = CanvasRenderingContext2D.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
      for (const name of ['clearRect', 'fillRect', 'drawImage', 'putImageData', 'fill', 'stroke']) { const own = pen[name]!; pen[name] = function (...args) { work.draws++; return own.apply(this, args); }; }
    });
    for (const [id, label] of sections) {
      await go(page, id);
      await page.clock.runFor(1500);
      await page.evaluate(() => { Object.assign((window as unknown as { work: object }).work, { frames: 0, draws: 0 }); });
      await page.clock.runFor(2000);
      expect(await page.evaluate(() => (window as unknown as { work: object }).work), label).toEqual({ frames: 0, draws: 0 });
      expect(await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').map(a => ((a.effect as KeyframeEffect).target as HTMLElement).className)), `${label}: animations`).toEqual([]);
    }
  });
});
