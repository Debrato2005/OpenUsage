import { expect, test, type Page } from '@playwright/test';
import { accountIds, commands, openMachine } from './machine-fixture';
import { audit, focusRing, helperText, outside } from './machine-checks';
import { atRest, navigate } from './navigation';

// CB-02: search in Accounts by name or returned email (OU-UI-005). Synthetic IPC only.
// `returnedEmail` is the email that the provider returned for this account. The field is absent when there is none.
type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
type Tauri = { __TAURI__: { core: { invoke: Invoke }; event?: unknown } };
type Fixture = Window & { search: { presentationMode: boolean | null; emit: (() => void) | null } };
type Account = { id: string; label: string; provider?: string; returnedEmail?: string; archived?: boolean };

// A field that is missing fails its case in seconds and names itself.
test.use({ actionTimeout: 5_000 });

const [work, personal] = accountIds;
const side = '77777777-7777-4777-8777-777777777777', agent = '88888888-8888-4888-8888-888888888888', old = '99999999-9999-4999-8999-999999999999';
const shared = 'Team.Shared@Example.invalid', former = 'former@example.invalid';
const names: Account[] = [{ id: work, label: 'Work' }, { id: personal, label: 'Personal' }, { id: side, label: 'Side work' }, { id: agent, label: 'Agent', provider: 'claude' }];
const emails: Account[] = [{ ...names[0]!, returnedEmail: 'alex.p@example.invalid' }, { ...names[1]!, returnedEmail: shared }, { ...names[2]!, returnedEmail: shared }, names[3]!,
  { id: old, label: 'Retired', returnedEmail: former, archived: true }];

/** `presentationMode` is null while the app cannot read the mode. Names then show until it can (SC-070 item 3). */
async function open(page: Page, accounts: Account[], { presentationMode = false, width = 1280 }: { presentationMode?: boolean | null; width?: number } = {}) {
  await openMachine(page, { width, height: 850 });
  await page.addInitScript(({ accounts, presentationMode }) => {
    const state = (window as unknown as Fixture).search = { presentationMode, emit: null } as Fixture['search'];
    const tauri = (window as unknown as Tauri).__TAURI__, inner = tauri.core.invoke;
    const profiles = { activeProfiles: accounts.filter(account => !account.archived).length,
      profiles: accounts.map(account => ({ environment: 'native', connectionState: 'connected', archived: false, provider: 'codex', authMode: 'device_code', ...account })) };
    const surfaces = () => ({ presentationMode: state.presentationMode, surfaces: [], summary: null });
    tauri.core.invoke = async (command, args = {}) => {
      if (command === 'list_profiles') { await inner(command, args); return structuredClone(profiles); }
      if (command === 'load_surfaces') { if (state.presentationMode === null) throw 'unavailable'; return surfaces(); }
      if (command === 'load_profile_quota' && !['2', '6'].includes(String(args.profileId)[0]!)) return null;
      return inner(command, args);
    };
    tauri.event = { listen: async (name: string, run: (event: { payload: unknown }) => void) => {
      if (name === 'openusage:monitoring') state.emit = () => run({ payload: { view: structuredClone(profiles), readings: [], routes: false } });
      return () => {};
    } };
  }, { accounts, presentationMode });
  await page.reload();
  await navigate(page, 'accounts');
  await expect(view(page).locator('[data-account-row]'), 'the page takes the list of accounts').toHaveCount(accounts.length);
  await atRest(page);
}
const view = (page: Page) => page.locator('[data-workspace-view="accounts"]');
const find = (page: Page) => view(page).getByRole('searchbox', { name: 'Find account', exact: true });
const archived = (page: Page) => view(page).getByRole('searchbox', { name: 'Find archived account', exact: true });
const openArchive = async (page: Page) => {
  if (!await archived(page).isVisible()) await page.locator('.archived-profiles > summary').click();
  await expect(archived(page)).toBeVisible();
};
const none = (page: Page) => view(page).getByText('No matching accounts', { exact: true }).filter({ visible: true });
const rows = (page: Page) => view(page).locator('[data-account-row]').filter({ visible: true }).evaluateAll(nodes => nodes.map(node => (node as HTMLElement).dataset.accountRow!));
const shows = (page: Page, ids: string[]) => expect.poll(async () => (await rows(page)).sort()).toEqual([...ids].sort());
/** How many match and how many there are, in the words of the other rosters ("10 of 18"). */
const counts = (page: Page, matching: number, total: number) => expect(view(page).getByRole('status').filter({ hasText: new RegExp(`^${matching} of ${total}\\b`) })).toBeVisible();
/** Any place that can show or read out a private text: words, names, titles and the value of a field. */
const holds = (page: Page, text: string) => page.evaluate(text => {
  const all = [...document.querySelectorAll('*')], places = [document.body.textContent ?? '', ...all.flatMap(node => [...node.attributes].map(attribute => attribute.value)),
    ...all.filter((node): node is HTMLInputElement => node instanceof HTMLInputElement).map(node => node.value)];
  return places.some(place => place.toLowerCase().includes(text.toLowerCase()));
}, text);

test.describe('CB-02 search by the name of an account (OU-UI-005)', () => {
  test('it finds a part of the name in any case, without the spaces around it, and counts', async ({ page }) => {
    await open(page, names);
    await expect(find(page)).toHaveCount(1);
    await shows(page, [work, personal, side, agent]);
    const order = await rows(page);
    await find(page).fill('  WORK ');
    await shows(page, [work, side]);
    await counts(page, 2, 4);
    expect(await rows(page)).toEqual(order.filter(id => id === work || id === side));
    // A provider without a match shows no empty group.
    await expect(view(page).locator('[data-accounts-provider-group]').filter({ visible: true })).toHaveCount(1);
    await find(page).fill('agent');
    await shows(page, [agent]);
    await counts(page, 1, 4);
    await find(page).fill('');
    await expect.poll(() => rows(page)).toEqual(order);
  });

  test('spaces alone are no search', async ({ page }) => {
    await open(page, names);
    await find(page).fill('   ');
    await shows(page, [work, personal, side, agent]);
    await expect(none(page)).toHaveCount(0);
  });

  test('no match says so, keeps the field, and never says that there are no accounts', async ({ page }) => {
    await open(page, names);
    await find(page).fill('no such name');
    await shows(page, []);
    await expect(none(page)).toBeVisible();
    await counts(page, 0, 4);
    await expect(find(page)).toBeFocused();
    await expect(view(page).getByText(/^No (active )?accounts$/).filter({ visible: true })).toHaveCount(0);
    await find(page).fill('');
    await expect(none(page)).toHaveCount(0);
    await shows(page, [work, personal, side, agent]);
  });

  test('it only looks: the open account, its details and the app stay as they are', async ({ page }) => {
    await open(page, names);
    await page.locator(`[data-account-row="${personal}"]`).click();
    const details = view(page).locator('[data-account-inspector] [data-profile-id]:not([hidden])');
    await expect(details).toHaveAttribute('data-profile-id', personal);
    await atRest(page);
    const before = await commands(page);
    await find(page).fill('side');
    await shows(page, [side]);
    await expect(details).toHaveAttribute('data-profile-id', personal);
    await find(page).fill('');
    await shows(page, [work, personal, side, agent]);
    await expect(page.locator(`[data-account-row="${personal}"]`)).toHaveAttribute('aria-pressed', 'true');
    expect(await commands(page)).toEqual(before);
  });

  test('the arrow keys move between the matches only', async ({ page }) => {
    await open(page, names);
    await find(page).fill('work');
    await shows(page, [work, side]);
    const [first, second] = await rows(page);
    await page.locator(`[data-account-row="${first}"]`).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(`[data-account-row="${second}"]`)).toBeFocused();
  });

  test('there is no such field without an active account, and the archive keeps its own', async ({ page }) => {
    await open(page, [{ id: old, label: 'Retired', archived: true }]);
    await expect(view(page).getByRole('heading', { name: 'No active accounts', exact: true })).toBeVisible();
    await expect(find(page)).toHaveCount(0);
    await page.locator('.archived-profiles > summary').click();
    await expect(view(page).getByRole('searchbox', { name: 'Find archived account', exact: true })).toBeVisible();
  });

  for (const width of [1280, 360]) test(`it fits ${width} px, takes the keyboard and says no more than its name`, async ({ page }) => {
    await open(page, names, { width });
    expect(await focusRing(find(page))).toBe(true);
    for (const words of ['work', 'no such name']) {
      await find(page).fill(words);
      await atRest(page);
      expect(await outside(page, '[data-workspace-view="accounts"]'), words).toEqual([]);
      expect(await helperText(page, '[data-workspace-view="accounts"]'), words).toEqual([]);
      await audit(page, `Find account, ${words}, ${width}`);
    }
  });
});

test.describe('CB-02 search by returned email (OU-UI-005, OU-FLEET-001, OU-PROJ-003)', () => {
  test('it finds a part of the email in any case, without the spaces around it', async ({ page }) => {
    await open(page, emails);
    await find(page).fill('  ALEX.P@example.INVALID ');
    await shows(page, [work]);
    await counts(page, 1, 4);
    await find(page).fill('alex.p');
    await shows(page, [work]);
    // An account without a returned email is no match, and its name still is.
    await find(page).fill('@');
    await shows(page, [work, personal, side]);
    await find(page).fill('agent');
    await shows(page, [agent]);
    await find(page).fill('nobody@example.invalid');
    await shows(page, []);
    await expect(none(page)).toBeVisible();
  });

  test('two accounts with one email stay two accounts', async ({ page }) => {
    await open(page, emails);
    const before = await commands(page);
    await find(page).fill(shared);
    await shows(page, [personal, side]);
    await counts(page, 2, 4);
    await expect(page.locator(`[data-account-row="${personal}"]`)).toContainText('Personal');
    await expect(page.locator(`[data-account-row="${side}"]`)).toContainText('Side work');
    expect(await commands(page)).toEqual(before);
    await page.locator(`[data-account-row="${side}"]`).click();
    await expect(view(page).locator('[data-account-inspector] [data-profile-id]:not([hidden])')).toHaveAttribute('data-profile-id', side);
    await expect(page.locator(`[data-account-row="${personal}"]`)).toHaveAttribute('aria-pressed', 'false');
  });

  test('the archive finds its accounts by returned email too', async ({ page }) => {
    await open(page, emails);
    await openArchive(page);
    const field = archived(page);
    await field.fill(' FORMER@ ');
    await expect(page.locator(`[data-account-row="${old}"]`)).toBeVisible();
    await field.fill('alex.p@');
    await expect(page.locator(`[data-account-row="${old}"]`)).toBeHidden();
    // Each field searches its own list.
    await shows(page, [work, personal, side, agent]);
  });

  test('Compare finds by the local name only', async ({ page }) => {
    await open(page, emails);
    await navigate(page, 'overview');
    await page.getByRole('group', { name: 'Views', exact: true }).getByRole('button', { name: 'Left', exact: true }).click();
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    const compare = page.locator('[data-quota-compare]'), field = compare.getByRole('searchbox', { name: 'Find account' });
    await expect(compare.getByRole('rowheader')).not.toHaveCount(0);
    await field.fill('work');
    await expect(compare.getByRole('rowheader', { name: 'Work', exact: true })).toBeVisible();
    for (const email of ['alex.p@example.invalid', 'alex.p', shared]) {
      await field.fill(email);
      await expect(compare.getByRole('rowheader'), email).toHaveCount(0);
    }
  });

  test('presentation mode finds no email and shows none, also after a new list', async ({ page }) => {
    await open(page, emails, { presentationMode: true });
    await expect(page.locator('[data-names-hidden]')).toHaveCount(1);
    for (const newList of [false, true]) {
      if (newList) await page.evaluate(() => (window as unknown as Fixture).search.emit!());
      for (const [words, ids] of [['alex.p', []], ['example.invalid', []], ['@', []], ['work', [work, side]]] as const) {
        await find(page).fill(words);
        await shows(page, [...ids]);
      }
      await find(page).fill('');
      await shows(page, [work, personal, side, agent]);
      for (const email of ['alex.p@example.invalid', shared, former]) expect(await holds(page, email), email).toBe(false);
      await openArchive(page);
      const row = page.locator(`[data-account-row="${old}"]`);
      for (const [words, found] of [['former@', false], ['@', false], ['retired', true]] as const) {
        await archived(page).fill(words);
        await expect(row, words).toBeVisible({ visible: found });
      }
      await archived(page).fill('');
      await row.click();
      expect(await holds(page, former), 'the details of the archived account').toBe(false);
      await page.locator('.archived-profiles > summary').click();
    }
  });

  for (const list of ['active', 'archived'] as const) test(`presentation mode that starts later takes the typed email away, ${list} accounts`, async ({ page }) => {
    const email = list === 'active' ? 'alex.p@example.invalid' : former, field = list === 'active' ? find(page) : archived(page);
    const match = page.locator(`[data-account-row="${list === 'active' ? work : old}"]`);
    await open(page, emails, { presentationMode: null });
    if (list === 'archived') await openArchive(page);
    await field.fill(email);
    await expect(match).toBeVisible();
    await page.evaluate(() => { (window as unknown as Fixture).search.presentationMode = true; });
    await navigate(page, 'overview');
    await expect(page.locator('[data-names-hidden]')).toHaveCount(1);
    await navigate(page, 'accounts');
    if (list === 'archived') await openArchive(page);
    await expect.poll(() => holds(page, email)).toBe(false);
    await expect(field).toHaveValue('');
    await expect(match).toBeVisible();
    // A list that monitoring sends later has the emails again.
    await page.evaluate(() => (window as unknown as Fixture).search.emit!());
    await field.fill(email);
    await expect(match).toBeHidden();
    await field.fill('');
    await expect(match).toBeVisible();
    expect(await holds(page, email)).toBe(false);
  });
});
