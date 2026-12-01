import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { LeaderboardRank, LeaderboardView } from '../../desktop/src/contracts';
import { mockIpc } from './explore-fixture';
import { navigate } from './navigation';

type Call = { command: string; args: Record<string, unknown> };
type Fixture = { calls: Call[]; view: LeaderboardView; releaseBegin: (() => void) | null; rankError: string | null; holdRank: boolean; rankReading: boolean; rankReplies: Array<() => void>; board: LeaderboardRank['board']; people: string; own: LeaderboardRank['entry'] };
const operationId = '11111111-1111-4111-8111-111111111111';
async function open(page: Page, configured = false, deferBegin = false, joined = false) {
  await page.addInitScript(({ configured, operationId, deferBegin, joined }) => {
    const state: Fixture = { calls: [], releaseBegin: null, rankError: null, holdRank: false, rankReading: false, rankReplies: [], board: null, people: '105', own: { rank: '105', login: 'synthetic-user', totalTokens: '9007199254740991', estimatedValueMicros: null }, view: { configured, enrollment: joined ? 'joined' : configured ? 'not_joined' : 'not_checked', login: joined ? 'synthetic-user' : null, busy: false, operation: null } };
    Object.assign(window, { leaderboardFixture: state });
    window.__TAURI__ = { core: { invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
      state.calls.push({ command, args });
      if (command === 'bootstrap') return { storage: 'ready', theme: 'dark', schemaVersion: 13, activeProfiles: 0, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'os_store', storageIssue: null } as T;
      if (command === 'get_display_scale') return { percent: 100 } as T;
      if (command === 'load_time_zone') return { timeZone: 'UTC' } as T;
      if (command === 'list_profiles') return { profiles: [], activeProfiles: 0 } as T;
      if (command === 'load_monitoring') return { state: 'stopped', readingRevision: '11111111-1111-4111-8111-111111111111', profiles: [] } as T;
      if (command === 'load_leaderboard' || command === 'refresh_leaderboard') return state.view as T;
      if (command === 'load_leaderboard_rank') {
        if (state.rankReading) throw 'busy';
        state.rankReading = true;
        try {
          if (state.rankError) throw state.rankError;
          if (!configured) throw 'unconfigured';
          if (state.view.enrollment !== 'joined') throw 'not_joined';
          const value: LeaderboardRank = { title: 'Self-reported', period: args.period as LeaderboardRank['period'], metric: args.metric as LeaderboardRank['metric'], snapshotAt: '2026-11-16T00:00:00.000Z', totalParticipants: state.people, entry: state.own, board: args.board ? state.board : null };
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

test('the Rank page reads the own rank with its exact scope and changes no enrollment', async ({ page }) => {
  await open(page, true, false, true);
  expect((await calls(page)).filter(call => call.command.includes('leaderboard'))).toEqual([]);
  await navigate(page, 'rank');
  await expect(ownRank(page)).toHaveText('#105');
  await expect(page.getByRole('heading', { name: 'Self-reported leaderboard', exact: true })).toBeVisible();
  await page.locator('[data-rank-stat="rank"] button').click();
  const dialog = page.locator('[data-detail-panel][open]');
  await expect(dialog).toContainText('9,007,199,254,740,991');
  await expect(dialog).toContainText('Estimated valueNot available');
  await expect(dialog).toContainText('Period30 days');
  await expect(dialog.locator('time')).toHaveAttribute('dateTime', '2026-11-16T00:00:00.000Z');
  expect(await rankCalls(page)).toEqual([{ period: '30d', metric: 'tokens', board: true }]);
  expect((await calls(page)).filter(call => ['begin_leaderboard', 'confirm_leaderboard_sync'].includes(call.command))).toEqual([]);
  await page.keyboard.press('Escape');
  expect((await new AxeBuilder({ page }).include('[data-workspace-view="rank"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});

test('the page contacts no service before the user joins, and it shows what an upload has', async ({ page }) => {
  await page.setViewportSize({ width: 1538, height: 938 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(mockIpc, { theme: 'dark' });
  await page.goto('/');
  await page.locator('[data-workspace-nav="rank"]').click();
  await expect(page.locator('[data-rank="local"]')).toBeVisible();
  await expect(page.locator('[data-rank] .rank-big')).toContainText('Not joined');
  await expect(page.locator('[data-rank-join]')).toBeEnabled();
  const usage = await page.evaluate(() => (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: unknown) => Promise<unknown> } } }).__TAURI__.core.invoke('load_local_usage', { days: 30, period: 'day' })) as { tools: { totalTokens: string }[] };
  await page.locator('[data-rank-stat="tokens"] button').click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText(usage.tools.reduce((sum, t) => sum + BigInt(t.totalTokens), 0n).toLocaleString('en-US'));
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'An upload has', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'It never has', exact: true })).toBeVisible();
  expect(Number(await page.locator('[data-rank] [data-stage]').getAttribute('data-stage-squares'))).toBeGreaterThan(50);
  expect(await page.evaluate(() => [document.scrollingElement!.scrollHeight <= innerHeight, document.scrollingElement!.scrollWidth <= innerWidth])).toEqual([true, true]);
  expect((await page.evaluate(() => (window as unknown as { exploreCalls: Call[] }).exploreCalls)).filter(call => /leaderboard_rank|begin_leaderboard/.test(call.command))).toEqual([]);
  expect((await new AxeBuilder({ page }).include('[data-workspace-view="rank"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});

const row = (rank: number, totalTokens: string, estimatedValueMicros: string | null = null) => ({ rank: String(rank), login: `synthetic-${rank}`, totalTokens, estimatedValueMicros });
const setRank = (page: Page, value: Partial<Fixture>) => page.evaluate(value => { Object.assign((window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture, value); }, value);
const listed = (page: Page) => page.locator('[data-rank-board] [data-rank-row]');
const detail = (page: Page) => page.locator('[data-detail-panel][open]');
test('the list marks the own row, and each person opens exact values and the exact distance', async ({ page }) => {
  await page.setViewportSize({ width: 1538, height: 938 });
  await open(page, true, false, true);
  await setRank(page, { people: '3', own: { rank: '2', login: 'synthetic-user', totalTokens: '9007199254740981', estimatedValueMicros: '1500000' }, board: [row(1, '9007199254740991', '2500000'), { ...row(2, '9007199254740981', '1500000'), login: 'synthetic-user' }, row(3, '5', null)] });
  await navigate(page, 'rank');
  await expect(listed(page)).toHaveCount(3);
  await expect(page.locator('[data-rank-board] [data-you]')).toHaveAttribute('data-rank-row', '2');
  await expect(page.locator('[data-rank-stat="pass"]')).toContainText('To pass synthetic-1');
  await page.locator('[data-rank-stat="pass"] button').click();
  await expect(detail(page)).toContainText('Exact distance10');
  await page.keyboard.press('Escape');
  await page.locator('[data-rank-stat="lead"] button').click();
  await expect(detail(page)).toContainText('Exact distance9,007,199,254,740,976');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-rank-stat="share"]')).toContainText('50.0%');
  await listed(page).first().getByRole('button').click();
  await expect(detail(page)).toContainText('From you10');
  await page.keyboard.press('Escape');
  // One square for each person, and the own one has a label.
  await expect(page.locator('[data-rank] [data-stage="field"]')).toHaveAttribute('data-stage-squares', '3');
  await expect(page.locator('[data-stage-label="you"]')).toBeVisible();
  await choose(page, 'Rank by', 'Estimated value').click();
  await expect(page.locator('[data-rank-stat="pass"] button')).toContainText('$1');
  await listed(page).nth(2).getByRole('button').click();
  // A row without an estimate gives no distance, and it has no square by value.
  await expect(detail(page)).toContainText('From youNot available');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.poll(() => rankCalls(page)).toHaveLength(3);
});

test('the board draws a row of squares for each person and keeps the own row', async ({ page }) => {
  await page.setViewportSize({ width: 1538, height: 938 });
  await open(page, true, false, true);
  await setRank(page, { people: '100', own: { ...row(40, '6000'), login: 'synthetic-user' }, board: Array.from({ length: 100 }, (_, i) => i === 39 ? { ...row(40, '6000'), login: 'synthetic-user' } : row(i + 1, String(10000 - i * 100))) });
  await navigate(page, 'rank');
  await page.locator('[data-rank]').getByRole('group', { name: 'View', exact: true }).getByRole('button', { name: 'Board', exact: true }).click();
  await expect(page.locator('[data-rank-tab="board"]')).toBeVisible();
  const names = page.locator('[data-rank] [data-stage-label^="n"]');
  await expect(names.first()).toHaveAttribute('data-stage-label', 'n1');
  await expect(page.locator('[data-stage-label="n40"]')).toBeVisible();
  // The longest row is the first one. One square is a round number of tokens.
  expect(Number(await page.locator('[data-rank] [data-stage]').getAttribute('data-stage-squares'))).toBeGreaterThan(200);
  // The exact distance to the next rank, the top 10, the top 5 and the first place.
  await expect(page.locator('[data-rank-target]')).toHaveCount(4);
  await page.locator('[data-rank-target="1"]').click();
  await expect(detail(page)).toContainText('From you4,000');
  await page.keyboard.press('Escape');
  await page.locator('[data-stage-label="n1"]').click();
  await expect(detail(page)).toContainText('synthetic-1');
});

test('people that the service does not publish stand in one block, and nothing invents their value', async ({ page }) => {
  await page.setViewportSize({ width: 1538, height: 938 });
  await open(page, true, false, true);
  await setRank(page, { people: '412', own: { ...row(40, '6000'), login: 'synthetic-user' }, board: Array.from({ length: 100 }, (_, i) => i === 39 ? { ...row(40, '6000'), login: 'synthetic-user' } : row(i + 1, String(10000 - i * 100))) });
  await navigate(page, 'rank');
  await expect(page.locator('[data-rank] [data-stage="field"]')).toHaveAttribute('data-stage-squares', '412');
  await expect(page.locator('[data-stage-label="rest"]')).toHaveText('312 not published');
  await setRank(page, { people: '12000' });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.locator('[data-stage-label="rest"]')).toHaveText('11,900 not published, 20 in a square');
});

test('a rank below the board stays visible, and a board that fails does not hide it', async ({ page }) => {
  await open(page, true, false, true);
  await setRank(page, { board: Array.from({ length: 100 }, (_, i) => row(i + 1, String(9007199254740991))) });
  await navigate(page, 'rank');
  await expect(listed(page)).toHaveCount(101);
  await expect(page.locator('[data-rank-row="105"]')).toHaveAttribute('data-you', 'true');
  // The row above the own row is not on the board, so the distance is unknown.
  await expect(page.locator('[data-rank-stat="pass"]')).toContainText('Not available');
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

test('the rank controls work with the keyboard alone', async ({ page }) => {
  await open(page, true, false, true);
  await navigate(page, 'rank');
  await expect(ownRank(page)).toHaveText('#105');
  await choose(page, 'Rank by', 'Estimated value').focus();
  await page.keyboard.press('Enter');
  await expect(choose(page, 'Rank by', 'Estimated value')).toHaveAttribute('aria-pressed', 'true');
  await expect(ownRank(page)).toHaveText('#105');
  expect(await rankCalls(page)).toEqual([{ period: '30d', metric: 'tokens', board: true }, { period: '30d', metric: 'value', board: true }]);
});

test('an immediate return to the page waits for the active read', async ({ page }) => {
  await open(page, true, false, true);
  await page.evaluate(() => { (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.holdRank = true; });
  await navigate(page, 'rank');
  await expect.poll(() => page.evaluate(() => (window as unknown as { leaderboardFixture: Fixture }).leaderboardFixture.rankReplies.length)).toBe(1);
  await navigate(page, 'overview');
  await navigate(page, 'rank');
  await expect(page.locator('[data-own-rank]')).toContainText('Loading…');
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

test('leaderboard status stays local and unavailable configuration never means absent enrollment', async ({ page }) => {
  await open(page);
  expect((await calls(page)).map(call => call.command).filter(command => command.includes('leaderboard'))).toEqual([]);
  await navigate(page, 'rank');
  const panel = page.locator('[data-leaderboard]');
  await expect(panel.getByText('Unavailable', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Join with GitHub', exact: true })).toBeDisabled();
  await expect(panel.getByText('Not joined', { exact: true })).toHaveCount(0);
  expect((await calls(page)).map(call => call.command).filter(command => command.includes('leaderboard'))).toEqual(['load_leaderboard']);
});

test('joining shows the public code and opens GitHub only after an explicit action', async ({ page }) => {
  await open(page, true);
  await navigate(page, 'rank');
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
