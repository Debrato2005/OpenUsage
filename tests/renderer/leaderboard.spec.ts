import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { LeaderboardRank, LeaderboardView } from '../../desktop/src/contracts';
import { mockIpc } from './explore-fixture';
import { navigate as go } from './navigation';
const view = (page: Page, name: 'Field' | 'Board') => page.locator('[data-rank]').getByRole('group', { name: 'Views', exact: true }).getByRole('button', { name, exact: true });
// The Board tests start from the Board. The Field has its own tests.
const navigate = async (page: Page, id: Parameters<typeof go>[1]) => { await go(page, id); if (id === 'rank') await view(page, 'Board').click(); };
const strip = (page: Page, id: string) => page.locator(`[data-rank-strip="${id}"]`);
const member = (page: Page) => page.evaluate(() => (document.querySelector('dialog.rank-member') as HTMLDialogElement).showModal());
const bin = (low: string, high: string, count: string) => ({ low, high, count });

type Call = { command: string; args: Record<string, unknown> };
type Fixture = { calls: Call[]; view: LeaderboardView; releaseBegin: (() => void) | null; rankError: string | null; holdRank: boolean; rankReading: boolean; rankReplies: Array<() => void>; board: LeaderboardRank['board']; field: LeaderboardRank['field']; people: string; own: LeaderboardRank['entry'] };
const operationId = '11111111-1111-4111-8111-111111111111';
// With local, the synthetic Explore IPC answers everything but the leaderboard, so the page has local usage.
async function open(page: Page, configured = false, deferBegin = false, joined = false, local = false) {
  if (local) await page.addInitScript(mockIpc, { theme: 'dark' });
  await page.addInitScript(({ configured, operationId, deferBegin, joined }) => {
    const state: Fixture = { calls: [], releaseBegin: null, rankError: null, holdRank: false, rankReading: false, rankReplies: [], board: null, field: null, people: '105', own: { rank: '105', login: 'synthetic-user', totalTokens: '9007199254740991', estimatedValueMicros: null, activeDays: '12', lastActive: '2026-11-15' }, view: { configured, enrollment: joined ? 'joined' : configured ? 'not_joined' : 'not_checked', login: joined ? 'synthetic-user' : null, busy: false, operation: null } };
    Object.assign(window, { leaderboardFixture: state });
    const original = (window as unknown as { __TAURI__?: { core: { invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T> } } }).__TAURI__?.core.invoke;
    window.__TAURI__ = { core: { invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
      if (command.includes('leaderboard')) state.calls.push({ command, args });
      if (original && !command.includes('leaderboard')) return original<T>(command, args);
      if (command === 'bootstrap') return { storage: 'ready', theme: 'dark', schemaVersion: 13, activeProfiles: 0, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'os_store', storageIssue: null } as T;
      if (command === 'get_display_scale') return { percent: 100 } as T;
      if (command === 'load_time_zone') return { timeZone: 'UTC' } as T;
      if (command === 'list_profiles') return { profiles: [], activeProfiles: 0 } as T;
      if (command === 'load_monitoring') return { state: 'stopped', readingRevision: '11111111-1111-4111-8111-111111111111', profiles: [] } as T;
      // Native IPC returns a fresh object on every poll, even while the same sign-in is still pending.
      if (command === 'load_leaderboard' || command === 'refresh_leaderboard') return structuredClone(state.view) as T;
      if (command === 'load_leaderboard_rank') {
        if (state.rankReading) throw 'busy';
        state.rankReading = true;
        try {
          if (state.rankError) throw state.rankError;
          if (!configured) throw 'unconfigured';
          const joinedNow = state.view.enrollment === 'joined';
          // The public standings have no own entry, no snapshot time and no count.
          const value: LeaderboardRank = { title: 'Self-reported', period: args.period as LeaderboardRank['period'], metric: args.metric as LeaderboardRank['metric'], snapshotAt: joinedNow ? '2026-11-16T00:00:00.000Z' : null, totalParticipants: joinedNow ? state.people : null, entry: joinedNow ? state.own : null, board: args.board ? state.board : null, field: state.field };
          if (state.holdRank) return await new Promise<T>(resolve => { state.rankReplies.push(() => resolve(value as T)); });
          return value as T;
        } finally { state.rankReading = false; }
      }
      if (command === 'begin_leaderboard') {
        if (args.kind === 'sync') {
          const body = JSON.stringify({ deviceId: operationId, rows: [{ date: '2026-11-15', tool: 'claude', model: 'claude-sonnet', inputTokens: 1, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 1, estimatedValueMicros: null }] });
          state.view = { configured: true, enrollment: 'joined', login: 'synthetic-user', busy: true, operation: { id: operationId, kind: 'sync', phase: 'preview', body } };
          return state.view as T;
        }
        if (args.kind === 'leave' || args.kind === 'forget') {
          state.view = { configured: true, enrollment: 'not_joined', login: null, busy: false, operation: { id: operationId, kind: args.kind, phase: 'finished', outcome: args.kind === 'leave' ? { state: 'left', login: 'synthetic-user', credentials: 'removed' } : { state: 'forgotten' } } };
          return state.view as T;
        }
        state.view = { configured: true, enrollment: 'pending', login: null, busy: true, operation: { id: operationId, kind: args.kind as 'join', phase: 'authorizing', userCode: 'ABCD-EFGH', verificationUri: 'https://github.com/login/device', expiresInSeconds: 600 } };
        if (deferBegin) return await new Promise<T>(resolve => { state.releaseBegin = () => resolve(state.view as T); });
        return state.view as T;
      }
      if (command === 'cancel_leaderboard') {
        state.view = { ...state.view, busy: false, operation: { id: operationId, kind: state.view.operation?.kind ?? 'join', phase: 'finished', outcome: { state: 'cancelled' } } };
        return state.view as T;
      }
      if (command === 'confirm_leaderboard_sync') {
        state.view = { ...state.view, busy: false, operation: { id: operationId, kind: 'sync', phase: 'finished', outcome: { state: 'synced', accepted: '1' } } };
        return state.view as T;
      }
      if (command === 'open_leaderboard_login_page') return null as T;
      throw new Error(`Unexpected synthetic command ${command}`);
    } } };
  }, { configured, operationId, deferBegin, joined });
  await page.goto('/');
}
const rankCalls = async (page: Page) => (await calls(page)).filter(call => call.command === 'load_leaderboard_rank').map(call => call.args);
const choose = (page: Page, group: 'Period' | 'Rank by', name: string) => page.locator('[data-rank]').getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true });
const ownRank = (page: Page) => page.locator('[data-own-rank-value]');
const calls = (page: Page) => page.evaluate(() => (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.calls);
const releaseRank = (page: Page, index: number) => page.evaluate(index => {
  const reply = (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.rankReplies[index];
  if (!reply) throw new Error(`Rank reply ${index} is not ready`);
  reply();
}, index);
const row = (rank: number, totalTokens: string, estimatedValueMicros: string | null = null) => ({ rank: String(rank), login: `synthetic-${rank}`, totalTokens, estimatedValueMicros, activeDays: '3', lastActive: '2026-11-14' });
const setRank = (page: Page, value: Partial<Fixture>) => page.evaluate(value => { Object.assign((window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture, value); }, value);
const listed = (page: Page) => page.locator('[data-rank-board] [data-rank-row]');
const detail = (page: Page) => page.locator('[data-detail-panel][open]');
const rowOf = (page: Page, rank: number | string) => page.locator(`[data-rank-board] [data-rank-row="${rank}"]`);
// Observe the short highlight during the click, then check where keyboard navigation resumes.
async function expectBoardJump(page: Page, source: Locator, rank: number) {
  const target = rowOf(page, rank);
  await Promise.all([expect(target).toHaveAttribute('data-flash', 'true'), source.click()]);
  await expect(target.getByRole('button')).toBeFocused();
}

const localTokens = (page: Page, days: number) => page.evaluate(days => (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: unknown) => Promise<{ tools: { totalTokens: string }[] }> } } }).__TAURI__.core.invoke('load_local_usage', { days, period: 'day' }).then(view => view.tools.reduce((sum, t) => sum + BigInt(t.totalTokens), 0n).toString()), days);
// Ten people stand above the local total of 30 days, and the others stand below it. The total itself is read from the synthetic local usage.
async function publicBoard(page: Page, count = 40) {
  const own = BigInt(await localTokens(page, 30));
  await setRank(page, { board: Array.from({ length: count }, (_, i) => i < 10 ? row(i + 1, String(own + BigInt(10 - i) * 1_000_003n)) : row(i + 1, String(own - BigInt(i - 9) * 1_000n))) });
  return own;
}

test('the Rank page reads the own rank with its exact scope and changes no enrollment', async ({ page }) => {
  await open(page, true, false, true);
  expect((await calls(page)).filter(call => call.command.includes('leaderboard'))).toEqual([]);
  await navigate(page, 'rank');
  await expect(ownRank(page)).toHaveText('#105');
  await rowOf(page, 105).getByRole('button').click();
  await expect(detail(page)).toContainText('9,007,199,254,740,991');
  await expect(detail(page)).toContainText('Estimated valueNot available');
  await expect(detail(page)).toContainText('Period30 days');
  await expect(detail(page).locator('time')).toHaveAttribute('dateTime', '2026-11-16T00:00:00.000Z');
  expect(await rankCalls(page)).toEqual([{ period: '30d', metric: 'tokens', board: true }]);
  expect((await calls(page)).filter(call => ['begin_leaderboard', 'confirm_leaderboard_sync'].includes(call.command))).toEqual([]);
  await page.keyboard.press('Escape');
  expect((await new AxeBuilder({ page }).include('[data-workspace-view="rank"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});

test('before joining the page shows the public board with the own total at its place, and sends nothing', async ({ page }) => {
  await page.setViewportSize({ width: 1538, height: 938 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, true, false, false, true);
  const own = await publicBoard(page);
  // Nothing is read at app start.
  expect(await rankCalls(page)).toEqual([]);
  await navigate(page, 'rank');
  await expect(page.locator('[data-rank="local"]')).toBeVisible();
  await expect(listed(page)).toHaveCount(41);
  await expect(page.locator('[data-rank-board] [data-you="local"]')).toContainText('You, not joined');
  await expect(page.locator('[data-rank-board] li:nth-child(11)')).toHaveAttribute('data-you', 'local');
  await expect(page.locator('[data-rank-board] [data-you="local"] .rank-place')).toHaveText('~11');
  await expect(rowOf(page, 11).locator('.rank-place')).toHaveText('11');
  const find = page.getByRole('button', { name: 'Find', exact: true });
  await expect(find).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('[data-rank-board] [data-you="local"] .rank-sq i').first()).toBeVisible();
  await expect(ownRank(page)).toHaveText('#11');
  await expect(strip(page, 'rank')).toContainText('#11');
  // The service gave no count, so the page states none.
  await expect(strip(page, 'ahead')).toContainText('Not available');
  await strip(page, 'pass').getByRole('button').click();
  await expect(detail(page).locator('[data-rank-target]')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await find.click();
  await expect(page.locator('[data-list-row="11"] button > span')).toHaveText('11');
  await expectBoardJump(page, page.locator('[data-list-row="10"] button'), 10);
  await rowOf(page, 10).getByRole('button').click();
  await expect(detail(page)).toContainText('From you1,000,003');
  await page.keyboard.press('Escape');
  await page.locator('[data-rank-board] [data-you="local"] button').click();
  await expect(detail(page)).toContainText(own.toLocaleString('en-US'));
  await expect(detail(page)).toContainText('Sent to the serviceNothing');
  await page.keyboard.press('Escape');
  await strip(page, 'profile').getByRole('button').click();
  await expect(page.locator('dialog.rank-member')).toContainText('An upload has');
  await expect(page.locator('dialog.rank-member')).toContainText('It never has');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.rank-member')).not.toBeVisible();
  await expect(page.locator('[data-rank-join]')).toBeEnabled();
  // The own row moves when the scope changes. All time has no local comparison, so it has no place.
  await choose(page, 'Period', 'All time').click();
  await expect(ownRank(page)).toHaveText('Not available');
  await expect(page.locator('[data-rank-board] [data-you]')).toHaveCount(0);
  await choose(page, 'Period', '7 days').click();
  await expect(page.locator('[data-rank-board] [data-you="local"]')).toBeVisible();
  expect(await rankCalls(page)).toEqual([{ period: '30d', metric: 'tokens', board: true }, { period: 'all', metric: 'tokens', board: true }, { period: '7d', metric: 'tokens', board: true }]);
  expect((await calls(page)).filter(call => ['begin_leaderboard', 'confirm_leaderboard_sync'].includes(call.command))).toEqual([]);
  expect(await page.evaluate(() => [document.scrollingElement!.scrollHeight <= innerHeight, document.scrollingElement!.scrollWidth <= innerWidth])).toEqual([true, true]);
  expect((await new AxeBuilder({ page }).include('[data-workspace-view="rank"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});

test('a local total below a full board has no invented place', async ({ page }) => {
  await open(page, true, false, false, true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const own = BigInt(await localTokens(page, 30));
  await setRank(page, { board: Array.from({ length: 100 }, (_, i) => row(i + 1, String(own * 2n + BigInt(100 - i)))) });
  await navigate(page, 'rank');
  await expect(listed(page)).toHaveCount(101);
  await expect(ownRank(page)).toHaveText('Below #100');
  await expect(page.locator('[data-rank-board] li:last-child')).toHaveAttribute('data-you', 'local');
  await strip(page, 'pass').getByRole('button').click();
  await expect(detail(page).locator('[data-rank-target="100"]')).toBeVisible();
  await page.keyboard.press('Escape');
  // A board with room left gives an exact place.
  await setRank(page, { board: [row(1, String(own * 2n)), row(2, String(own + 1n))] });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(ownRank(page)).toHaveText('#3');
});

test('a row without an estimate shows none when the board ranks by value', async ({ page }) => {
  await open(page, true, false, false, true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setRank(page, { board: [row(1, '5', '9000000000000000'), row(2, '4', null)] });
  await navigate(page, 'rank');
  await choose(page, 'Rank by', 'Estimated value').click();
  await expect(listed(page).first()).toBeVisible();
  // A row without an estimate shows no value and is never ahead of the own total.
  await expect(rowOf(page, 2)).toContainText('Not available');
  expect(await rankCalls(page)).toEqual([{ period: '30d', metric: 'tokens', board: true }, { period: '30d', metric: 'value', board: true }]);
});

test('the list marks the own row, and each person opens exact values and the exact distance', async ({ page }) => {
  await page.setViewportSize({ width: 1538, height: 938 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, true, false, true);
  await setRank(page, { people: '3', own: { rank: '2', login: 'synthetic-user', totalTokens: '9007199254740981', estimatedValueMicros: '1500000', activeDays: '3', lastActive: '2026-11-14' }, board: [row(1, '9007199254740991', '2500000'), { ...row(2, '9007199254740981', '1500000'), login: 'synthetic-user' }, row(3, '5', null)] });
  await navigate(page, 'rank');
  await expect(listed(page)).toHaveCount(3);
  await expect(page.locator('[data-rank-board] [data-you]')).toHaveAttribute('data-rank-row', '2');
  await expect(strip(page, 'profile')).toContainText('@synthetic-user');
  await expect(strip(page, 'ahead')).toContainText('50.0%');
  await expect(strip(page, 'pass')).toContainText('To pass synthetic-1');
  await strip(page, 'pass').getByRole('button').click();
  await expect(detail(page).locator('[data-rank-target="1"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await listed(page).first().getByRole('button').click();
  await expect(detail(page)).toContainText('From you10 tokens');
  const duel = detail(page).getByRole('region', { name: 'Head to head' });
  await expect(duel).toContainText('synthetic-1 leads by 10 tokens');
  await duel.getByRole('button', { name: 'Estimated value' }).press('Enter');
  await expect(duel).toContainText('synthetic-1 leads by $1.00');
  expect(await rankCalls(page)).toHaveLength(1);
  await page.keyboard.press('Escape');
  await listed(page).nth(2).getByRole('button').click();
  await expect(detail(page)).toContainText('From you9,007,199,254,740,976');
  await duel.getByRole('button', { name: 'Estimated value' }).click();
  await expect(duel).toContainText('Not available');
  await expect(duel.locator('.duel-field')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await choose(page, 'Rank by', 'Estimated value').click();
  await expect(strip(page, 'pass').locator('.overview-strip-value')).toHaveText('$1');
  await listed(page).nth(2).getByRole('button').click();
  // A row without an estimate gives no distance.
  await expect(detail(page)).toContainText('From youNot available');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.poll(() => rankCalls(page)).toHaveLength(3);
});

test('a rank below the board stays visible, and a board that fails does not hide it', async ({ page }) => {
  await open(page, true, false, true);
  await setRank(page, { board: Array.from({ length: 100 }, (_, i) => row(i + 1, String(9007199254740991))) });
  await navigate(page, 'rank');
  await expect(listed(page)).toHaveCount(101);
  await expect(rowOf(page, 105)).toHaveAttribute('data-you', 'joined');
  // The row above the own row is not on the board, so only the fixed places remain.
  await strip(page, 'pass').getByRole('button').click();
  await expect(detail(page).locator('[data-rank-target="104"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await setRank(page, { board: null });
  await choose(page, 'Period', '7 days').click();
  await expect(page.getByText('Board not available', { exact: true })).toBeVisible();
  await expect(ownRank(page)).toHaveText('#105');
});

test('rank selection serializes requests and discards the old scope before the next reply', async ({ page }) => {
  await open(page, true, false, true);
  await page.evaluate(() => { (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.holdRank = true; });
  await navigate(page, 'rank');
  await expect.poll(() => page.evaluate(() => (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.rankReplies.length)).toBe(1);
  await choose(page, 'Period', '7 days').click();
  expect(await rankCalls(page)).toHaveLength(1);
  await releaseRank(page, 0);
  await expect.poll(() => page.evaluate(() => (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.rankReplies.length)).toBe(2);
  await expect(ownRank(page)).toHaveText('Loading…');
  await releaseRank(page, 1);
  await expect(ownRank(page)).toHaveText('#105');
  expect(await rankCalls(page)).toEqual([{ period: '30d', metric: 'tokens', board: true }, { period: '7d', metric: 'tokens', board: true }]);
});

test('the rank controls and rows work with the keyboard alone', async ({ page }) => {
  await open(page, true, false, true);
  await setRank(page, { board: [row(1, '9'), row(2, '8'), row(3, '7')] });
  await navigate(page, 'rank');
  await expect(ownRank(page)).toHaveText('#105');
  await choose(page, 'Rank by', 'Estimated value').focus();
  await page.keyboard.press('Enter');
  await expect(choose(page, 'Rank by', 'Estimated value')).toHaveAttribute('aria-pressed', 'true');
  await expect(ownRank(page)).toHaveText('#105');
  expect(await rankCalls(page)).toEqual([{ period: '30d', metric: 'tokens', board: true }, { period: '30d', metric: 'value', board: true }]);
  await rowOf(page, 1).getByRole('button').focus();
  await page.keyboard.press('ArrowDown');
  await expect(rowOf(page, 2).getByRole('button')).toBeFocused();
  await page.keyboard.press('End');
  await expect(rowOf(page, 105).getByRole('button')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(detail(page)).toContainText('Self-reported rank');
});

test('an immediate return to the page waits for the active read', async ({ page }) => {
  await open(page, true, false, true);
  await page.evaluate(() => { (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.holdRank = true; });
  await navigate(page, 'rank');
  await expect.poll(() => page.evaluate(() => (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.rankReplies.length)).toBe(1);
  await navigate(page, 'overview');
  await navigate(page, 'rank');
  await expect(ownRank(page)).toHaveText('Loading…');
  expect(await rankCalls(page)).toHaveLength(1);
  await expect(page.locator('[data-rank]').getByRole('alert')).toHaveCount(0);
  await releaseRank(page, 0);
  await expect.poll(() => page.evaluate(() => (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.rankReplies.length)).toBe(2);
  await releaseRank(page, 1);
  await expect(ownRank(page)).toHaveText('#105');
  await expect(page.locator('[data-rank]').getByRole('alert')).toHaveCount(0);
});

test('a failed rank read gives its reason and no zero', async ({ page }) => {
  await open(page, true, false, true);
  await page.evaluate(() => { (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.rankError = 'remote_unavailable'; });
  await navigate(page, 'rank');
  await expect(page.locator('.rank-stage').getByRole('alert')).toHaveText('The service did not confirm this request.');
  await expect(ownRank(page)).toHaveText('Not available');
});

test('without a service the page says so, keeps the local numbers and reads nothing', async ({ page }) => {
  await open(page, false, false, false, true);
  await navigate(page, 'rank');
  await expect(page.locator('.rank-stage')).toContainText('Leaderboard not available');
  await expect(listed(page)).toHaveCount(0);
  await expect(ownRank(page)).toHaveText('Not available');
  const own = BigInt(await localTokens(page, 30));
  await strip(page, 'tokens').getByRole('button').click();
  await expect(detail(page)).toContainText(own.toLocaleString('en-US'));
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-rank-join]')).toHaveCount(0);
  expect(await rankCalls(page)).toEqual([]);
  expect((await new AxeBuilder({ page }).include('[data-workspace-view="rank"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});

test('a public read that fails shows the same plain state and invents nobody', async ({ page }) => {
  await open(page, true, false, false, true);
  await page.evaluate(() => { (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.rankError = 'remote_unavailable'; });
  await navigate(page, 'rank');
  await expect(page.locator('.rank-stage')).toContainText('Leaderboard not available');
  await expect(listed(page)).toHaveCount(0);
  await expect(ownRank(page)).toHaveText('Not available');
  await expect(strip(page, 'tokens')).not.toContainText('Not available');
  await choose(page, 'Period', 'All time').click();
  await expect(strip(page, 'tokens')).toContainText('Not available');
});

test('leaderboard status stays local and unavailable configuration never means absent enrollment', async ({ page }) => {
  await open(page);
  expect((await calls(page)).map(call => call.command).filter(command => command.includes('leaderboard'))).toEqual([]);
  await navigate(page, 'rank');
  await member(page);
  const panel = page.locator('[data-leaderboard]');
  await expect(panel.getByText('Unavailable', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Join with GitHub', exact: true })).toBeDisabled();
  await expect(panel.getByText('Not joined', { exact: true })).toHaveCount(0);
  expect((await calls(page)).map(call => call.command).filter(command => command.includes('leaderboard'))).toEqual(['load_leaderboard']);
});

test('joining shows the public code and opens GitHub only after an explicit action', async ({ page }) => {
  await open(page, true);
  await navigate(page, 'rank');
  await member(page);
  const panel = page.locator('[data-leaderboard]');
  await panel.getByRole('button', { name: 'Join with GitHub', exact: true }).click();
  const code = panel.getByRole('textbox', { name: 'GitHub code', exact: true });
  await expect(code).toHaveValue('ABCD-EFGH');
  await expect(code).toHaveAttribute('readonly', '');
  await expect(code).toBeFocused();
  expect((await new AxeBuilder({ page }).include('[data-leaderboard]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  expect((await calls(page)).filter(call => call.command === 'begin_leaderboard').map(call => call.args)).toEqual([{ kind: 'join', confirmed: true }]);
  expect((await calls(page)).filter(call => call.command === 'open_leaderboard_login_page')).toEqual([]);
  await panel.getByRole('button', { name: 'Open GitHub', exact: true }).click();
  expect((await calls(page)).filter(call => call.command === 'open_leaderboard_login_page').map(call => call.args)).toEqual([{ operationId }]);
  await panel.getByRole('button', { name: 'Cancel', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByText('Sign-in cancelled.', { exact: true })).toBeVisible();
  await expect(code).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Continue with GitHub', exact: true })).toBeFocused();
});

test('refreshed enrollment takes precedence over a retained join receipt', async ({ page }) => {
  await open(page, true);
  await navigate(page, 'rank');
  await member(page);
  const panel = page.locator('[data-leaderboard]');
  await panel.getByRole('button', { name: 'Join with GitHub', exact: true }).click();
  await page.evaluate(operationId => {
    const fixture = (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture;
    fixture.view = { configured: true, enrollment: 'joined', login: 'synthetic-user', busy: false, operation: { id: operationId, kind: 'join', phase: 'finished', outcome: { state: 'joined', login: 'synthetic-user' } } };
  }, operationId);
  await expect(panel.getByText('Joined as @synthetic-user.', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Reconnect with GitHub', exact: true })).toBeFocused();
  await page.evaluate(() => {
    const fixture = (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture;
    fixture.view = { ...fixture.view, enrollment: 'not_joined', login: null };
  });
  await panel.locator('.provider-advanced > summary').click();
  await panel.getByRole('button', { name: 'Refresh status', exact: true }).click();
  await expect(panel.getByText('Not joined', { exact: true })).toBeVisible();
  await expect(panel.getByText('Joined as @synthetic-user.', { exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Join with GitHub', exact: true })).toBeEnabled();
});

test('closing the section before a start reply cancels the late operation', async ({ page }) => {
  await open(page, true, true);
  await navigate(page, 'rank');
  await member(page);
  const panel = page.locator('[data-leaderboard]');
  await panel.getByRole('button', { name: 'Join with GitHub', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.releaseBegin)).toBe(true);
  await panel.locator('[data-leaderboard-toggle]').click();
  await page.evaluate(() => (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.releaseBegin!());
  await expect.poll(async () => (await calls(page)).filter(call => call.command === 'cancel_leaderboard').map(call => call.args)).toEqual([{ operationId }]);
  await expect(panel.locator('[data-leaderboard-toggle]')).toBeFocused();
  await panel.locator('[data-leaderboard-toggle]').click();
  await expect(panel.getByText('Sign-in cancelled.', { exact: true })).toBeVisible();
  await expect(panel.getByRole('textbox', { name: 'GitHub code', exact: true })).toHaveCount(0);
});

test('sync reviews the exact upload and confirms only its retained operation', async ({ page }) => {
  await open(page, true, false, true);
  await navigate(page, 'rank');
  await member(page);
  const panel = page.locator('[data-leaderboard]');
  await panel.getByRole('button', { name: 'Preview upload', exact: true }).click({ timeout: 3000 });
  const dialog = page.getByRole('dialog', { name: 'Upload local usage', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  expect((await new AxeBuilder({ page }).include('[data-leaderboard] dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  await expect(dialog.locator('[data-leaderboard-preview]')).toHaveText('{"deviceId":"11111111-1111-4111-8111-111111111111","rows":[{"date":"2026-11-15","tool":"claude","model":"claude-sonnet","inputTokens":1,"outputTokens":0,"cacheReadTokens":0,"cacheWriteTokens":0,"totalTokens":1,"estimatedValueMicros":null}]}');
  expect((await calls(page)).filter(call => call.command === 'confirm_leaderboard_sync')).toEqual([]);
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Upload', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByText('Upload confirmed.', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Preview upload', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Leave the leaderboard', exact: true })).toBeFocused();
  expect((await calls(page)).filter(call => call.command === 'confirm_leaderboard_sync').map(call => call.args)).toEqual([{ operationId, confirmed: true }]);
});

test('cancelling an upload preview returns keyboard focus to the upload control', async ({ page }) => {
  await open(page, true, false, true);
  await navigate(page, 'rank');
  await member(page);
  const panel = page.locator('[data-leaderboard]');
  const preview = panel.getByRole('button', { name: 'Preview upload', exact: true });
  await preview.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Upload local usage', exact: true });
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(preview).toBeFocused();
  expect((await calls(page)).filter(call => call.command === 'confirm_leaderboard_sync')).toEqual([]);
});

test('public departure and local erasure require separate renewed consent', async ({ page }) => {
  await open(page, true, false, true);
  await navigate(page, 'rank');
  await member(page);
  const panel = page.locator('[data-leaderboard]');
  const leave = panel.getByRole('button', { name: 'Leave the leaderboard', exact: true });
  await leave.click();
  let dialog = page.getByRole('alertdialog', { name: 'Leave the leaderboard', exact: true });
  await expect(dialog.getByRole('button', { name: 'Leave', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  expect((await new AxeBuilder({ page }).include('[data-leaderboard] dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  await expect(dialog).toContainText('all its devices, and all its public data');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(leave).toBeFocused();
  expect((await calls(page)).filter(call => call.command === 'begin_leaderboard')).toEqual([]);
  await leave.click();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(panel.getByText('Public departure confirmed.', { exact: true })).toBeVisible();
  await panel.locator('.provider-advanced > summary').click();
  await panel.getByRole('button', { name: 'Clear local enrollment', exact: true }).click();
  dialog = page.getByRole('alertdialog', { name: 'Clear local enrollment', exact: true });
  await expect(dialog).toContainText('Public leaderboard data remains.');
  await expect(dialog.getByRole('button', { name: 'Clear enrollment', exact: true })).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Clear enrollment', exact: true }).click();
  await expect(panel.getByText('Local enrollment cleared. Public leaderboard data remains.', { exact: true })).toBeVisible();
  expect((await calls(page)).filter(call => call.command === 'begin_leaderboard').map(call => call.args)).toEqual([{ kind: 'leave', confirmed: true }, { kind: 'forget', confirmed: true }]);
});

test('the Board shows active days and the last active day for each person', async ({ page }) => {
  await open(page, true, false, true);
  await setRank(page, { board: [row(1, '500'), row(2, '400')] });
  await navigate(page, 'rank');
  await expect(page.locator('.rank-head')).toContainText('Active days');
  await expect(page.locator('.rank-head')).toContainText('Last active');
  await expect(rowOf(page, 1).getByRole('button')).toContainText('3');
  await expect(rowOf(page, 1).getByRole('button')).toContainText('Nov 14, 2026');
  await expect(rowOf(page, 105).getByRole('button')).toContainText('12');
  await expect(rowOf(page, 105).getByRole('button')).toContainText('Nov 15, 2026');
});

const fieldBins = [bin('0', '1000000000000000', '40'), bin('1000000000000000', '2000000000000000', '7'), bin('2000000000000000', '5000000000000000', '1'), bin('5000000000000000', '10000000000000000', '3')];
test('the Field is the default, draws one column per bin and marks the joined user', async ({ page }) => {
  await open(page, true, false, true);
  await setRank(page, { field: fieldBins, board: [row(1, '9000000000000000'), row(2, '3000000000000000')] });
  await go(page, 'rank');
  await expect(view(page, 'Field')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-field-col]')).toHaveCount(4);
  await expect(page.locator('[data-field-col][data-you]')).toHaveCount(1);
  await expect(page.locator('[data-field-col="3"]')).toHaveAttribute('data-you', 'true');
  await expect(page.locator('[data-field-col="0"] .rank-stack i')).toHaveCount(8);
  await expect(page.locator('.rank-youtag')).toContainText('You');
  await expect(page.locator('[data-field-place]')).toHaveText('#105');
  await page.locator('[data-field-col="1"]').hover();
  await expect(page.getByRole('tooltip')).toContainText('7 people');
  await page.locator('[data-field-col="0"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-field-col="1"]')).toBeFocused();
  // A column with public rows opens the Board at the first of them.
  await expectBoardJump(page, page.locator('[data-field-col="2"]'), 2);
  await expect(view(page, 'Board')).toHaveAttribute('aria-pressed', 'true');
  // The choice stays when the page closes and opens again.
  await go(page, 'overview'); await go(page, 'rank');
  await expect(view(page, 'Board')).toHaveAttribute('aria-pressed', 'true');
});

test('clicking You on the Field opens the Board at the own row', async ({ page }) => {
  await open(page, true, false, true);
  await setRank(page, { field: fieldBins, board: [row(1, '9000000000000000')] });
  await go(page, 'rank');
  await page.locator('[data-field-col][data-you]').click();
  await expect(rowOf(page, 105)).toBeVisible();
  await expect(rowOf(page, 105)).toHaveAttribute('data-you', 'joined');
});

test('the Field marks the local total of a user who has not joined', async ({ page }) => {
  await open(page, true, false, false, true);
  const own = BigInt(await localTokens(page, 30));
  await setRank(page, { board: [row(1, String(own + 5n))], field: [bin('0', String(own + 1n), '9'), bin(String(own + 1n), String(own * 3n), '2')] });
  await go(page, 'rank');
  await expect(page.locator('[data-field-col]')).toHaveCount(2);
  await expect(page.locator('[data-field-col="0"]')).toHaveAttribute('data-you', 'true');
  await expect(page.locator('[data-field-col="0"] .rank-stack i')).toHaveCount(10);
  await page.locator('[data-field-col][data-you]').click();
  await expect(page.locator('[data-rank-board] [data-you="local"]')).toBeVisible();
});

test('a missing field says so and keeps the Board', async ({ page }) => {
  await open(page, true, false, true);
  await setRank(page, { field: null, board: [row(1, '500')] });
  await go(page, 'rank');
  await expect(page.locator('.rank-field')).toContainText('Field not available');
  await expect(page.locator('[data-field-col]')).toHaveCount(0);
  await view(page, 'Board').click();
  await expect(rowOf(page, 1)).toBeVisible();
});

test('the Field and the Board do not overflow at 360 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, true, false, true);
  await setRank(page, { field: fieldBins, board: [row(1, '9000000000000000'), row(2, '3000000000000000')] });
  await go(page, 'rank');
  const wide = () => page.evaluate(() => [document.scrollingElement!.scrollWidth <= innerWidth, [...document.querySelectorAll('.rank-stage')].every(n => n.scrollWidth <= n.clientWidth)]);
  await expect(page.locator('[data-field-col]')).toHaveCount(4);
  expect(await wide()).toEqual([true, true]);
  await view(page, 'Board').click();
  await expect(rowOf(page, 1)).toBeVisible();
  await expect(page.locator('.rank-head')).toContainText('Self-reported', { useInnerText: true });
  await expect(rowOf(page, 1).locator('.rank-amount').first()).toBeVisible();
  await expect(rowOf(page, 1).locator('.rank-amount').last()).toBeVisible();
  expect(await wide()).toEqual([true, true]);
});

test('the tabs, the right list and the eight cells follow the Field and the board', async ({ page }) => {
  await page.setViewportSize({ width: 1538, height: 938 });
  await open(page, true, false, true);
  await setRank(page, { field: fieldBins, board: [row(1, '9000000000000000'), row(2, '3000000000000000')] });
  await go(page, 'rank');
  await expect(page.locator('[data-rank]').getByRole('group', { name: 'Views', exact: true }).getByRole('button')).toHaveText(['Field', 'Board']);
  await expect(page.locator('[data-rank] .deck-scenes > i')).toBeAttached();
  await expect(page.locator('[data-rank]').getByRole('group', { name: 'View', exact: true })).toHaveCount(0);
  // The list shows every board row and marks the own row.
  await expect(page.locator('[data-rank-list] li')).toHaveCount(3);
  await expect(page.locator('[data-rank-list] [data-you="joined"]')).toHaveAttribute('data-list-row', '105');
  await expect(page.locator('[data-rank-list] [data-list-row="1"] i')).toHaveText('SY');
  await expectBoardJump(page, page.locator('[data-rank-list] [data-list-row="2"] button'), 2);
  await expect(view(page, 'Board')).toHaveAttribute('aria-pressed', 'true');
  // Eight cells. People is the sum of the field, and the missing cells say so.
  await expect(page.locator('[data-rank-strip]')).toHaveCount(8);
  const total = fieldBins.reduce((sum, b) => sum + Number(b.count), 0);
  await expect(strip(page, 'people').locator('.overview-strip-value')).toHaveText(String(total));
  await expect(strip(page, 'rank').locator('.overview-strip-value')).toHaveText('#105');
  await strip(page, 'people').getByRole('button').click();
  await expect(detail(page)).toContainText(String(total));
  await page.keyboard.press('Escape');
  await setRank(page, { field: null });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(strip(page, 'people').locator('.overview-strip-value')).toHaveText('Not available');
});

test('the strip stays inside the page at 200 percent text', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 740 });
  await open(page, true, false, true);
  await setRank(page, { field: fieldBins, board: [row(1, '9000000000000000'), row(2, '3000000000000000')] });
  await go(page, 'rank');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await expect(page.locator('[data-rank-strip]')).toHaveCount(8);
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth)).toBe(true);
  await view(page, 'Board').click();
  expect(await page.locator('.rank-scroll').evaluate(node => node.clientHeight)).toBeGreaterThan(100);
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth)).toBe(true);
});

test('Field links a range to the listed people and hands keyboard focus to the exact Board row', async ({ page }) => {
  await open(page, true);
  await setRank(page, { field: [bin('10', '20', '5'), bin('20', '50', '2'), bin('50', '100', '1')],
    board: [row(1, '50'), row(2, '49'), row(3, '20')] });
  await go(page, 'rank');
  const first = page.locator('[data-field-col="0"]');
  await page.locator('[data-list-row="1"] button').focus();
  await expect(page.locator('[data-field-col="2"]')).toHaveAttribute('data-inspected', 'true');
  await page.keyboard.press('End');
  await expect(page.locator('[data-field-col="1"]')).toHaveAttribute('data-inspected', 'true');
  await first.focus();
  await expect(page.getByRole('tooltip')).toContainText('5 people');
  await expect(page.getByRole('tooltip')).toContainText('No listed people');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-rank-list] [data-in-range]')).toHaveCount(2);
  await expect(page.locator('[data-list-row="1"]')).not.toHaveAttribute('data-in-range');
  await page.keyboard.press('Enter');
  await expect(rowOf(page, 2).getByRole('button')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(detail(page)).toContainText('Active days3');
  await expect(detail(page)).toContainText('Last activeNov 14, 2026');
  await page.keyboard.press('Escape');
  await expect(rowOf(page, 2).getByRole('button')).toBeFocused();
  expect(await rankCalls(page)).toHaveLength(1);
});

test('Find jumps to the original rank without changing standings or sending a search', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, true);
  await setRank(page, { field: [bin('0', '1000', '100')], board: Array.from({ length: 100 }, (_, i) => row(i + 1, String(100 - i))) });
  await go(page, 'rank');
  const search = page.getByRole('searchbox', { name: 'Find a person' });
  await search.fill('nobody');
  await expect(page.locator('.rank-list')).toContainText('No matching people');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await search.fill(' SYNTHETIC-87 ');
  await expect(page.locator('[data-rank-list] li')).toHaveCount(1);
  await search.press('Enter');
  await expect(rowOf(page, 87).getByRole('button')).toBeFocused();
  await expect(listed(page)).toHaveCount(100);
  await expect(page.locator('[data-rank-board] button[tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(strip(page, 'rank').getByRole('button')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(rowOf(page, 87).getByRole('button')).toBeFocused();
  expect(await rankCalls(page)).toHaveLength(1);
});

test('an empty estimate Field keeps the Board reachable; real zero and small estimates stay distinct', async ({ page }) => {
  await open(page, true);
  await setRank(page, { board: [row(1, '500')], field: [] });
  await go(page, 'rank');
  await choose(page, 'Rank by', 'Estimated value').click();
  await expect(page.locator('.rank-field')).toContainText('No estimates');
  await page.getByRole('button', { name: 'Show Board', exact: true }).click();
  await expect(rowOf(page, 1)).toContainText('500');
  await expect(rowOf(page, 1)).toContainText('Not available');
  await setRank(page, { board: [row(1, '500', '175000'), row(2, '60', '1'), row(3, '50', '0'), row(4, '4')],
    field: [bin('0', '1', '1'), bin('1', '200000', '2')] });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(rowOf(page, 1)).toContainText('$0.18');
  await expect(rowOf(page, 2)).toContainText('<$0.01');
  await expect(rowOf(page, 3)).toContainText('$0');
  await expect(rowOf(page, 4)).toContainText('Not available');
  await expect(rowOf(page, 4).locator('[data-squares]')).toHaveCount(0);
  await rowOf(page, 2).getByRole('button').click();
  await expect(detail(page)).toContainText('$0.000001 at public API prices, not money paid');
});

test('the Field marks a measured zero, then keeps a tab stop when a refresh shortens it', async ({ page }) => {
  await open(page, true, false, true);
  const own = { ...row(2, '15', '0'), login: 'synthetic-user' };
  await setRank(page, { people: '2', own, board: [row(1, '30', '10000'), own], field: [bin('0', '1', '1'), bin('1', '100000', '1')] });
  await go(page, 'rank');
  await choose(page, 'Rank by', 'Estimated value').click();
  await expect(page.locator('[data-field-col="0"]')).toHaveAttribute('data-you', 'true');
  await page.locator('[data-field-col="1"]').focus();
  await setRank(page, { field: [bin('0', '200000', '2')] });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.locator('[data-field-col]')).toHaveCount(1);
  await expect(page.locator('[data-field-col]')).toHaveAttribute('tabindex', '0');
});

test('Board aligns both measures and keeps its alternate-measure navigator one keystroke away', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 840 });
  await open(page, true, false, true);
  const own = { ...row(3, '900', '0'), login: 'synthetic-user' };
  await setRank(page, { people: '3', own, board: [row(1, '2034567', '3500000'), row(2, '1000'), own], field: [bin('0', '3000000', '3')] });
  await navigate(page, 'rank');
  await expect(page.locator('[data-rank-list]')).toHaveCount(0);
  await expect(rowOf(page, 1).getByText('2,034,567', { exact: true })).toBeVisible();
  await expect(rowOf(page, 1).getByText('$3.50', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(rowOf(page, 2)).toContainText('Not available');
  await expect(rowOf(page, 3)).toContainText('$0.00');
  const find = page.getByRole('button', { name: 'Find', exact: true });
  await find.press('Enter');
  const search = page.getByRole('searchbox', { name: 'Find a person' });
  await expect(search).toBeFocused();
  await expect(page.locator('.rank-list h3')).toContainText('Estimated value');
  await search.fill('@SYNTHETIC-1');
  await expect(page.locator('[data-rank-list] li')).toHaveCount(1);
  await expect(page.locator('[data-rank-list] li')).toContainText('$3.50');
  await search.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(find).toHaveAttribute('aria-expanded', 'false');
  await expect(rowOf(page, 1).getByRole('button')).toBeFocused();
  await page.keyboard.press('Enter');
  const duel = detail(page).getByRole('region', { name: 'Head to head' });
  await duel.getByRole('button', { name: 'Estimated value' }).click();
  await expect(duel).toContainText('synthetic-1 leads by $3.50');
  await expect(detail(page)).toContainText('at public API prices, not money paid');
  await page.keyboard.press('Escape');
  await expect(rowOf(page, 1).getByRole('button')).toBeFocused();
  expect(await rankCalls(page)).toHaveLength(1);
});

test('at 720px the chart and Board each have usable height and Find returns to the same controls', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 740 });
  await open(page, true);
  await setRank(page, { board: [row(1, '10')], field: [bin('0', '20', '1')] });
  await go(page, 'rank');
  await expect(page.locator('[data-field-col]')).toHaveCount(1);
  expect(await page.locator('.rank-stage').evaluate(node => node.clientHeight)).toBeGreaterThan(220);
  await view(page, 'Board').click();
  expect(await page.locator('.rank-scroll').evaluate(node => node.clientHeight)).toBeGreaterThan(220);
  const find = page.getByRole('button', { name: 'Find', exact: true });
  await find.press('Enter');
  await expect(page.getByRole('searchbox', { name: 'Find a person' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(find).toBeFocused();
  await expect(find).toHaveAttribute('aria-expanded', 'false');
});
