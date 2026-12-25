import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountIds, commands, openMachine, type Scenario } from './machine-fixture';
import { audit, focusRing, focusState, helperText, moving, outside, unnamed } from './machine-checks';
import { atRest, navigate, openOptions, openReadingDetails } from './navigation';

// SC-061 part 3: the Accounts page. Synthetic IPC only. The owner judges the look side by side.
const [work, personal] = accountIds;
const accounts = (page: Page) => page.locator('[data-workspace-view="accounts"]');
const row = (page: Page, id: string) => page.locator(`[data-account-row="${id}"]`);
/** The row with its keys beside it. */
const card = (page: Page, id: string) => accounts(page).getByRole('listitem').filter({ has: page.locator(`[data-account-row="${id}"]`) });
const selected = (page: Page) => page.locator('[data-account-inspector] [data-profile-id]:not([hidden])');
const facts = (page: Page) => selected(page).locator('.inspector-facts-actions').getByRole('button', { name: 'Reading details', exact: true });
const signIn = /^(Sign in|Reconnect)$/;
/** The lights that are on in the shared dials and light bars. */
const lit = async (root: Locator) => await root.locator('.dial-tick[data-lit]').count()
  + await root.locator('.leds i').evaluateAll(bars => bars.filter(bar => bar.getBoundingClientRect().width > 0).length)
  + await root.locator('.led-steps i').evaluateAll(steps => steps.filter(step => { const light = getComputedStyle(step, '::after'); return light.content !== 'none' && Number(light.opacity) > 0; }).length);
async function open(page: Page, scenario: Scenario = {}) {
  await openMachine(page, scenario);
  await navigate(page, 'accounts');
  if (scenario.accounts !== 'none') await expect(row(page, work)).toBeVisible();
  await atRest(page);
}
async function choose(page: Page, id: string) {
  await row(page, id).click();
  await expect(selected(page)).toHaveAttribute('data-profile-id', id);
  await atRest(page);
}

test.describe('Offline accounts (B4, AT-44, OU-DATA-024)', () => {
  test('an offline row keeps its reading, says Offline and Stale, and asks for no sign-in', async ({ page }) => {
    await open(page, { connections: ['connected', 'offline'] });
    await expect(card(page, personal)).toContainText('Offline');
    await expect(card(page, personal)).toContainText('Stale');
    await expect(row(page, personal).locator('.account-row-usable')).toHaveText('8%');
    await expect(card(page, personal)).toContainText('77%');
    await expect(card(page, personal)).not.toContainText(/Disconnected|Not connected|Sign.in|Reconnect/);
    await expect(card(page, personal).getByRole('button', { name: signIn })).toHaveCount(0);
    await expect(card(page, work)).not.toContainText(/Offline|Stale/);
  });

  test('its details keep the time of the last reading and offer another try, not a sign-in', async ({ page }) => {
    await open(page, { connections: ['connected', 'offline'] });
    await choose(page, personal);
    await expect(selected(page)).toContainText('Offline');
    await expect(selected(page)).toContainText('Stale');
    await expect(selected(page)).not.toContainText(/Disconnected|Not connected/);
    await expect(selected(page).getByRole('button', { name: signIn })).toHaveCount(0);
    const details = await openReadingDetails(page);
    await expect(details).toContainText('Offline');
    await expect(details).toContainText(/9:00\sAM/);
    await page.keyboard.press('Escape');
    const before = (await commands(page)).length;
    await selected(page).getByRole('button', { name: 'Try again', exact: true }).click();
    await expect.poll(async () => (await commands(page)).slice(before).length).toBeGreaterThan(0);
    expect((await commands(page)).slice(before)).not.toContain('begin_profile_login');
  });

  test('a signed-out account beside it still offers a sign-in', async ({ page }) => {
    await open(page, { connections: ['authentication_required', 'offline'] });
    await expect(card(page, work).getByRole('button', { name: signIn })).toBeVisible();
    await expect(card(page, personal).getByRole('button', { name: signIn })).toHaveCount(0);
  });

  test('every account offline fits a phone and passes the accessibility rules', async ({ page }) => {
    await open(page, { connections: ['offline', 'offline'], width: 360, height: 780 });
    await expect(accounts(page).getByRole('button', { name: signIn })).toHaveCount(0);
    expect(await outside(page, '[data-workspace-view="accounts"]')).toEqual([]);
    await audit(page, 'offline list at 360');
    await choose(page, personal);
    await expect(selected(page).getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
    expect(await outside(page, '[data-workspace-view="accounts"]')).toEqual([]);
    await audit(page, 'offline details at 360');
  });
});

test.describe('A window that gets narrow or wide again (OU-UI-012, OU-UI-013, OU-ACC-001)', () => {
  const starts: { name: string; at: (page: Page) => Promise<Locator> }[] = [
    { name: 'a selected row', at: async page => { await choose(page, personal); return row(page, personal); } },
    { name: 'a row that is not selected', at: async page => row(page, personal) },
    { name: 'a control in the details', at: async page => facts(page) },
    { name: 'a control in the details of a chosen account', at: async page => { await choose(page, personal); return facts(page); } },
    { name: 'the head', at: async page => page.locator('[data-profile-add]') },
  ];
  for (const width of [900, 360]) for (const { name, at } of starts) test(`focus on ${name} stays on a control that shows, 1280 to ${width}`, async ({ page }) => {
    await open(page);
    const control = await at(page);
    await control.focus();
    await expect(control).toBeFocused();
    await page.setViewportSize({ width, height: 780 });
    await atRest(page);
    await expect.poll(() => focusState(page)).toBe('shown');
    await page.keyboard.press('Escape');
    await expect.poll(() => focusState(page)).toBe('shown');
    await row(page, work).focus();
    await expect(row(page, work)).toBeFocused();
  });

  test('details that open on a phone take the focus, and Escape gives it back to the row', async ({ page }) => {
    await open(page, { width: 360, height: 780 });
    await row(page, work).focus();
    await page.keyboard.press('Enter');
    await expect(selected(page).locator('[data-inspector-close]')).toBeVisible();
    await expect.poll(() => focusState(page)).toBe('shown');
    await page.keyboard.press('Escape');
    await expect(row(page, work)).toBeFocused();
  });

  test('a wide window opens the list and the details again and keeps the focus', async ({ page }) => {
    await open(page, { width: 360, height: 780 });
    await row(page, work).click();
    await facts(page).focus();
    await page.setViewportSize({ width: 1280, height: 850 });
    await atRest(page);
    await expect(facts(page)).toBeFocused();
    await expect(accounts(page).locator('[inert] [data-account-row], [data-account-inspector][inert]')).toHaveCount(0);
    await row(page, personal).focus();
    await expect(row(page, personal)).toBeFocused();
  });

  test('a name that is being typed stays in its field', async ({ page }) => {
    await open(page);
    await openOptions(page, work);
    await selected(page).locator('[data-profile-action="rename"]').click();
    const field = selected(page).getByRole('textbox').filter({ visible: true }).first();
    await field.fill('Work, new name');
    await page.setViewportSize({ width: 360, height: 780 });
    await atRest(page);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Work, new name');
    expect(await focusState(page)).toBe('shown');
  });

  test('no control is cut or out of reach while the window shrinks', async ({ page }) => {
    await open(page);
    for (const width of [1181, 1180, 900, 700, 480, 360]) {
      await page.setViewportSize({ width, height: 780 });
      await atRest(page);
      expect(await outside(page, '[data-workspace-view="accounts"]'), `${width}`).toEqual([]);
    }
  });
});

test.describe('Limits and resets', () => {
  for (const reset of ['due', 'passed'] as const) test(`a reset time that passed never confirms a reset (${reset})`, async ({ page }) => {
    await open(page, { pages: { reset } });
    for (const [id, five, week] of [[work, '62%', '41%'], [personal, '8%', '77%']] as const) {
      await expect(card(page, id)).toContainText('Reset due');
      await expect(card(page, id)).toContainText(five);
      await expect(card(page, id)).toContainText(week);
      await expect(card(page, id)).not.toContainText(/100%|Reset confirmed/);
    }
    await choose(page, personal);
    await expect(selected(page)).toContainText(/Reset due|Awaiting reset confirmation/);
    await expect(selected(page)).not.toContainText(/Reset confirmed/);
  });

  test('a reset that passes while the page is open does the same', async ({ page }) => {
    await open(page);
    await expect(accounts(page)).not.toContainText('Reset due');
    await page.clock.fastForward('03:00:00');
    await expect(card(page, work)).toContainText('Reset due');
    await expect(row(page, work).locator('.account-row-usable')).toHaveText('41%');
    await expect(card(page, work)).toContainText('62%');
    await expect(card(page, work)).not.toContainText(/Reset confirmed|100%/);
  });

  test('an account without a reading says Not available and never zero', async ({ page }) => {
    await open(page, { readings: false });
    for (const id of accountIds) {
      await expect(row(page, id).locator('.account-row-usable')).toHaveText('Not available');
      expect(await card(page, id).innerText()).not.toMatch(/(^|\D)0\s?%|\b0 left/);
      await choose(page, id);
      await expect(selected(page).locator('.inspector-facts')).toContainText('Not available');
      expect(await selected(page).locator('.inspector-facts').innerText()).not.toMatch(/(^|[\s$])0([.,]0+)?(%|\s|$)/);
    }
  });
});

test.describe('Prototype 4 details of one account', () => {
  const view = (page: Page, name: string) => selected(page).getByRole('group', { name: 'Account view', exact: true }).getByRole('button', { name, exact: true });

  test('the head names the columns Account, Least left and Limits', async ({ page }) => {
    await open(page);
    for (const name of ['Account', 'Least left', 'Limits']) await expect(accounts(page).getByText(name, { exact: true }).filter({ visible: true }).first(), name).toBeVisible();
  });

  test('one group shows Over time, Plan, Coverage and Credits, one at a time', async ({ page }) => {
    await open(page, { workbench: true, pages: { credits: true } });
    await choose(page, work);
    await expect(view(page, 'Over time')).toHaveAttribute('aria-pressed', 'true');
    for (const [name, words] of [['Plan', /\$20/], ['Coverage', /\S/], ['Credits', /2/], ['Over time', /\S/]] as const) {
      await view(page, name).click();
      await expect(view(page, name)).toHaveAttribute('aria-pressed', 'true');
      await expect(selected(page).getByRole('group', { name: 'Account view', exact: true }).locator('[aria-pressed=true]')).toHaveCount(1);
      await expect(selected(page)).toContainText(words);
      await atRest(page);
      expect(await outside(page, '[data-account-inspector]'), name).toEqual([]);
    }
  });

  test('the plan gives its price and renewal, and the credits their state', async ({ page }) => {
    await open(page, { workbench: true, pages: { credits: true } });
    await choose(page, work);
    await view(page, 'Plan').click();
    await expect(selected(page)).toContainText('$20');
    await expect(selected(page)).toContainText('Jan 1');
    await view(page, 'Credits').click();
    await expect(selected(page)).toContainText('Weekly reset');
    await expect(selected(page)).toContainText('Not available');
  });

  test('history has Day and Week, and credits that Codex did not send are Not available', async ({ page }) => {
    await open(page);
    await choose(page, work);
    const history = selected(page).getByRole('group', { name: /^History( range)?$/ });
    for (const name of ['Week', 'Day']) {
      await history.getByRole('button', { name, exact: true }).click();
      await expect(history.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
    }
    await view(page, 'Credits').click();
    await expect(selected(page)).toContainText('Not available');
    await expect(selected(page)).not.toContainText(/\b0 (reset )?credits/i);
  });
});

test.describe('Sign-in on every size (OU-UI-012, OU-UI-015)', () => {
  const start = async (page: Page) => {
    await choose(page, personal);
    await selected(page).getByRole('button', { name: 'Sign in', exact: true }).first().click();
  };
  const code = (page: Page) => page.getByLabel('Your sign-in code', { exact: true });
  for (const width of [1280, 360]) test(`the code shows in full, copies, and Cancel ends the wait, ${width}`, async ({ page }) => {
    await page.addInitScript(() => { const copied: string[] = []; Object.assign(window, { copied }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { copied.push(text); } } }); });
    await open(page, { connections: ['connected', 'authentication_required'], pages: { signIn: 'waits' }, width, height: 780 });
    await start(page);
    await expect(code(page)).toHaveValue('SYNT-1');
    expect(await code(page).evaluate((node: HTMLInputElement) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await page.getByRole('button', { name: 'Copy code', exact: true }).click();
    expect(await page.evaluate(() => (window as unknown as { copied: string[] }).copied)).toEqual(['SYNT-1']);
    await atRest(page);
    expect(await outside(page, '[data-workspace-view="accounts"]')).toEqual([]);
    await audit(page, `sign-in at ${width}`);
    await page.getByRole('button', { name: 'Cancel sign-in', exact: true }).click();
    await expect(code(page)).toHaveCount(0);
    expect(await commands(page)).toContain('cancel_profile_login');
    await expect.poll(() => focusState(page)).toBe('shown');
  });

  test('a code that ran out adds no account and gives a new code on request', async ({ page }) => {
    await open(page, { connections: ['connected', 'authentication_required'], pages: { signIn: 'expires' } });
    await start(page);
    await expect(selected(page)).toContainText('The code expired');
    await expect(code(page)).toHaveCount(0);
    await selected(page).getByRole('button', { name: 'Get a new code', exact: true }).click();
    await expect(code(page)).toHaveValue('SYNT-2');
  });

  test('Add account opens by keyboard, closes with Escape and gives the focus back', async ({ page }) => {
    for (const width of [1280, 360]) {
      await open(page, { width, height: 780 });
      const add = page.locator('[data-profile-add]');
      await add.focus();
      await page.keyboard.press('Enter');
      const tool = page.locator('#profile-provider');
      await expect(tool).toBeVisible();
      await atRest(page);
      expect(await outside(page, '[data-workspace-view="accounts"]'), `${width}`).toEqual([]);
      await audit(page, `Add account at ${width}`);
      await tool.focus();
      await page.keyboard.press('Escape');
      await expect(tool).toBeHidden();
      await expect(add).toBeFocused();
    }
  });
});

test.describe('Archived accounts', () => {
  test('a phone finds an archived account and brings it back', async ({ page }) => {
    await open(page, { pages: { archived: true }, width: 360, height: 780 });
    await page.locator('.archived-profiles > summary').click();
    const find = page.getByRole('searchbox', { name: 'Find archived account', exact: true });
    await find.fill('no such name');
    await expect(page.locator('.archived-profiles')).toContainText(/No (matching )?accounts/);
    await find.fill('old');
    await row(page, '99999999-9999-4999-8999-999999999999').click();
    await expect(selected(page)).toContainText('Archived');
    await atRest(page);
    expect(await outside(page, '[data-workspace-view="accounts"]')).toEqual([]);
    const back = selected(page).locator('[data-profile-action="restore"]');
    if (!await back.isVisible()) await selected(page).locator('[data-profile-action="options"]').click();
    await back.click();
    await expect.poll(() => commands(page)).toContain('set_profile_archived');
    await expect(page.locator('.archived-profiles')).toHaveCount(0);
  });
});

test.describe('Shared look, words and motion', () => {
  test('no helper text on any state of the page (AT-85, OU-DES-003)', async ({ page }) => {
    for (const scenario of [{}, { accounts: 'none' }, { connections: ['offline', 'authentication_required'] }, { readings: false }] as Scenario[]) {
      await open(page, scenario);
      expect(await helperText(page, '[data-workspace-view="accounts"]'), JSON.stringify(scenario)).toEqual([]);
    }
  });

  test('a first run offers the way in and holds no made-up numbers (OU-UI-033)', async ({ page }) => {
    for (const width of [1280, 360]) {
      await open(page, { accounts: 'none', logs: 'none', width, height: 780 });
      await expect(accounts(page).getByRole('button', { name: 'Add account', exact: true }).first()).toBeEnabled();
      await expect(accounts(page)).toContainText('No accounts');
      expect(await accounts(page).innerText()).not.toMatch(/\$0|(^|\D)0\s?%|\b0 tokens\b/);
      expect(await outside(page, '[data-workspace-view="accounts"]')).toEqual([]);
      await audit(page, `first run at ${width}`);
    }
  });

  test('its parts take every colour from the shared names and stay dark', async ({ page }) => {
    await open(page, { theme: 'light' });
    await choose(page, work);
    expect(await unnamed(page, ['[data-accounts-bar]', '[data-account-row][aria-pressed=true]', '[data-account-row][aria-pressed=false]', '[data-profile-add]', '[data-account-inspector]', '[data-account-inspector] .inspector-facts'])).toEqual([]);
  });

  test('the shared dials and light bars draw the limits', async ({ page }) => {
    await open(page);
    await expect(card(page, work).locator('.leds, .led-steps, .dial').first()).toBeVisible();
    await expect.poll(() => lit(card(page, work))).toBeGreaterThan(0);
    await open(page, { readings: false });
    await expect(row(page, work).locator('.account-row-usable')).toHaveText('Not available');
    await expect.poll(() => lit(card(page, work))).toBe(0);
  });

  test('the keyboard shows where it is, and reduced motion moves nothing', async ({ page }) => {
    await open(page);
    for (const at of [page.locator('[data-profile-add]'), row(page, personal), facts(page)]) expect(await focusRing(at), await at.innerText()).toBe(true);
    await row(page, work).focus();
    await page.keyboard.press('ArrowDown');
    await expect(row(page, personal)).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await moving(page)).toEqual([]);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.keyboard.press('Escape');
    await row(page, work).click();
    expect(await moving(page)).toEqual([]);
  });
});
