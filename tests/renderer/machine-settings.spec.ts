import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountIds, openMachine, type MachineWindow, type Scenario } from './machine-fixture';
import { audit, focusRing, helperText, moving, outside, unnamed } from './machine-checks';
import { atRest, navigate, openPane } from './navigation';
import { board, downloads, exportColumns, services, site, type PagesScenario, type Service } from './pages-fixture';

// SC-061 part 3: Settings, exports, local access for other programs, sharing, backup and restore. Synthetic IPC only.
type Args = Record<string, unknown>;
const pane = (page: Page, id: string) => page.locator(`[data-settings-pane="${id}"]`);
const sent = (page: Page, command: string) => page.evaluate(command => (window as unknown as MachineWindow).machine.calls.filter(call => call.command === command).map(call => call.args), command) as Promise<Args[]>;
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
/** A choice can be a checkbox or a switch. */
const choice = (root: Locator, name: string | RegExp) => { const by = typeof name === 'string' ? { name, exact: true } : { name }; return root.getByRole('checkbox', by).or(root.getByRole('switch', by)); };
/** The state of a service or of the access stands in one word of its own. */
const state = (root: Locator, word: 'On' | 'Off') => root.getByText(word, { exact: true }).filter({ visible: true });
const isState = async (root: Locator, word: 'On' | 'Off') => { await expect(state(root, word)).toHaveCount(1); await expect(state(root, word === 'On' ? 'Off' : 'On')).toHaveCount(0); };
/** Allow access is closed, or it refuses. */
const tryPress = async (button: Locator) => { if (await button.isEnabled()) await button.click(); };
async function open(page: Page, id: Parameters<typeof openPane>[1], pages: PagesScenario = {}, scenario: Scenario = {}) {
  await openMachine(page, { pages, ...scenario });
  await navigate(page, 'settings');
  await expect(page.locator(`[data-settings-tile="${id}"]`)).toBeVisible();
  await openPane(page, id);
}

test.describe('Sharing (OU-SEC-023, OU-LEAGUE-004, AT-133)', () => {
  const row = (page: Page, id: Service) => pane(page, 'sharing').locator(`[data-sharing="${id}"]`);
  const names: Record<Service, string> = { rank: 'Rank', public_profile: 'Public profile', private_sync: 'Your website', leagues: 'Leagues', weather: 'Weather' };
  const stop = (page: Page) => pane(page, 'sharing').getByRole('button', { name: 'Stop all sharing', exact: true });
  const question = (page: Page) => page.getByRole('alertdialog', { name: 'Stop all sharing?', exact: true });
  const states = (page: Page) => Promise.all(services.map(async id => await state(row(page, id), 'On').count() ? id : null)).then(list => list.filter(Boolean));

  test('each way out has its own row with its state, its destination and its last send time', async ({ page }) => {
    await open(page, 'sharing');
    for (const id of services) await expect(row(page, id)).toContainText(names[id]);
    for (const id of ['rank', 'private_sync', 'weather'] as const) {
      await isState(row(page, id), 'On');
      await expect(row(page, id)).toContainText(new URL(id === 'private_sync' ? site : board).host);
      await expect(row(page, id)).toContainText(/Last sent.*Dec 19/s);
    }
    for (const id of ['public_profile', 'leagues'] as const) {
      await isState(row(page, id), 'Off');
      await expect(row(page, id)).not.toContainText('Last sent');
    }
    await expect(page.locator('[data-settings-tile="sharing"]')).toContainText('3 of 5 on');
  });

  test('a service that is on but sent nothing yet says so', async ({ page }) => {
    await open(page, 'sharing', { sharing: { public_profile: true } });
    await isState(row(page, 'public_profile'), 'On');
    await expect(row(page, 'public_profile')).toContainText('Not yet');
  });

  test('an unknown state is Not available, never Off, and can still be stopped', async ({ page }) => {
    await open(page, 'sharing', { sharing: { rank: null, private_sync: false, weather: false } });
    await expect(row(page, 'rank')).toContainText('Not available');
    for (const word of ['On', 'Off'] as const) await expect(state(row(page, 'rank'), word)).toHaveCount(0);
    await expect(page.locator('[data-settings-tile="sharing"]')).not.toContainText('0 of 5');
    await expect(stop(page)).toBeEnabled();
  });

  test('a list that does not load is an error with another try, not a quiet Off', async ({ page }) => {
    await open(page, 'sharing', { errors: { load_sharing_overview: 'storage_unavailable' } });
    await expect(pane(page, 'sharing').getByRole('alert')).toBeVisible();
    await expect(state(pane(page, 'sharing'), 'Off')).toHaveCount(0);
    await expect(pane(page, 'sharing')).not.toContainText('Nothing is shared');
    const before = (await sent(page, 'load_sharing_overview')).length;
    await pane(page, 'sharing').getByRole('button', { name: 'Try again', exact: true }).click();
    await expect.poll(async () => (await sent(page, 'load_sharing_overview')).length).toBeGreaterThan(before);
  });

  test('one action asks once, names what stops and what stays, and then stops everything', async ({ page }) => {
    await open(page, 'sharing');
    await stop(page).click();
    await expect(question(page).locator('[data-fate="goes"]')).toContainText('Rank');
    for (const id of ['private_sync', 'weather'] as const) await expect(question(page).locator('[data-fate="goes"]')).toContainText(names[id]);
    for (const id of ['public_profile', 'leagues'] as const) await expect(question(page).locator('[data-fate="goes"]')).not.toContainText(names[id]);
    await expect(question(page).locator('[data-fate="stays"]')).toContainText('Everything on this computer');
    await question(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(stop(page)).toBeFocused();
    expect(await sent(page, 'stop_all_sharing')).toEqual([]);
    await stop(page).click();
    await question(page).getByRole('button', { name: 'Stop all', exact: true }).click();
    await expect(question(page)).toHaveCount(0);
    expect(await sent(page, 'stop_all_sharing')).toEqual([{ confirmed: true }]);
    await expect.poll(() => states(page)).toEqual([]);
    for (const id of services) await isState(row(page, id), 'Off');
    await expect(pane(page, 'sharing')).toContainText('Nothing is shared');
    await expect(stop(page)).toBeDisabled();
    await expect(page.locator('[data-settings-tile="sharing"]')).not.toContainText('3 of 5');
  });

  test('a stop that did not reach every service names what is still on and can run again', async ({ page }) => {
    await open(page, 'sharing', { stop: { left: ['private_sync'] } });
    await stop(page).click();
    await question(page).getByRole('button', { name: 'Stop all', exact: true }).click();
    const alert = page.getByRole('alert').filter({ hasText: names.private_sync });
    await expect(alert).toBeVisible();
    await expect(pane(page, 'sharing')).not.toContainText('Nothing is shared');
    if (await question(page).count()) await page.keyboard.press('Escape');
    await expect.poll(() => states(page)).toEqual(['private_sync']);
    await expect(stop(page)).toBeEnabled();
  });

  test('a stop that failed changes no row', async ({ page }) => {
    await open(page, 'sharing', { stop: 'fails' });
    await stop(page).click();
    await question(page).getByRole('button', { name: 'Stop all', exact: true }).click();
    await expect(page.getByRole('alert').filter({ visible: true }).first()).toBeVisible();
    if (await question(page).count()) await page.keyboard.press('Escape');
    expect(await states(page)).toEqual(['rank', 'private_sync', 'weather']);
    await expect(pane(page, 'sharing')).not.toContainText('Nothing is shared');
  });

  test('Weather turns off for every account that votes, and on again only when asked (OU-INS-005)', async ({ page }) => {
    await open(page, 'sharing', {}, { workbench: true });
    const weather = row(page, 'weather').getByRole('switch', { name: 'Weather', exact: true });
    await expect(weather).toHaveAttribute('aria-checked', 'true');
    const votes = async () => (await sent(page, 'change_workbench')).filter(args => (args.action as { kind: string }).kind === 'weather').map(args => [args.profileId, (args.action as { enabled: boolean }).enabled]);
    await weather.click();
    await expect(weather).toHaveAttribute('aria-checked', 'false');
    await isState(row(page, 'weather'), 'Off');
    const everyone = (on: boolean) => accountIds.map(id => [id, on]).sort();
    await expect.poll(async () => (await votes()).sort()).toEqual(everyone(false));
    await weather.click();
    await expect(weather).toHaveAttribute('aria-checked', 'true');
    await expect.poll(async () => (await votes()).slice(accountIds.length).sort()).toEqual(everyone(true));
  });
});

test.describe('Local access for other programs over MCP (OU-PORT-002, AT-148)', () => {
  const mcp = (page: Page) => pane(page, 'connection').getByRole('region', { name: 'MCP access', exact: true });
  const openMcp = async (page: Page, pages: PagesScenario = {}) => { await open(page, 'connection', pages); await expect(mcp(page)).toBeVisible(); };
  const allow = (page: Page) => mcp(page).getByRole('button', { name: 'Allow access', exact: true });
  const handle = (page: Page, account: string) => mcp(page).getByRole('textbox', { name: `${account} handle`, exact: true });
  const fields = { status: 'Status', quota_windows: 'Limits and balances', observation_times: 'Reading times', source_states: 'Source states', budget_thresholds: 'Budget warnings' } as const;

  test('it starts off, with no account and no field chosen, and sends nothing', async ({ page }) => {
    await openMcp(page);
    await isState(mcp(page), 'Off');
    for (const name of ['Work', 'Personal', ...Object.values(fields)]) await expect(choice(mcp(page), name), name).not.toBeChecked();
    await expect(allow(page)).toBeDisabled();
    await choice(mcp(page), 'Work').click();
    await expect(allow(page), 'an account without a field').toBeDisabled();
    expect(await sent(page, 'save_mcp_settings')).toEqual([]);
  });

  // `openusage mcp` answers quota_windows with the windows and with each balance (CB-01), so the consent names both.
  test('each shared field has its exact name, and the one for limits also names balances', async ({ page }) => {
    await openMcp(page);
    const shared = mcp(page).getByRole('checkbox').filter({ visible: true });
    await expect(shared).toHaveCount(Object.keys(fields).length);
    for (const [index, name] of Object.values(fields).entries()) await expect(shared.nth(index)).toHaveAccessibleName(name);
    await expect(choice(mcp(page), 'Limits')).toHaveCount(0);
    // The words that a person sees say the same, and belong to that box.
    const seen = (name: string) => mcp(page).getByText(name, { exact: true }).filter({ visible: true });
    await expect(seen('Limits')).toHaveCount(0);
    for (const name of Object.values(fields)) {
      await seen(name).click();
      await expect(choice(mcp(page), name), name).toBeChecked();
    }
  });

  test('every field, alone, grants its own key and nothing else', async ({ page }) => {
    await openMcp(page);
    await choice(mcp(page), 'Work').click();
    await handle(page, 'Work').fill('work');
    const keys = Object.keys(fields) as (keyof typeof fields)[];
    for (const [index, key] of keys.entries()) {
      if (index) await choice(mcp(page), fields[keys[index - 1]!]).click();
      await choice(mcp(page), fields[key]).click();
      await mcp(page).getByRole('button', { name: index ? 'Save access' : 'Allow access', exact: true }).click();
      await expect.poll(async () => (await sent(page, 'save_mcp_settings')).map(args => args.fields)).toEqual(keys.slice(0, index + 1).map(one => [one]));
      await expect(choice(mcp(page), fields[key])).toBeChecked();
    }
  });

  test('Allow access grants exactly the chosen accounts, names and fields', async ({ page }) => {
    await openMcp(page);
    await choice(mcp(page), 'Work').click();
    await handle(page, 'Work').fill('work');
    await choice(mcp(page), 'Status').click();
    await choice(mcp(page), 'Limits and balances').click();
    await expect(handle(page, 'Personal')).toHaveCount(0);
    await allow(page).click();
    await isState(mcp(page), 'On');
    expect(await sent(page, 'save_mcp_settings')).toEqual([{ enabled: true, accounts: [{ profileId: accountIds[0], handle: 'work', budgetWarnPercent: null }], fields: ['status', 'quota_windows'], confirmed: true }]);
    await expect(mcp(page)).toContainText('openusage mcp');
  });

  test('a name that could give the account away is refused before anything is saved', async ({ page }) => {
    await openMcp(page);
    await choice(mcp(page), 'Work').click();
    await choice(mcp(page), 'Status').click();
    expect(await handle(page, 'Work').inputValue()).not.toMatch(/@|[0-9a-f]{8}-/);
    for (const name of ['person@example.test', 'My Work', accountIds[0], '']) {
      await handle(page, 'Work').fill(name);
      await tryPress(allow(page));
      expect(await sent(page, 'save_mcp_settings'), name).toEqual([]);
    }
    await handle(page, 'Work').fill('My Work');
    await tryPress(allow(page));
    await expect(handle(page, 'Work')).toHaveAttribute('aria-invalid', 'true');
  });

  test('a budget warning takes 1 to 100 percent', async ({ page }) => {
    await openMcp(page);
    await choice(mcp(page), 'Work').click();
    await handle(page, 'Work').fill('work');
    await choice(mcp(page), 'Budget warnings').click();
    const warn = mcp(page).getByRole('spinbutton', { name: 'Work budget warning', exact: true });
    await warn.fill('101');
    await tryPress(allow(page));
    expect(await sent(page, 'save_mcp_settings')).toEqual([]);
    await warn.fill('80');
    await allow(page).click();
    await expect.poll(async () => (await sent(page, 'save_mcp_settings')).map(args => args.accounts)).toEqual([[{ profileId: accountIds[0], handle: 'work', budgetWarnPercent: 80 }]]);
  });

  test('a saved grant shows, and one press takes all of it back at once', async ({ page }) => {
    await openMcp(page, { mcp: { on: true } });
    await isState(mcp(page), 'On');
    await expect(choice(mcp(page), 'Work')).toBeChecked();
    await expect(choice(mcp(page), 'Personal')).not.toBeChecked();
    await expect(handle(page, 'Work')).toHaveValue('work');
    await expect(choice(mcp(page), 'Source states')).not.toBeChecked();
    await mcp(page).getByRole('button', { name: 'Stop access', exact: true }).click();
    await isState(mcp(page), 'Off');
    expect(await sent(page, 'save_mcp_settings')).toEqual([{ enabled: false, accounts: [], fields: [], confirmed: true }]);
    await expect(choice(mcp(page), 'Work')).not.toBeChecked();
  });

  test('a refused stop still says On', async ({ page }) => {
    await openMcp(page, { mcp: { on: true, fails: true } });
    await mcp(page).getByRole('button', { name: 'Stop access', exact: true }).click();
    await expect(mcp(page).getByRole('alert')).toBeVisible();
    await isState(mcp(page), 'On');
  });
});

test.describe('Usage export (OU-UI-011, OU-CRYPT-014, AT-31)', () => {
  const start = (page: Page) => pane(page, 'data').getByRole('button', { name: 'Export usage', exact: true });
  const sheet = (page: Page) => dialog(page, 'Export usage');
  const save = (page: Page) => sheet(page).getByRole('button', { name: 'Save', exact: true });
  const writes = async (page: Page) => (await sent(page, 'export_local_usage')).filter(args => args.previewOnly !== true);
  async function openExport(page: Page, pages: PagesScenario = {}, scenario: Scenario = {}) {
    await open(page, 'data', pages, scenario);
    await expect(start(page)).toBeEnabled();
    await start(page).click();
    await expect(sheet(page)).toContainText('384 rows');
    await atRest(page);
  }

  test('the preview names the period, the columns, what is left out and the place of the file', async ({ page }) => {
    await openExport(page);
    const preview = (await sent(page, 'export_local_usage')).at(-1)!;
    expect(preview.previewOnly).toBe(true);
    expect(preview.overwrite ?? false).toBe(false);
    await expect(sheet(page).getByLabel('First day', { exact: true })).toHaveValue(String(preview.since));
    await expect(sheet(page).getByLabel('Last day', { exact: true })).toHaveValue(String(preview.until));
    for (const column of exportColumns) await expect(sheet(page)).toContainText(column);
    await expect(sheet(page)).toContainText(/Project names/);
    await expect(sheet(page)).toContainText(/not encrypted/i);
    await expect(sheet(page)).toContainText(downloads);
    await expect(sheet(page)).toContainText('openusage-local-usage-2026-12-20.csv');
    expect(await writes(page)).toEqual([]);
  });

  test('Cancel, Close and Escape write nothing and give the focus back', async ({ page }) => {
    await openExport(page);
    for (const end of ['Cancel', 'Close', 'Escape']) {
      if (!await sheet(page).isVisible()) await start(page).click();
      if (end === 'Escape') await page.keyboard.press('Escape'); else await sheet(page).getByRole('button', { name: end, exact: true }).click();
      await expect(sheet(page)).toBeHidden();
      await expect(start(page)).toBeFocused();
    }
    expect(await writes(page)).toEqual([]);
  });

  test('a new format or day makes a new preview, and Save writes exactly what the preview named', async ({ page }) => {
    await openExport(page);
    await sheet(page).getByRole('group', { name: 'Format', exact: true }).getByRole('button', { name: 'JSON', exact: true }).click();
    await sheet(page).getByLabel('First day', { exact: true }).fill('2026-12-01');
    await sheet(page).getByLabel('Last day', { exact: true }).fill('2026-12-10');
    await expect.poll(async () => { const { format, since, until, previewOnly } = (await sent(page, 'export_local_usage')).at(-1)!; return { format, since, until, previewOnly }; }).toEqual({ format: 'json', since: '2026-12-01', until: '2026-12-10', previewOnly: true });
    await expect(sheet(page)).toContainText('openusage-local-usage-2026-12-20.json');
    await save(page).click();
    await expect(pane(page, 'data').getByRole('status').filter({ hasText: 'openusage-local-usage-2026-12-20.json' }).or(sheet(page).getByRole('status').filter({ hasText: 'openusage-local-usage-2026-12-20.json' })).first()).toContainText(downloads);
    const [written, ...more] = await writes(page);
    expect(more).toEqual([]);
    expect(written).toMatchObject({ format: 'json', since: '2026-12-01', until: '2026-12-10', fileName: 'openusage-local-usage-2026-12-20.json', confirmed: true });
    expect(written!.overwrite ?? false).toBe(false);
  });

  test('a last day before the first day cannot be saved', async ({ page }) => {
    await openExport(page);
    await sheet(page).getByLabel('First day', { exact: true }).fill('2026-12-10');
    await sheet(page).getByLabel('Last day', { exact: true }).fill('2026-12-01');
    await expect(save(page)).toBeDisabled();
    expect((await sent(page, 'export_local_usage')).some(args => String(args.since) > String(args.until))).toBe(false);
  });

  for (const file of ['exists', 'appears'] as const) test(`a file that ${file === 'exists' ? 'is already there' : 'appears after the preview'} is replaced only after a second yes`, async ({ page }) => {
    await openExport(page, { exportFile: file });
    if (file === 'appears') await save(page).click();
    const replace = sheet(page).getByRole('button', { name: 'Replace file', exact: true });
    await expect(replace).toBeVisible();
    await expect(sheet(page)).toContainText(/already/i);
    expect((await writes(page)).filter(args => args.overwrite === true)).toEqual([]);
    await replace.click();
    await expect.poll(async () => (await writes(page)).at(-1)).toMatchObject({ overwrite: true, confirmed: true, fileName: 'openusage-local-usage-2026-12-20.csv' });
  });

  test('a failed save says so and never claims a file', async ({ page }) => {
    await openExport(page, { exportFails: 'insufficient_space' });
    await save(page).click();
    await expect(sheet(page).getByRole('alert')).toContainText(/space/i);
    await expect(page.getByRole('status').filter({ hasText: /saved/i })).toHaveCount(0);
  });

  test('it fits a phone, passes the accessibility rules and moves nothing with reduced motion', async ({ page }) => {
    for (const width of [1280, 360]) {
      await openExport(page, {}, { width, height: 780 });
      expect(await moving(page)).toEqual([]);
      expect(await outside(page, 'dialog[open]'), `${width}`).toEqual([]);
      await audit(page, `Export usage at ${width}`);
      expect(await focusRing(save(page))).toBe(true);
    }
    expect(await unnamed(page, ['dialog[open]', 'dialog[open] [aria-pressed=true]', 'dialog[open] input'])).toEqual([]);
  });
});

test.describe('Backup and restore', () => {
  const data = (page: Page) => pane(page, 'data');
  const password = (page: Page) => page.locator('#backup-password'), again = (page: Page) => page.locator('#backup-confirmation');
  async function fill(page: Page, first: string, second: string) {
    await page.locator('#backup-records').check();
    await password(page).fill(first);
    await again(page).fill(second);
    await data(page).locator('#backup-form button[type=submit]').click();
  }
  /** Inspects the synthetic backup and prepares its preview. */
  async function preview(page: Page) {
    await data(page).getByRole('button', { name: 'Inspect a backup', exact: true }).click();
    await page.locator('#backup-inspection-password').fill('a synthetic password');
    await page.getByRole('button', { name: 'Inspect backup', exact: true }).click();
    await page.getByRole('button', { name: 'Preview restore', exact: true }).click();
    await page.locator('#restore-preview-password').fill('a synthetic password');
    await page.getByRole('button', { name: 'Prepare preview', exact: true }).click();
  }

  test('different passwords stop before anything is written, keep both fields, and clear once they agree', async ({ page }) => {
    await open(page, 'data');
    await data(page).getByRole('button', { name: 'Create a backup', exact: true }).click();
    await fill(page, 'a synthetic password', 'a different password');
    const error = data(page).getByRole('alert');
    await expect(error).toHaveText(/passwords (are different|do not match)/);
    await expect(again(page)).toBeFocused();
    await expect(again(page)).toHaveAttribute('aria-invalid', 'true');
    expect(await again(page).evaluate(node => (node.getAttribute('aria-describedby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' '))).toMatch(/passwords/);
    await expect(password(page)).toHaveValue('a synthetic password');
    await expect(password(page)).not.toHaveAttribute('aria-invalid', 'true');
    expect(await sent(page, 'create_backup')).toEqual([]);
    await again(page).fill('a synthetic password');
    await expect(error).toHaveCount(0);
    await data(page).locator('#backup-form button[type=submit]').click();
    await expect(data(page).locator('.backup-receipt')).toContainText('.oubackup');
    expect((await sent(page, 'create_backup')).length).toBe(1);
  });

  test('a wrong password and a damaged file are two different errors', async ({ page }) => {
    for (const [code, says, not] of [['backup_authentication_failed', /password/i, /damaged/i], ['invalid_backup', /damaged|could not be read|could not read/i, /password/i]] as const) {
      await open(page, 'data', { errors: { inspect_backup: code } });
      await data(page).getByRole('button', { name: 'Inspect a backup', exact: true }).click();
      await page.locator('#backup-inspection-password').fill('a synthetic password');
      await page.getByRole('button', { name: 'Inspect backup', exact: true }).click();
      await expect(page.locator('#backup-inspection-error')).toHaveText(says);
      await expect(page.locator('#backup-inspection-error')).not.toHaveText(not);
      await expect(page.locator('#backup-inspection-password')).toHaveValue('');
    }
  });

  test('the comparison comes before the choice and names what ends', async ({ page }) => {
    await open(page, 'data');
    await preview(page);
    const table = page.locator('.restore-comparison');
    await expect(table.locator('[data-restore-count]')).toHaveText(['2', '3', '0', '1', '2', '2']);
    await expect(page.locator('.restore-preview')).toContainText(/monitoring/);
    await expect(page.locator('.restore-preview')).toContainText(/sign.in/);
    await expect(page.getByRole('button', { name: 'Restore records', exact: true })).toBeDisabled();
    expect(await sent(page, 'apply_restore')).toEqual([]);
    await atRest(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await atRest(page);
    expect(await outside(page, '[data-settings-pane="data"]')).toEqual([]);
    await audit(page, 'restore preview at 360');
  });

  test('records that changed after the preview are not replaced, and one press makes a new preview', async ({ page }) => {
    await open(page, 'data', { errors: { apply_restore: 'stale_restore_preview' } });
    await preview(page);
    await page.locator('#restore-confirmed').check();
    await page.getByRole('button', { name: 'Restore records', exact: true }).click();
    const error = page.locator('#restore-preview-error');
    await expect(error).toContainText(/changed/);
    await expect(error).toContainText(/[Nn]othing was (restored|replaced)|records stay/);
    await expect(error).toBeFocused();
    await expect(page.locator('.restore-comparison'), 'the old comparison is gone').toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Restore records', exact: true })).toHaveCount(0);
    await expect(page.locator('.restore-result')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^(Prepare|Make a new) preview$/ })).toBeEnabled();
  });

  test('the forms explain nothing but consent (AT-85, OU-DES-008)', async ({ page }) => {
    // What a backup holds, that nobody can recover its password, and what a restore ends are facts for consent.
    const consent = [/excluded/, /encrypted/i, /recover/, /characters/, /[Rr]estoring/, /monitoring/, /sign.in/, /include/, /profile homes/];
    await open(page, 'data');
    await data(page).getByRole('button', { name: 'Create a backup', exact: true }).click();
    expect(await helperText(page, '[data-settings-pane="data"]', consent), 'backup').toEqual([]);
    await data(page).getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('#backup-form')).toBeHidden();
    await preview(page);
    await expect(page.locator('.restore-comparison')).toBeVisible();
    expect(await helperText(page, '[data-settings-pane="data"]', consent), 'restore').toEqual([]);
  });
});

test.describe('Every section', () => {
  const panes = ['general', 'tray', 'time', 'accounts', 'tools', 'notifications', 'data', 'connection', 'sharing', 'privacy'] as const;
  // Required notices (OU-DES-008): where the key is, what a linked website receives, and what a removal deletes and keeps.
  const notices = [/key store protects/, /private file beside/, /Copying the workspace/, /Apps running under your account/, /encrypted copy of your account/, /website cannot read/, /cannot be undone/, /external backups remain/, /^Removes this desktop/];

  test('no helper text at rest (AT-85, OU-DES-003)', async ({ page }) => {
    await openMachine(page, { pages: {} });
    await navigate(page, 'settings');
    expect(await helperText(page, '[data-workspace-view="settings"]'), 'all settings').toEqual([]);
    const found: Record<string, string[]> = {};
    for (const id of panes) {
      if (!await page.locator(`[data-settings-tile="${id}"]`).count()) { found[id] = ['has no section']; continue; }
      await openPane(page, id);
      const text = await helperText(page, `[data-settings-pane="${id}"]`, notices);
      if (text.length) found[id] = text;
    }
    expect(found).toEqual({});
  });

  for (const id of panes) test(`${id} opens with and without data, fits both sizes and passes the accessibility rules`, async ({ page }) => {
    for (const scenario of [{ accounts: 'two', logs: 'year', pages: {} }, { accounts: 'none', logs: 'none', pages: { member: 'not_joined' } }] as Scenario[]) for (const width of [1280, 360]) {
      const where = `${id}, ${scenario.logs} logs, ${width}`;
      await openMachine(page, { ...scenario, width, height: 780 });
      await navigate(page, 'settings');
      await expect(page.locator(`[data-settings-tile="${id}"]`)).toBeVisible();
      await openPane(page, id);
      expect(await outside(page, '[data-workspace-view="settings"]'), where).toEqual([]);
      expect((await pane(page, id).innerText()).trim(), `${where} is blank`).not.toBe('');
      await audit(page, where);
    }
  });

  test('search finds sharing, exports and MCP', async ({ page }) => {
    await openMachine(page, { pages: {} });
    await navigate(page, 'settings');
    for (const [words, id] of [['stop all', 'sharing'], ['weather', 'sharing'], ['export', 'data'], ['mcp', 'connection']] as const) {
      await page.getByRole('searchbox', { name: 'Find a setting', exact: true }).fill(words);
      await expect(page.locator(`[data-settings-tile="${id}"]`), words).toHaveAttribute('data-match', 'true');
    }
  });
});
