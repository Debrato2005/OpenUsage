import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountIds, type Scenario } from './machine-fixture';
import { audit, focusRing, focusState, outside } from './machine-checks';
import { atRest, navigate } from './navigation';
import { key, keys, openApp, openSettings, pane, release, sections, sends, sent, settingsLink, shownPanes, sizes, type Section, type SettingsScenario, type SettingsWindow } from './settings-p4-fixture';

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
/** Everything that a node says: its visible words, and the names and tips that only a screen reader or a pointer finds. */
const says = (node: Locator) => node.evaluate(root => {
  const words: string[] = [];
  for (const part of [root, ...root.querySelectorAll('*')]) {
    if (!part.checkVisibility({ visibilityProperty: true })) continue;
    for (const name of ['aria-label', 'aria-description', 'aria-valuetext', 'title', 'alt', 'placeholder']) if (part.hasAttribute(name)) words.push(part.getAttribute(name)!);
    if (part.localName === 'title' || part.localName === 'desc') words.push(part.textContent!);
    for (const child of part.childNodes) if (child.nodeType === Node.TEXT_NODE && child.textContent!.trim()) words.push(child.textContent!.trim());
  }
  return words.join(' ');
});
const settings = (page: Page) => page.locator('[data-workspace-view="settings"]');
/** Only one section is open, and only its key says so. */
async function isOpen(page: Page, id: Section) {
  await expect(pane(page, id)).toBeVisible();
  expect(await shownPanes(page)).toEqual([id]);
  await expect(key(page, id)).toHaveAttribute('aria-current', /^(true|page)$/);
  await expect(keys(page).locator('[aria-current]')).toHaveCount(1);
}
/** The key of a section lies whole inside the row of keys and the window. */
const keyInView = (page: Page, id: Section) => expect.poll(async () => {
  const row = await rect(keys(page)), own = await rect(key(page, id)), { width } = page.viewportSize()!;
  return own.left >= Math.max(0, row.left) - 1 && own.right <= Math.min(width, row.right) + 1 && own.height >= 44;
}, `${id}: the current key is in view`).toBe(true);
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

/** The link of the website is one part of Connection. */
const website = (page: Page) => pane(page, 'connection').getByRole('region', { name: 'Website', exact: true });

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

  test('SP-01 pressing Settings before the app has started opens General when it has', async ({ page }) => {
    await openApp(page, { late: ['list_profiles'] });
    await expect(settingsLink(page)).toBeVisible();
    await settingsLink(page).click();
    await release(page);
    await isOpen(page, 'general');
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

  test('SP-09 no section has a Save button for its switches, before a change or after one', async ({ page }) => {
    test.slow();
    await openSettings(page);
    // Access for other programs and exports are answers to a question, and not saves of a switch.
    const asksToSave = async (id: Section) => {
      const buttons = await pane(page, id).getByRole('button', { name: /^(Save|Apply|Update)\b/ }).evaluateAll(nodes => nodes.filter(node => node.checkVisibility() && !node.closest('[aria-label="MCP access"]')).map(node => node.textContent));
      return [...buttons, ...(await says(pane(page, id))).match(/unsaved|not saved|\d+ changes? to save/gi) ?? []];
    };
    const change: Partial<Record<Section, () => Promise<unknown>>> = {
      general: () => toggle(pane(page, 'general'), 'Start at login, in the tray').click(),
      tray: () => pane(page, 'tray').getByLabel('Percentages', { exact: true }).selectOption('used'),
      tools: () => toggle(pane(page, 'tools'), 'Codex').click(),
      notifications: () => page.locator('#reset-notifications-quiet').click(),
      connection: async () => { await pane(page, 'connection').getByText('Leave something out', { exact: true }).click(); await toggle(website(page), 'Codex').click(); },
    };
    for (const [id, name] of sections) {
      await go(page, id);
      expect(await asksToSave(id), name).toEqual([]);
      if (!change[id]) continue;
      const before = (await sends(page)).length;
      await change[id]!();
      await expect.poll(async () => (await sends(page)).length, `${name}: the change goes out by itself`).toBe(before + 1);
      expect(await asksToSave(id), `${name}, after a change`).toEqual([]);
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
    // A pointer needs its target in view first, so the keys and the search open the sections here.
    await key(page, 'general').focus();
    for (const [i, [id, name]] of sections.entries()) {
      if (i) await page.keyboard.press('ArrowRight');
      await isOpen(page, id);
      await atRest(page);
      await keyInView(page, id);
      const row = await rect(keys(page)), open = await rect(pane(page, id));
      expect(open.top, `${name}: under the row`).toBeGreaterThanOrEqual(row.bottom - 1);
      if (width < 800) expect(open.width, `${name}: full width`).toBeGreaterThanOrEqual(width * .85);
      expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - innerWidth), `${name}: only the row scrolls sideways`).toBeLessThanOrEqual(1);
    }
    const field = page.getByRole('searchbox', { name: 'Find a setting', exact: true });
    for (const [words, id] of [['display scale', 'general'], ['stop all', 'sharing']] as const) {
      await field.fill(words);
      await field.press('Enter');
      await isOpen(page, id);
      await keyInView(page, id);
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
      await isOpen(page, id);
      expect(await focusState(page)).toBe('shown');
    }
    await page.keyboard.press(back!);
    await expect(key(page, sections.at(-1)![0])).toBeFocused();
    await isOpen(page, sections.at(-1)![0]);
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
    await isOpen(page, 'notifications');
    await keyInView(page, 'notifications');
    await field.fill('no such setting');
    await expect(page.getByText('No matching settings', { exact: true })).toBeVisible();
    await field.press('Escape');
    await expect(field).toHaveValue('');
    expect(await shownPanes(page)).toEqual(['notifications']);
  });

  test('SP-08 no section offers an appearance, and none is called new', async ({ page }) => {
    await openSettings(page);
    for (const [id, name] of sections) {
      await go(page, id);
      for (const word of [/^(Appearance|Theme|Panel colou?r)$/i, /^(Light|System|Dark)( (mode|theme|appearance))?$/i]) {
        for (const role of ['button', 'checkbox', 'radio', 'combobox', 'group', 'switch', 'tab', 'option', 'link', 'menuitem', 'menuitemradio'] as const) await expect(settings(page).getByRole(role, { name: word }), `${name}: ${role} ${word}`).toHaveCount(0);
      }
      expect(await says(page.locator('body')), name).not.toMatch(/New screens/i);
    }
    expect(await sent(page, 'set_theme')).toEqual([]);
  });

  test('SP-10 a control has one place in Settings', async ({ page }) => {
    await openSettings(page, { plans: true });
    const own: [Section, () => Locator][] = [
      ['general', () => settings(page).getByRole('combobox', { name: 'Display scale', exact: true })],
      ['general', () => toggle(settings(page), 'Keep running in the tray when the window closes')],
      ['general', () => toggle(settings(page), 'Start at login, in the tray')],
      ['general', () => settings(page).locator('[data-presentation-mode]')],
      ['tools', () => button(settings(page), /^Scan (local )?logs$/)],
      ['tools', () => toggle(settings(page), 'Claude Code projects')],
      ['tools', () => toggle(settings(page), 'Claude Code activity')],
      ['connection', () => settings(page).getByRole('region', { name: 'Website', exact: true })],
      ['connection', () => settings(page).getByRole('table', { name: 'Provider capabilities', exact: true })],
      ['sharing', () => button(settings(page), 'Stop all sharing')],
    ];
    for (const [id, name] of sections) {
      await go(page, id);
      for (const [home, find] of own) await expect(find().filter({ visible: true }), `${name}: ${find()}`).toHaveCount(home === id ? 1 : 0);
    }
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
    await expect.poll(() => sent(page, 'set_presentation_mode')).toEqual([{ enabled: true }, { enabled: false }]);
    await expect(pill).toHaveCount(0);
  });
});

test.describe('Tools', () => {
  const row = (page: Page, tool: string) => pane(page, 'tools').locator(`[data-tool-row="${tool}"]`);

  /** The part of the meter that is lit, as a person sees it. */
  const lit = (meter: Locator) => meter.evaluate(node => (node.querySelector('i') as HTMLElement).getBoundingClientRect().width / node.getBoundingClientRect().width);
  for (const tokens of [{ claude: '750', codex: '250' }, { claude: '100', codex: '900' }]) test(`SP-20 each tool is one row with its tokens and its share of the total, ${tokens.claude} and ${tokens.codex}`, async ({ page }) => {
    await openAt(page, 'tools', { tokens });
    for (const [tool, name] of [['claude', 'Claude Code'], ['codex', 'Codex']] as const) {
      await expect(row(page, tool)).toContainText(name);
      await expect(row(page, tool)).toContainText(new RegExp(`\\b${tokens[tool]} tokens\\b.*30 days`));
      await expect(toggle(row(page, tool), name)).toBeChecked();
      const meter = row(page, tool).locator('.leds'), share = Number(tokens[tool]) / 1000;
      await expect(meter).toBeVisible();
      expect((await rect(meter)).width, `${name}: the meter has room for a share`).toBeGreaterThan(60);
      expect(await meter.evaluate(node => Number(getComputedStyle(node).getPropertyValue('--w'))), `${name}: share`).toBeCloseTo(share, 2);
      expect(Math.abs(await lit(meter) - share), `${name}: what is lit`).toBeLessThan(.09);
    }
    await expect(pane(page, 'tools').locator('svg').filter({ has: page.locator('rect:nth-of-type(20)') }).filter({ visible: true }), 'no picture of one hundred squares').toHaveCount(0);
  });

  test('SP-20 a tool that is not here has no number and no meter', async ({ page }) => {
    await openAt(page, 'tools');
    const gemini = row(page, 'gemini');
    await expect(gemini).toContainText('Gemini CLI');
    await expect(gemini).toContainText(/not found/i);
    await expect(gemini).not.toContainText(/\d+ tokens/);
    await expect(gemini.locator('.leds').filter({ visible: true })).toHaveCount(0);
  });

  test('SP-20 a count of zero is a count, and a count that is missing is not zero', async ({ page }) => {
    await openAt(page, 'tools', { tokens: { claude: '0' } });
    await expect(row(page, 'claude')).toContainText(/\b0 tokens\b.*30 days/);
    const empty = row(page, 'claude').locator('.leds').filter({ visible: true });
    if (await empty.count()) expect(await lit(empty)).toBeLessThan(.02);
    await expect(row(page, 'codex')).toContainText('Codex');
    await expect(row(page, 'codex')).toContainText(/No saved count|Not available/);
    await expect(row(page, 'codex')).not.toContainText(/\d+ tokens/);
    await expect(row(page, 'codex').locator('.leds').filter({ visible: true })).toHaveCount(0);
  });

  for (const [what, scenario] of [['still loading', { hold: ['load_local_usage'] }], ['not readable', { refuse: ['load_local_usage'] }]] as [string, SettingsScenario][]) test(`SP-20 counts that are ${what} are never zero`, async ({ page }) => {
    await openAt(page, 'tools', scenario);
    for (const tool of ['claude', 'codex']) {
      await expect(row(page, tool)).toContainText(what === 'still loading' ? 'Loading…' : /Unavailable|Not available/);
      await expect(row(page, tool)).not.toContainText(/\d+ tokens/);
    }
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
    await expect(work).toContainText(/(USD\s*|\$\s*)200\.00|200\.00\s*USD/);
    await expect(work.locator('time[datetime="2026-12-28"]')).toBeVisible();
    await expect(work).not.toContainText('Personal');
    await expect(personal).toContainText('Synthetic Plus');
    await expect(personal, 'a missing price is not zero').toContainText(/not entered/i);
    await expect(personal).toContainText('Personal');
    await expect(personal).not.toContainText(/Synthetic Pro|200\.00|(USD|\$)\s*0|\b0(\.0+)?\s*USD/);
    await expect(personal.locator('time'), 'nor is a missing renewal a date').toHaveCount(0);
    await expect(button(pane(page, 'accounts'), 'Manage accounts')).toBeVisible();
  });

  test('SP-30 no plan is read before the section opens', async ({ page }) => {
    await openAt(page, 'general', { plans: true });
    expect(await sent(page, 'list_subscriptions')).toEqual([]);
    await go(page, 'accounts');
    await expect.poll(async () => new Set((await sent(page, 'list_subscriptions')).map(args => args.profileId))).toEqual(new Set(accountIds));
  });
});

test.describe('Alerts', () => {
  const saved: NonNullable<SettingsScenario['alerts']> = [
    // 00:30 on the 20th in Asia/Kolkata, the zone of the display, and still the 19th in UTC.
    { id: '62000000-0000-4000-8000-000000000041', label: 'Night reset', kind: 'quota_reset', at: '2026-12-19T19:00:00.000Z' },
    { id: '62000000-0000-4000-8000-000000000042', label: 'High use', kind: 'quota_threshold', percent: 90, at: '2026-12-19T11:00:00.000Z' },
    { id: '62000000-0000-4000-8000-000000000045', label: 'Late sign in', kind: 'authentication_required', at: '2026-12-19T10:00:00.000Z' },
    // Low and Very low stand on days of their own, so a swap of the two shows.
    { id: '62000000-0000-4000-8000-000000000043', label: 'First warning', kind: 'quota_threshold', percent: 80, at: '2026-12-17T10:00:00.000Z' },
    { id: '62000000-0000-4000-8000-000000000044', label: 'Old sign in', kind: 'authentication_required', at: '2026-12-01T05:00:00.000Z' },
  ];
  const day = (page: Page, date: string) => pane(page, 'notifications').locator(`[data-alert-day="${date}"]`);
  const listed = (page: Page) => pane(page, 'notifications').locator('[data-alert-history-event]').filter({ visible: true });

  const usage = (args: Record<string, unknown> | undefined) => (args?.preferences as { usage: { enabled: boolean } } | undefined)?.usage;
  const saves = (page: Page) => sent(page, 'save_notification_preferences');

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
    // Someone who types 23:30 passes 23:00 on the way.
    await start.fill('23:00');
    await start.fill('23:30');
    // Tab goes from the hour to the minute first, so the next field takes the focus.
    await alerts.getByLabel('Time zone', { exact: true }).focus();
    await expect.poll(async () => (await saves(page)).map(args => (args.preferences as { reset: { quietStart: string } }).reset.quietStart)).toEqual(['23:30']);
  });

  test('SP-44 a time zone is saved when it is finished, not at every letter', async ({ page }) => {
    await openAt(page, 'notifications');
    const zone = pane(page, 'notifications').getByLabel('Time zone', { exact: true }), zones = async () => (await saves(page)).map(args => (args.preferences as { reset: { timeZone: string } }).reset.timeZone);
    await zone.focus();
    await zone.press('ControlOrMeta+a');
    await zone.pressSequentially('Europe/Berlin');
    await atRest(page);
    await expect(zone).toHaveValue('Europe/Berlin');
    expect(await zones(), 'nothing is saved while the name is typed').toEqual([]);
    await zone.press('Tab');
    await expect.poll(zones).toEqual(['Europe/Berlin']);
  });

  for (const [name, size] of views) test(`SP-41 the dial of quiet hours is whole at ${name} size`, async ({ page }) => {
    await openAt(page, 'notifications', size);
    const dial = button(pane(page, 'notifications'), 'Edit quiet hours');
    await dial.scrollIntoViewIfNeeded();
    await expect(dial).toHaveAccessibleDescription(/22:00.07:00/);
    // An empty dial has nothing to cut, so its own words come first.
    const words = await dial.evaluate(node => [...node.querySelectorAll('text')].filter(text => text.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map(text => text.textContent));
    for (const label of ['00', '06', '12', '18']) expect(words, `the hour ${label}`).toContain(label);
    expect(words.join(' ')).toMatch(/22:00.07:00/);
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
    for (const [date, says] of [['2026-12-20', /Dec\w* 20.*\b1 alert\b/], ['2026-12-19', /Dec\w* 19.*\b2 alerts\b/], ['2026-12-18', /Dec\w* 18.*\bNo alerts\b/], ['2026-12-17', /Dec\w* 17.*\b1 alert\b/], ['2026-12-01', /Dec\w* 1\b.*\b1 alert\b/]] as const) await expect(day(page, date)).toHaveAccessibleName(says);
    await expect(listed(page)).toHaveCount(5);
  });

  test('SP-42 the history has one row for each kind of alert, and each day says its kinds', async ({ page }) => {
    await openAt(page, 'notifications', { alerts: saved });
    const chart = pane(page, 'notifications').locator('[data-alert-days]');
    expect((await seen(chart)).match(/Very low|Low|Reset|Sign-in/g)?.slice(0, 4), 'the rows and their order').toEqual(['Very low', 'Low', 'Reset', 'Sign-in']);
    for (const [date, says, not] of [
      ['2026-12-20', [/\b1 reset\b/i], /\blow\b|sign-in/i],
      ['2026-12-19', [/\b1 very low\b/i, /\b1 sign-in\b/i], /(?<!very )\blow\b|reset/i],
      ['2026-12-17', [/\b1 low\b/i], /very low|reset|sign-in/i],
      ['2026-12-01', [/\b1 sign-in\b/i], /\blow\b|reset/i],
      ['2026-12-18', [], /\blow\b|reset|sign-in/i],
    ] as const) {
      const name = await day(page, date).evaluate(node => node.getAttribute('aria-label') ?? node.textContent!);
      for (const kind of says) expect(name, date).toMatch(kind);
      expect(name, date).not.toMatch(not);
    }
  });

  test('SP-42 a day filters the list, and All days ends it', async ({ page }) => {
    await openAt(page, 'notifications', { alerts: saved });
    await day(page, '2026-12-19').click();
    await expect(day(page, '2026-12-19')).toHaveAttribute('aria-pressed', 'true');
    await expect(listed(page)).toHaveCount(2);
    await expect(listed(page)).toHaveText([/90% quota used.*High use/, /Late sign in/]);
    await day(page, '2026-12-17').click();
    await expect(listed(page)).toHaveText([/80% quota used.*First warning/]);
    await day(page, '2026-12-20').focus();
    await page.keyboard.press('Enter');
    await expect(listed(page)).toHaveCount(1);
    await expect(listed(page)).toContainText('Night reset');
    await button(pane(page, 'notifications'), 'All days').click();
    await expect(listed(page)).toHaveCount(5);
    await expect(pane(page, 'notifications').locator('[data-alert-day][aria-pressed="true"]')).toHaveCount(0);
    await day(page, '2026-12-01').click();
    await expect(listed(page)).toHaveText([/Old sign in/]);
    await day(page, '2026-12-01').click();
    await expect(day(page, '2026-12-01'), 'a second press on the same day ends the filter too').toHaveAttribute('aria-pressed', 'false');
    await expect(listed(page)).toHaveCount(5);
    await day(page, '2026-12-18').click();
    await expect(listed(page)).toHaveCount(0);
    await expect(pane(page, 'notifications')).toContainText('No alerts on this day');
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
    await expect(listed(page)).toHaveCount(5);
  });
});

test.describe('Widgets and tray', () => {
  const surfaces = [['icon', 'Tray icon'], ['panel', 'Tray panel'], ['widget', 'Widgets'], ['plasma', 'Panel entry'], ['waybar', 'Waybar'], ['tmux', 'tmux']] as const;
  const group = (page: Page) => pane(page, 'tray').getByRole('group', { name: 'Surface', exact: true });
  const picture = (page: Page) => pane(page, 'tray').locator('[data-surface-picture]').filter({ visible: true });
  const choose = async (page: Page, name: string) => { await button(group(page), name).click(); await expect(button(group(page), name)).toHaveAttribute('aria-pressed', 'true'); await atRest(page); };

  /** The parts of a picture stand apart, so two numbers beside each other stay two numbers. */
  const shows = (page: Page, what: RegExp, why: string) => expect.poll(() => seen(picture(page)), why).toMatch(what);
  const hides = (page: Page, what: RegExp, why: string) => expect.poll(() => seen(picture(page)), why).not.toMatch(what);
  const sample = (page: Page, state: 'low' | 'stale' | 'missing' | 'sign_in_needed') => pane(page, 'tray').locator(`[data-surface-preview] [data-preview-state="${state}"]`).click();
  /** What a picture is made of, without the names that only code reads and without the name of the surface. */
  const form = (page: Page) => picture(page).evaluate((root, names) => {
    const read = (node: Element): string => [node.localName, ...[...node.childNodes].map(child => child.nodeType === Node.TEXT_NODE ? child.textContent!.trim() : child.nodeType === Node.ELEMENT_NODE ? read(child as Element) : '')].join(' ');
    return names.reduce((text, name) => text.replaceAll(name, ''), [...root.children].map(read).join('|')).replace(/\s+/g, ' ');
  }, surfaces.map(([, label]) => label));
  const real = /Work|Personal|\b62\s?%|\b41\s?%|11111111|22222222/;

  for (const [name, size] of views) test(`SP-50 each surface shows its own picture of a sample at ${name} size`, async ({ page }) => {
    await openAt(page, 'tray', { ...size, sampleLeft: 7 });
    await expect(group(page).getByRole('button')).toHaveText(surfaces.map(([, label]) => label));
    const forms = new Set<string>();
    for (const [id, label] of surfaces) {
      await choose(page, label);
      await expect(picture(page)).toHaveCount(1);
      await expect(picture(page)).toHaveAttribute('data-surface-picture', id);
      // The app sends the sample, so another sample gives another picture.
      await shows(page, /\b7%/, `${label}: the sample`);
      if (id === 'panel' || id === 'widget') for (const part of [/Sample account/, /5-hour|\b5h\b/]) await shows(page, part, label);
      else await expect(picture(page), `${label}: no room for a name`).not.toContainText('Sample account');
      if (id === 'icon' || id === 'plasma') await expect(picture(page).locator('svg, canvas').filter({ visible: true }).first(), `${label}: the ring`).toBeVisible();
      if (id === 'tmux') expect(await seen(picture(page)), 'a line of a terminal names the window').toMatch(/5h/);
      expect(await says(picture(page)), `${label}: no real account or reading`).not.toMatch(real);
      forms.add(await form(page));
      await picture(page).scrollIntoViewIfNeeded();
      const box = await rect(picture(page));
      expect(box.width, label).toBeGreaterThan(20);
      expect(box.left, label).toBeGreaterThanOrEqual(-1);
      expect(box.right, label).toBeLessThanOrEqual(size.width + 1);
    }
    expect(forms.size, 'six surfaces, six pictures').toBe(surfaces.length);
    expect(await outside(page, '[data-settings-pane="tray"]')).toEqual([]);
  });

  test('SP-50 the pictures follow the state of the sample, and a missing reading is never zero', async ({ page }) => {
    await openAt(page, 'tray');
    for (const [, label] of surfaces) {
      await choose(page, label);
      await sample(page, 'low');
      await shows(page, /\b8%/, label);
      await sample(page, 'stale');
      await shows(page, /\b45%/, label);
      expect(await says(picture(page)), `${label}: stale`).toMatch(/stale/i);
      await sample(page, 'missing');
      await expect.poll(() => says(picture(page)), `${label}: missing`).toMatch(/not available/i);
      expect(await says(picture(page)), `${label}: missing`).not.toMatch(/\d\s?%/);
      await sample(page, 'sign_in_needed');
      await expect.poll(() => says(picture(page)), `${label}: sign-in`).toMatch(/sign-in needed/i);
      expect(await says(picture(page)), `${label}: sign-in`).not.toMatch(/\d\s?%/);
      expect(await says(picture(page)), label).not.toMatch(real);
    }
  });

  test('SP-51 the picture of a widget follows a choice before its save ends, and no other surface does', async ({ page }) => {
    await openAt(page, 'tray', { holdSaves: true });
    const tray = pane(page, 'tray'), percentages = tray.getByLabel('Percentages', { exact: true });
    await choose(page, 'Widgets');
    await tray.locator('[data-surface-select]').selectOption('desk');
    await shows(page, /\b8%/, 'left');
    await percentages.selectOption('used');
    await shows(page, /\b92%/, 'used');
    await hides(page, /\b8%/, 'used');
    await expect.poll(async () => (await sent(page, 'save_surface_preferences')).length).toBe(1);
    // The save still waits. It holds the whole widget with one change, and nothing of the panel.
    expect((await sent(page, 'save_surface_preferences'))[0]!.surface).toEqual({
      id: 'desk', kind: 'widget', name: 'Desk widget', enabled: true, scope: { profiles: [], providers: [], limits: [] }, metrics: { showPercent: true, showReset: true, showTools: true, showAge: true }, order: [], hidden: [],
      direction: 'used', density: 'compact', view: 'compact', columns: 1, pageSize: 4, cycleEnabled: false, cycleSeconds: 10, paceState: true, paceMark: true, paceProjection: true, accent: 'neutral', monitor: null, bounds: { x: 80, y: 80, width: 420, height: 520 },
    });
    await choose(page, 'Tray panel');
    await shows(page, /\b8%/, 'left');
    await hides(page, /92%/, 'the panel');
    await choose(page, 'Widgets');
    await shows(page, /\b92%/, 'the widget keeps its own choice');
  });

  test('SP-51 the picture of the panel follows a choice before its save ends', async ({ page }) => {
    await openAt(page, 'tray', { holdSaves: true });
    await choose(page, 'Tray panel');
    const percentages = pane(page, 'tray').getByLabel('Percentages', { exact: true });
    await percentages.selectOption('used');
    await shows(page, /\b92%/, 'used');
    await hides(page, /\b8%/, 'used');
    await expect.poll(async () => (await sent(page, 'save_surface_preferences')).map(args => { const { id, direction } = args.surface as { id: string; direction: string }; return [id, direction]; })).toEqual([['panel', 'used']]);
    await percentages.selectOption('remaining');
    await shows(page, /\b8%/, 'left');
  });

  test('SP-51 a choice that cannot be saved leaves the picture as it was', async ({ page }) => {
    await openAt(page, 'tray', { refuse: ['save_surface_preferences'] });
    await choose(page, 'Tray panel');
    await pane(page, 'tray').getByLabel('Percentages', { exact: true }).selectOption('used');
    await expect(pane(page, 'tray').getByRole('alert')).toBeVisible();
    await shows(page, /\b8%/, 'left');
    await expect(pane(page, 'tray').getByLabel('Percentages', { exact: true })).toHaveValue('remaining');
  });

  test('SP-51 the picture of the icon follows the percentage beside it before the save ends', async ({ page }) => {
    await openAt(page, 'tray', { holdSaves: true });
    await choose(page, 'Tray icon');
    await shows(page, /\b8%/, 'beside the icon');
    await toggle(pane(page, 'tray'), 'Show the percentage beside the icon').click();
    await hides(page, /8%/, 'beside the icon');
    await expect.poll(async () => (await sent(page, 'save_tray_preferences')).map(args => (args.preferences as { label: boolean }).label)).toEqual([false]);
  });

  test('SP-51 the percentage beside the icon goes and comes back', async ({ page }) => {
    await openAt(page, 'tray');
    await choose(page, 'Tray icon');
    const beside = toggle(pane(page, 'tray'), 'Show the percentage beside the icon');
    await beside.click();
    await hides(page, /8%/, 'beside the icon');
    await expect(beside).not.toBeChecked();
    await beside.click();
    await shows(page, /\b8%/, 'beside the icon');
  });
});

test.describe('Sharing', () => {
  const names = { rank: 'Rank', public_profile: 'Public profile', private_sync: 'Your website', leagues: 'Leagues', weather: 'Weather' } as const;
  const row = (page: Page, id: keyof typeof names) => pane(page, 'sharing').locator(`[data-sharing="${id}"]`);
  const state = (page: Page, id: keyof typeof names) => row(page, id).getByRole('switch', { name: names[id], exact: true });
  /** Closes a question that stays open to show why it failed. */
  const leave = async (page: Page) => { if (await dialog(page).count()) await page.keyboard.press('Escape'); await expect(dialog(page)).toHaveCount(0); };
  const rank = (page: Page) => page.locator('[data-workspace-view="rank"]');

  test('SP-60 every way out has a switch with its true state', async ({ page }) => {
    await openAt(page, 'sharing', { pages: { profile: { public: false } } });
    for (const [id, on] of [['rank', true], ['public_profile', false], ['private_sync', true], ['leagues', false], ['weather', true]] as const) await expect(state(page, id), id).toHaveAttribute('aria-checked', String(on));
    await expect(button(pane(page, 'sharing'), 'Stop all sharing')).toBeEnabled();
    expect(await sends(page), 'opening the list sends nothing').toEqual([]);
  });

  for (const id of Object.keys(names) as (keyof typeof names)[]) test(`SP-60 when the state of ${names[id]} is not known it is neither on nor off`, async ({ page }) => {
    await openAt(page, 'sharing', { pages: { sharing: { [id]: null } } });
    await expect(row(page, id)).toContainText('Not available');
    expect(await says(row(page, id))).not.toMatch(/\b(On|Off)\b/);
    // A switch has two states only, so even one that cannot be pressed would claim one of them.
    await expect(row(page, id).locator('[role="switch"], [role="checkbox"], input[type="checkbox"], [aria-checked], [aria-pressed]')).toHaveCount(0);
    for (const other of (Object.keys(names) as (keyof typeof names)[]).filter(other => other !== id)) await expect(state(page, other)).toHaveCount(1);
    await expect(button(pane(page, 'sharing'), 'Stop all sharing')).toBeEnabled();
  });

  const stops = { rank: ['begin_leaderboard', { kind: 'leave', confirmed: true }], private_sync: ['unlink_private_sync', { confirmed: true }] } as const;
  for (const id of ['rank', 'private_sync'] as const) {
    test(`SP-61 the switch of ${names[id]} asks, names what ends, and Cancel ends nothing`, async ({ page }) => {
      await openAt(page, 'sharing');
      await state(page, id).click();
      await expect(dialog(page)).toHaveAccessibleName(new RegExp(names[id], 'i'));
      await expect(dialog(page).locator('[data-fate="goes"]')).toContainText(names[id]);
      await expect(dialog(page).locator('[data-fate="stays"]')).toContainText('Everything on this computer');
      expect(await sends(page), 'nothing ends yet').toEqual([]);
      await button(dialog(page), 'Cancel').click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(state(page, id)).toHaveAttribute('aria-checked', 'true');
      await expect(state(page, id)).toBeFocused();
      expect(await sends(page)).toEqual([]);
    });

    test(`SP-61 a yes ends ${names[id]} with one command and nothing else`, async ({ page }) => {
      await openAt(page, 'sharing');
      await state(page, id).click();
      await button(dialog(page), /^(Stop|Leave|Unlink)\b.*/).click();
      await expect(state(page, id)).toHaveAttribute('aria-checked', 'false', { timeout: 10_000 });
      await expect(dialog(page)).toHaveCount(0);
      expect(await sends(page)).toEqual([stops[id]]);
      await expect(state(page, id === 'rank' ? 'private_sync' : 'rank'), 'the other one goes on').toHaveAttribute('aria-checked', 'true');
    });

    test(`SP-61 ${names[id]} stays on, and says so, when it could not end`, async ({ page }) => {
      await openAt(page, 'sharing', { refuse: [stops[id][0]] });
      await state(page, id).click();
      await button(dialog(page), /^(Stop|Leave|Unlink)\b.*/).click();
      await expect(page.getByRole('alert').filter({ visible: true }).first()).toHaveText(/\S/);
      await leave(page);
      await expect(state(page, id)).toHaveAttribute('aria-checked', 'true');
      await page.evaluate(() => { (window as unknown as SettingsWindow).settings.refuse.length = 0; });
      await state(page, id).click();
      await button(dialog(page), /^(Stop|Leave|Unlink)\b.*/).click();
      await expect(state(page, id), 'a second try ends it').toHaveAttribute('aria-checked', 'false', { timeout: 10_000 });
    });
  }

  test('SP-61 Rank is not off while the service has not said so', async ({ page }) => {
    await openAt(page, 'sharing', { leaveFails: true });
    await state(page, 'rank').click();
    await button(dialog(page), /^(Stop|Leave)\b.*/).click();
    await expect(page.getByRole('alert').filter({ visible: true }).first()).toHaveText(/\S/, { timeout: 10_000 });
    await leave(page);
    await expect(state(page, 'rank')).toHaveAttribute('aria-checked', 'true');
  });

  test('SP-61 turning on Rank opens its own consent and sends nothing', async ({ page }) => {
    await openAt(page, 'sharing', { pages: { member: 'not_joined' } });
    await expect(state(page, 'rank')).toHaveAttribute('aria-checked', 'false');
    await state(page, 'rank').click();
    await expect(rank(page)).toBeVisible();
    await expect(rank(page).locator('[data-rank-join]')).toBeVisible();
    expect(await sends(page)).toEqual([]);
    await navigate(page, 'settings');
    await expect(state(page, 'rank'), 'a look at the consent joins nothing').toHaveAttribute('aria-checked', 'false');
  });

  for (const on of [false, true]) test(`SP-61 the switch of Leagues, ${on ? 'on' : 'off'}, opens Leagues, where each league has its own answer`, async ({ page }) => {
    await openAt(page, 'sharing', { pages: { sharing: { leagues: on } } });
    await expect(state(page, 'leagues')).toHaveAttribute('aria-checked', String(on));
    await state(page, 'leagues').click();
    await expect(rank(page)).toBeVisible();
    await expect(rank(page).locator('[data-scene="leagues"]')).toHaveAttribute('aria-pressed', 'true');
    expect(await sends(page)).toEqual([]);
    await navigate(page, 'settings');
    await expect(state(page, 'leagues')).toHaveAttribute('aria-checked', String(on));
  });

  test('SP-61 turning on the website opens its link in Connection and sends nothing', async ({ page }) => {
    await openAt(page, 'sharing', { website: 'not_linked', pages: { sharing: { private_sync: false } } });
    await state(page, 'private_sync').click();
    await isOpen(page, 'connection');
    await expect(website(page)).toBeInViewport();
    await expect(button(website(page), 'Sign in with GitHub')).toBeInViewport();
    expect(await sends(page)).toEqual([]);
  });

  test('SP-61 the switch of Public profile ends it with one command, and shows what it shares before it starts', async ({ page }) => {
    await openAt(page, 'sharing', { pages: { profile: { public: true } } });
    await state(page, 'public_profile').click();
    await expect(state(page, 'public_profile')).toHaveAttribute('aria-checked', 'false');
    expect(await sends(page)).toEqual([['set_public_profile', { public: false }]]);
    await state(page, 'public_profile').click();
    await expect(dialog(page)).toHaveAccessibleName('Public profile');
    await expect(dialog(page).getByRole('list', { name: 'Shown', exact: true })).toContainText('Tokens by day and tool');
    expect(await sends(page), 'starting it needs one more answer').toHaveLength(1);
    await dialog(page).getByRole('switch', { name: 'Public profile', exact: true }).click();
    await expect.poll(() => sends(page)).toEqual([['set_public_profile', { public: false }], ['set_public_profile', { public: true }]]);
    await page.keyboard.press('Escape');
    await expect(state(page, 'public_profile')).toHaveAttribute('aria-checked', 'true');
  });

  test('SP-61 a public profile that could not end stays on and says so', async ({ page }) => {
    await openAt(page, 'sharing', { pages: { profile: { public: true, fails: true } } });
    await state(page, 'public_profile').click();
    await expect(page.getByRole('alert').filter({ visible: true }).first()).toHaveText(/\S/);
    await leave(page);
    await expect(state(page, 'public_profile')).toHaveAttribute('aria-checked', 'true');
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
    await expect(step.locator('.backup-receipt')).toContainText('Backup saved and authenticated.');
    await expect(data(page).locator('input[type="password"]'), 'the form is gone').toHaveCount(0);
    await button(step, 'Done').click();
    await expect(step).toHaveCount(0);
    await expect(button(data(page), 'Create a backup'), 'the focus returns').toBeFocused();
    expect(await sent(page, 'create_backup')).toHaveLength(1);
    await button(data(page), 'Create a backup').click();
    await expect(step.locator('.backup-receipt'), 'the next backup starts from the beginning').toHaveCount(0);
    for (const field of ['#backup-password', '#backup-confirmation']) await expect(step.locator(field)).toHaveValue('');
  });

  for (const [open, fields] of [['Create a backup', ['#backup-password', '#backup-confirmation']], ['Inspect a backup', ['#backup-inspection-password']]] as const) test(`SP-70 Escape and Cancel leave "${open}" and forget the password`, async ({ page }) => {
    await openAt(page, 'data');
    for (const leave of ['Escape', 'Cancel']) {
      await button(data(page), open).click();
      const step = dialog(data(page));
      for (const field of fields) await step.locator(field).fill(password);
      if (leave === 'Escape') await page.keyboard.press('Escape'); else await button(step, 'Cancel').last().click();
      await expect(step).toHaveCount(0);
      await expect(button(data(page), open), `${leave}: the focus returns`).toBeFocused();
      await button(data(page), open).click();
      for (const field of fields) await expect(step.locator(field), `${leave}: no password stays in ${field}`).toHaveValue('');
      await page.keyboard.press('Escape');
    }
    expect([...await sent(page, 'create_backup'), ...await sent(page, 'inspect_backup')]).toEqual([]);
  });

  test('SP-71 a wrong password stays in the dialog and replaces nothing', async ({ page }) => {
    await openAt(page, 'data', { pages: { errors: { inspect_backup: 'backup_authentication_failed' } } });
    await button(data(page), 'Inspect a backup').click();
    const step = dialog(data(page));
    await step.locator('#backup-inspection-password').fill(password);
    await button(step, 'Inspect backup').click();
    await expect(step.locator('#backup-inspection-error')).toHaveText(/password/i);
    await expect(step.locator('#backup-inspection-error')).not.toHaveText(/damaged/i);
    await expect(step.locator('#backup-inspection-password')).toHaveValue('');
    await expect(step.locator('#backup-inspection-password')).toBeFocused();
    await expect(step, 'the dialog stays open').toHaveCount(1);
    expect(await sent(page, 'prepare_restore_preview')).toEqual([]);
    expect(await sent(page, 'apply_restore')).toEqual([]);
  });

  // A list that opens behind the dialog takes no press.
  test('SP-71 an older backup can be chosen inside the dialog', async ({ page }) => {
    const [newest, older] = ['openusage-backup-Synthetic1234567.oubackup', 'openusage-backup-Synthetic7654321.oubackup'] as const;
    await openAt(page, 'data', { backups: [newest, older] });
    await button(data(page), 'Inspect a backup').click();
    const step = dialog(data(page)), file = step.locator('#backup-file');
    await expect(file).toHaveText(newest);
    await file.click();
    await page.getByRole('option', { name: older, exact: true }).click();
    await expect(file).toHaveText(older);
    await expect(page.getByRole('option')).toHaveCount(0);
    await step.locator('#backup-inspection-password').fill(password);
    await button(step, 'Inspect backup').click();
    await expect.poll(async () => (await sent(page, 'inspect_backup')).map(args => args.fileName)).toEqual([older]);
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
    await expect(dialog(page), 'the dialog closes').toHaveCount(0);
    await expect(result).toBeFocused();
    expect(await sent(page, 'apply_restore')).toHaveLength(1);

    // Undo belongs to this restore. The list of saved copies starts with another one.
    await button(result, /^Undo( restore)?$/).click();
    await expect(page.locator('.restore-comparison [data-restore-count]')).toHaveText(['3', '2', '1', '0', '2', '2']);
    expect(await sent(page, 'prepare_checkpoint_restore_preview')).toEqual([{ checkpointId: '00000090-7777-4777-8777-777777777777' }]);
    await expect(page.locator('.restore-preview')).toHaveAttribute('data-source-checkpoint-id', '00000090-7777-4777-8777-777777777777');
    await expect(button(page, 'Restore records')).toBeDisabled();
    expect(await sent(page, 'apply_restore'), 'the comparison replaces nothing').toHaveLength(1);
    await page.locator('#restore-confirmed').check();
    await button(page, 'Restore records').click();
    await expect.poll(async () => (await sent(page, 'apply_restore')).at(-1)).toEqual({ previewId: '00000095-7777-4777-8777-777777777777', confirmed: true });
    expect(await sent(page, 'apply_restore')).toHaveLength(2);
    await expect(dialog(page)).toHaveCount(0);
  });

  test('SP-71 the list of saved copies stays reachable for a later Undo', async ({ page }) => {
    await openAt(page, 'data');
    await button(data(page), 'Undo a restore').click();
    await expect(page.locator('#restore-checkpoint')).toBeVisible();
    expect((await sent(page, 'list_restore_checkpoints')).length).toBeGreaterThan(0);
    expect(await sent(page, 'apply_restore')).toEqual([]);
  });
});

test.describe('Connection', () => {
  const connection = (page: Page) => pane(page, 'connection');
  const finish = (page: Page, how: 'ready' | 'unavailable' | 'unverified') => page.evaluate(how => { const { settings } = window as unknown as SettingsWindow; settings.download = how; settings.finish(); }, how);
  const percents = (page: Page) => page.locator('body').evaluate(body => (body as HTMLElement).innerText.match(/\d[\d.]*\s?%/g) ?? []);
  /** Nothing anywhere claims how far the download is. */
  const noProgress = async (page: Page, before: string[]) => {
    expect(await percents(page), 'no new percentage').toEqual(before);
    await expect(page.locator('progress[value], meter[value], [role="progressbar"][aria-valuenow]').filter({ visible: true })).toHaveCount(0);
  };
  const ask = async (page: Page) => { await button(connection(page), 'Download Codex').click(); await expect(dialog(page)).toHaveAccessibleName(/^Download Codex/); };

  test('SP-82 the link of the website is in Connection', async ({ page }) => {
    await openAt(page, 'connection');
    await expect(website(page)).toContainText('Linked browsers');
    for (const name of ['Sync now', 'Show QR code', 'Copy link']) await expect(button(website(page), name)).toBeEnabled();
    await expect(button(website(page), /^Unlink( this desktop)?$/)).toBeEnabled();
    expect(await sends(page), 'opening it sends nothing').toEqual([]);
    await page.reload();
    await settingsLink(page).click();
    await expect(page.locator('[data-settings-tile="website"], [data-settings-pane="website"]')).toHaveCount(0);
  });

  test('SP-82 nothing goes to the website before the person has seen its sources and fields (OU-SYNC-004)', async ({ page }) => {
    await openAt(page, 'connection', { website: 'unreviewed' });
    await expect(website(page)).toContainText('Waiting for your choice');
    await website(page).getByText('Leave something out', { exact: true }).click();
    for (const fields of [/Quota used and reset times/, /Daily tokens by model/, /This week in your leagues/]) await expect(website(page)).toContainText(fields);
    await toggle(website(page), 'Codex').click();
    await expect(toggle(website(page), 'Codex')).not.toBeChecked();
    expect(await sends(page), 'a choice before the first upload waits for Start sharing').toEqual([]);
    await button(website(page), 'Start sharing').click();
    await expect(button(website(page), 'Start sharing')).toHaveCount(0);
    expect(await sends(page)).toEqual([['set_private_sync_sharing', { hiddenAccounts: [], hiddenTools: ['codex'], hideLeagues: false }]]);
  });

  test('SP-82 sharing less applies at once, and sharing more asks first', async ({ page }) => {
    await openAt(page, 'connection');
    await website(page).getByText('Leave something out', { exact: true }).click();
    const codex = toggle(website(page), 'Codex');
    await codex.click();
    await expect(codex).not.toBeChecked();
    const less = ['set_private_sync_sharing', { hiddenAccounts: [], hiddenTools: ['codex'], hideLeagues: false }], more = ['set_private_sync_sharing', { hiddenAccounts: [], hiddenTools: [], hideLeagues: false }];
    await expect.poll(() => sends(page)).toEqual([less]);
    await codex.click();
    await expect(dialog(page)).toContainText('Codex');
    await expect(dialog(page), 'the question names what more goes out').toContainText(/Daily tokens by model/);
    expect(await sends(page)).toEqual([less]);
    await button(dialog(page), 'Cancel').click();
    await expect(codex).not.toBeChecked();
    expect(await sends(page)).toEqual([less]);
    await codex.click();
    await button(dialog(page), 'Share').click();
    await expect(codex).toBeChecked();
    expect(await sends(page)).toEqual([less, more]);
  });

  test('SP-82 a choice that cannot be saved goes back and says so', async ({ page }) => {
    await openAt(page, 'connection', { refuse: ['set_private_sync_sharing'] });
    await website(page).getByText('Leave something out', { exact: true }).click();
    await toggle(website(page), 'Codex').click();
    await expect(website(page).getByRole('alert')).toHaveText(/\S/);
    await expect(toggle(website(page), 'Codex')).toBeChecked();
  });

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
    const before = await percents(page);
    await ask(page);
    const start = button(dialog(page), 'Download');
    await start.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    const running = page.getByRole('status').filter({ hasText: /Downloading/ });
    await expect(running).toBeVisible();
    await noProgress(page, before);
    // Every control that still offers the download is pressed, also outside the dialog. Inside it every button is, whatever its name.
    const press = () => page.evaluate(() => { for (const node of document.querySelectorAll<HTMLButtonElement>('button:enabled')) if (node.checkVisibility() && (node.closest('dialog, [role="dialog"], [role="alertdialog"]') || /download|try again|get codex/i.test(node.getAttribute('aria-label') ?? node.textContent!))) node.click(); });
    await press();
    await page.keyboard.press('Escape');
    await press();
    if (await start.count() && await start.isEnabled()) await start.click();
    expect(await sent(page, 'prepare_provider_connection')).toHaveLength(1);
    await noProgress(page, before);
    await finish(page, 'ready');
    await expect(connection(page).getByText('Ready to sign in', { exact: true })).toBeVisible();
    expect(await sent(page, 'prepare_provider_connection')).toHaveLength(1);
  });

  test('SP-81 state three, ready: Codex is approved, and the next step adds an account', async ({ page }) => {
    await openAt(page, 'connection', { download: 'waits' });
    const before = await percents(page);
    await ask(page);
    await button(dialog(page), 'Download').click();
    await expect.poll(async () => (await sent(page, 'prepare_provider_connection')).length).toBe(1);
    await finish(page, 'ready');
    await expect(connection(page).getByText('Ready to sign in', { exact: true })).toBeVisible();
    await expect(button(connection(page), 'Download Codex')).toHaveCount(0);
    await noProgress(page, before);
    await button(page, 'Add a Codex account').click();
    await expect(page.locator('[data-workspace-view="accounts"]')).toBeVisible();
    await expect(dialog(page).locator('#profile-label').or(page.locator('#profile-label'))).toBeVisible();
    await expect(page.locator('#profile-label')).toBeEnabled();
    expect((await sends(page)).map(([command]) => command), 'no sign-in starts by itself').toEqual(['prepare_provider_connection']);
  });

  test('SP-81 state four, not finished: it says so, and a second try reaches the end', async ({ page }) => {
    await openAt(page, 'connection', { download: 'waits' });
    const before = await percents(page);
    await ask(page);
    await button(dialog(page), 'Download').click();
    await expect.poll(async () => (await sent(page, 'prepare_provider_connection')).length).toBe(1);
    await finish(page, 'unavailable');
    const failed = page.getByRole('alert').filter({ hasText: /did not finish/i });
    await expect(failed).toBeVisible();
    await noProgress(page, before);
    await page.evaluate(() => { (window as unknown as SettingsWindow).settings.download = 'ready'; });
    await button(page, 'Try again').click();
    await expect(connection(page).getByText('Ready to sign in', { exact: true })).toBeVisible();
    await expect(failed).toHaveCount(0);
    expect(await sent(page, 'prepare_provider_connection')).toHaveLength(2);
  });

  test('SP-81 state five, refused: a file that fails its check did not run', async ({ page }) => {
    await openAt(page, 'connection', { download: 'waits' });
    const before = await percents(page);
    await ask(page);
    await button(dialog(page), 'Download').click();
    await expect.poll(async () => (await sent(page, 'prepare_provider_connection')).length).toBe(1);
    await finish(page, 'unverified');
    const refused = page.getByRole('alert').filter({ hasText: /did not run|was not run|nothing ran/i });
    await expect(refused).toBeVisible();
    await expect(refused).toContainText(/check|verif/i);
    await expect(connection(page).getByText('Ready to sign in', { exact: true })).toHaveCount(0);
    await expect(button(page, 'Add a Codex account')).toHaveCount(0);
    await noProgress(page, before);
    // Nothing approves the file, starts it or signs in with it.
    expect((await sends(page)).map(([command]) => command)).toEqual(['prepare_provider_connection']);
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

  /** The controls that Tab must reach, found without Tab. A group that the arrow keys walk is one stop. */
  const stops = (page: Page, id: Section) => pane(page, id).evaluate(root => {
    const groups = '[role="radiogroup"], [role="tablist"], [role="toolbar"], [role="grid"], [role="listbox"], [role="menu"]', found = new Set<Element>();
    for (const node of root.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary, [contenteditable="true"], [role="switch"], [role="slider"], [role="checkbox"], [role="combobox"], [tabindex="0"]')) {
      if (!node.checkVisibility({ visibilityProperty: true }) || node.matches(':disabled, [aria-disabled="true"]') || node.closest('[inert], [aria-hidden="true"]') || !node.getClientRects().length) continue;
      // This heading of the Codex part stays open, so it is no control.
      if (node.matches('summary[data-provider-settings]')) continue;
      found.add(node.closest(groups) ?? node);
    }
    const all = [...root.querySelectorAll('*')];
    return [...found].map(node => ({ at: all.indexOf(node), name: (node.getAttribute('aria-label') || node.textContent || node.id || node.localName).trim().slice(0, 40) }));
  });
  for (const [name, size] of [views[0]!, views[2]!]) test(`SP-91 Tab reaches every control of every section at ${name} size`, async ({ page }) => {
    test.slow();
    await openSettings(page, { ...size, plans: true });
    for (const [id, label] of sections) {
      await go(page, id);
      await key(page, id).focus();
      // How each control looks without the focus. A field can carry the line for the control inside it.
      await pane(page, id).evaluate(root => {
        const paint = (node: Element) => [node, node.parentElement!].map(part => { const s = getComputedStyle(part); return `${s.outlineStyle === 'none' || s.outlineWidth === '0px' ? '' : `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`} ${s.boxShadow} ${s.borderColor}`; }).join('|');
        Object.assign(window, { paint, rest: new Map([...root.querySelectorAll('*')].map(node => [node, paint(node)])) });
      });
      const reached = new Set<number>(), wrong: string[] = [];
      let inside = false, last = -1;
      for (let i = 0; i < 260; i++) {
        await page.keyboard.press('Tab');
        const at = await page.evaluate(async id => {
          const node = document.activeElement as HTMLElement | null, root = document.querySelector(`[data-settings-pane="${id}"]`)!;
          if (!node || !root.contains(node)) return null;
          await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => null)));
          const wrong: string[] = [], own = node.getBoundingClientRect();
          // What a person sees of it: the window, less every part that a scroller cuts.
          let { left, right, top, bottom } = own;
          [left, right, top, bottom] = [Math.max(0, left), Math.min(innerWidth, right), Math.max(0, top), Math.min(innerHeight, bottom)];
          for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
            const style = getComputedStyle(up), box = up.getBoundingClientRect();
            if (style.overflowX !== 'visible') { left = Math.max(left, box.left); right = Math.min(right, box.right); }
            if (style.overflowY !== 'visible') { top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom); }
          }
          if (right - left < Math.min(own.width, 16) - 1 || bottom - top < Math.min(own.height, 16) - 1) wrong.push('cut or out of view');
          else { const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2); if (!hit || !(node.contains(hit) || hit.contains(node) || hit.closest('label')?.contains(node))) wrong.push(`under ${hit?.localName}.${hit?.className}`); }
const { paint, rest } = window as unknown as { paint: (node: Element) => string; rest: Map<Element, string> }, ring = paint(node) !== rest.get(node);
          const group = node.closest('[role="radiogroup"], [role="tablist"], [role="toolbar"], [role="grid"], [role="listbox"], [role="menu"]');
          const all = [...root.querySelectorAll('*')];
          return { at: all.indexOf(group && root.contains(group) ? group : node), ring, time: node.matches('input[type="time"]'), wrong, name: (node.getAttribute('aria-label') || node.textContent || node.id || node.localName).trim().slice(0, 40) };
        }, id);
        if (at === null) { if (inside) break; continue; }
        inside = true;
        wrong.push(...at.wrong.map(what => `${at.name}: ${what}`));
        // In a field for a time the browser marks the hour or the minute that has the focus.
        if (!at.time && !at.ring) wrong.push(`${at.name}: no focus ring`);
        // A field for a time has more than one stop of its own.
        if (at.at !== last && reached.has(at.at)) break;
        reached.add(last = at.at);
      }
      const expected = await stops(page, id);
      expect(expected.length, `${label} has controls`).toBeGreaterThan(0);
      expect(expected.filter(stop => !reached.has(stop.at)).map(stop => stop.name), `${label}: not reached`).toEqual([]);
      expect(wrong, label).toEqual([]);
    }
  });

  test('SP-92 with reduced motion nothing moves while a section opens', async ({ page }) => {
    await openSettings(page);
    await isOpen(page, 'general');
    for (const [id, label] of [...sections.slice(1), sections[0]]) {
      // The watch starts before the press and goes on for forty frames after the section shows.
      const seen = await page.evaluate(async id => {
        const target = document.querySelector<HTMLElement>(`[data-settings-pane="${id}"]`)!, moved: string[] = [], tops = new Set<string>();
        const look = () => {
          for (const a of document.getAnimations()) if (a.playState === 'running' && Number(a.effect?.getComputedTiming().activeDuration) > 1) moved.push(((a.effect as KeyframeEffect).target as HTMLElement).className);
          if (!target.checkVisibility()) return false;
          const box = target.getBoundingClientRect(), style = getComputedStyle(target);
          tops.add([Math.round(box.left), Math.round(box.top + scrollY), style.opacity, style.transform, style.filter].join(' '));
          return true;
        };
        let shown = 0;
        look();
        document.querySelector<HTMLElement>(`[data-settings-tile="${id}"]`)!.click();
        for (let i = 0; i < 90 && shown < 40; i++) { await new Promise(requestAnimationFrame); if (look()) shown++; }
        return { shown, moved: [...new Set(moved)], places: tops.size };
      }, id);
      expect(seen, label).toEqual({ shown: 40, moved: [], places: 1 });
      await isOpen(page, id);
    }
  });

  test('SP-93 a section at rest draws nothing for two seconds (OU-DES-002, OU-ACC-007)', async ({ page }) => {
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
