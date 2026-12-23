import { expect, test, type Page } from '@playwright/test';
// The real Rank service code, on SQLite in this process. The renderer reaches it through synthetic IPC.
import { handle } from '../../website/leaderboard/src/worker.mjs';
import { d1 } from '../../website/leaderboard/test/d1.mjs';
import { navigate } from './navigation';

// Thursday of the UTC week from Monday 2026-12-14. Service and page share this clock.
const NOW = new Date('2026-12-17T12:00:00Z');
const people: Record<string, { id: number; login: string }> = { alpha: { id: 101, login: 'synthetic-user' }, beta: { id: 202, login: 'beta' }, gamma: { id: 303, login: 'gamma' } };
const deps = { fetchGitHubUser: async (token: string) => people[token.replace(/^gho_synthetic_|_token_0+$/g, '')] ?? null };
const device = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;

type Service = { DB: ReturnType<typeof d1>; JOIN_LIMITER: { limit: () => Promise<{ success: boolean }> } };
async function call(env: Service, method: string, path: string, token: string | null, body?: unknown) {
  const response = await handle(new Request(`https://board.example${path}`, {
    method, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  }), env, deps, NOW);
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}
async function join(env: Service, name: string, n: number, listed: boolean) {
  const reply = await call(env, 'POST', '/v1/join', null, { githubToken: `gho_synthetic_${name}_token_000000`, deviceId: device(n), ...(listed ? {} : { listed: false }) });
  return reply.body.token as string;
}
const row = (date: string, total: number) => ({ date, tool: 'claude', model: 'claude-sonnet-4-5', totalTokens: total, estimatedValueMicros: total * 3 });

// The same routes the Rust client uses, and the same issue names it reports.
function route(args: Record<string, unknown>): [string, string, unknown?] {
  const id = args.league as string;
  switch (args.action) {
    case 'list': return ['GET', '/v1/leagues'];
    case 'listing': return ['GET', '/v1/listing'];
    case 'setListing': return ['POST', '/v1/listing', { listed: args.listed }];
    case 'standings': return ['GET', `/v1/leagues/${id}${args.week ? `?week=${args.week}` : ''}`];
    case 'create': return ['POST', '/v1/leagues', { name: args.name, alias: args.alias }];
    case 'invite': return ['POST', `/v1/leagues/${id}/invites`, {}];
    case 'leave': return ['POST', `/v1/leagues/${id}/leave`, {}];
    case 'preview': return ['POST', '/v1/invites/preview', { code: args.code }];
    case 'decline': return ['POST', '/v1/invites/decline', { code: args.code }];
    case 'accept': return ['POST', '/v1/invites/accept', { code: args.code, alias: args.alias }];
    case 'report': return ['POST', `/v1/leagues/${id}/report`, { alias: args.alias, reason: args.reason }];
    default: return ['POST', `/v1/leagues/${id}/${args.action as string}`, { alias: args.alias }];
  }
}

async function open(page: Page, env: Service, token: string | null) {
  await page.exposeFunction('leagueService', async (args: Record<string, unknown>) => {
    if (!token) return { ok: false, issue: 'not_joined' };
    const [method, path, body] = route(args);
    const reply = await call(env, method, path, token, body);
    if (reply.status === 200) {
      // The Rust client turns counts into decimal text before the renderer.
      const text = (value: unknown): unknown => typeof value === 'number' ? String(value) : Array.isArray(value) ? value.map(text) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, text(v)])) : value;
      // The Rust client passes only the listing choice through.
      return { ok: true, value: text(args.action === 'listing' ? { listed: reply.body.listed } : reply.body) };
    }
    const code = reply.body.error as string;
    return { ok: false, issue: code === 'not_found' ? 'league_not_found' : reply.status === 401 ? 'not_joined' : code };
  });
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(({ joined }) => {
    const view = { configured: true, enrollment: joined ? 'joined' : 'not_joined', login: joined ? 'synthetic-user' : null, busy: false, operation: null };
    window.__TAURI__ = { core: { invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
      if (command === 'bootstrap') return { storage: 'ready', theme: 'dark', schemaVersion: 17, activeProfiles: 0, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'os_store', storageIssue: null } as T;
      if (command === 'get_display_scale') return { percent: 100 } as T;
      if (command === 'load_time_zone') return { timeZone: 'UTC' } as T;
      if (command === 'list_profiles') return { profiles: [], activeProfiles: 0 } as T;
      if (command === 'load_monitoring') return { state: 'stopped', readingRevision: '11111111-1111-4111-8111-111111111111', profiles: [] } as T;
      if (command === 'load_leaderboard' || command === 'refresh_leaderboard') return view as T;
      if (command === 'load_leaderboard_rank') return { title: 'Self-reported', period: args.period, metric: args.metric, snapshotAt: null, totalParticipants: null, entry: null, board: [], field: [] } as T;
      if (command === 'league_request') {
        const reply = await (window as unknown as { leagueService: (a: unknown) => Promise<{ ok: boolean; value?: T; issue?: string }> }).leagueService(args);
        if (reply.ok) return reply.value as T;
        throw reply.issue;
      }
      throw 'unavailable';
    } } } as NonNullable<typeof window.__TAURI__>;
  }, { joined: token !== null });
  await page.goto('/');
  await navigate(page, 'rank');
  await page.locator('[data-rank]').getByRole('group', { name: 'Views', exact: true }).getByRole('button', { name: 'Leagues', exact: true }).click();
}

test('a signed-out person can start a league-only sign-in from Leagues', async ({ page }) => {
  const env: Service = { DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } };
  await open(page, env, null);
  await expect(page.locator('[data-leagues="signed-out"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in for Leagues only' })).toBeEnabled();
});

// OU-BOARD-002, OU-LEAGUE-002. Slow public standings must not swallow a sign-in. A build may keep the
// button disabled until it can act, but an enabled button always starts exactly one sign-in.
for (const [name, kind, leagues] of [['Sign in for Leagues only', 'join_private', true], ['Join public Rank too', 'join', true], ['Join with GitHub', 'join', false]] as const) {
  test(`${name} starts a sign-in while the public standings load`, async ({ page }) => {
    await page.addInitScript(() => {
      const held: (() => void)[] = [], begun: unknown[] = [];
      Object.assign(window, { begun, releaseStandings: () => { for (const go of held.splice(0)) go(); } });
      let inner: NonNullable<typeof window.__TAURI__>;
      Object.defineProperty(window, '__TAURI__', { get: () => inner, set: value => {
        const invoke = value.core.invoke;
        let holding = true;
        Object.assign(window, { stopHolding: () => { holding = false; } });
        value.core.invoke = async (command: string, args: Record<string, unknown>) => {
          if (command === 'load_leaderboard_rank' && holding) await new Promise<void>(go => held.push(go));
          if (command === 'begin_leaderboard') { begun.push(args); throw 'unavailable'; }
          return invoke(command, args);
        };
        inner = value;
      } });
    });
    const release = () => page.evaluate(() => { const w = window as unknown as { stopHolding: () => void; releaseStandings: () => void }; w.stopHolding(); w.releaseStandings(); });
    const env: Service = { DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } };
    await open(page, env, null);
    if (!leagues) await page.locator('[data-rank]').getByRole('group', { name: 'Views', exact: true }).getByRole('button', { name: 'Board', exact: true }).click();
    const signIn = leagues ? page.locator('[data-leagues="signed-out"]').getByRole('button', { name, exact: true }) : page.locator('[data-rank-join]');
    await expect(signIn).toBeVisible();
    if (await signIn.isDisabled()) await release();
    await signIn.click();
    await release();
    await expect.poll(() => page.evaluate(() => (window as unknown as { begun: unknown[] }).begun)).toEqual([{ kind, confirmed: true }]);
  });
}

test('create, invite, a friend joins, compare one week, then remove and leave', async ({ page }, info) => {
  const env: Service = { DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } };
  const alpha = await join(env, 'alpha', 1, false);
  const beta = await join(env, 'beta', 2, false);
  const gamma = await join(env, 'gamma', 3, false);
  await call(env, 'POST', '/v1/sync', alpha, { deviceId: device(1), rows: [row('2026-12-14', 1_200_000), row('2026-12-16', 800_000)] });
  await call(env, 'POST', '/v1/sync', beta, { deviceId: device(2), rows: [row('2026-12-15', 3_400_000), row('2026-12-16', 100_000), row('2026-12-17', 250_000)] });
  await open(page, env, alpha);

  await expect(page.locator('[data-leagues="joined"]')).toBeVisible();
  await expect(page.locator('[data-league-listed]')).not.toBeChecked();
  await page.locator('[data-league-new]').click();
  await page.getByLabel('League name').fill('Night owls');
  await page.getByLabel('Your alias in it').fill('Deb');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.locator('[data-league-name]')).toHaveText('Night owls');

  await page.locator('[data-league-invite]').click();
  const code = (await page.locator('[data-league-invite-code]').textContent())!;
  expect(code).toMatch(/^[0-9a-f]{32}$/);
  // A friend reviews the invitation and joins under an alias.
  expect((await call(env, 'POST', '/v1/invites/accept', beta, { code, alias: 'Bee' })).status).toBe(200);
  // Another friend declines a second invitation. Nothing is shared.
  await page.locator('[data-league-invite]').click();
  await expect(page.locator('[data-league-invite-code]')).not.toHaveText(code);
  const second = (await page.locator('[data-league-invite-code]').textContent())!;
  expect((await call(env, 'POST', '/v1/invites/decline', gamma, { code: second })).body).toEqual({ declined: true });

  await page.locator('[data-league-refresh]').click();
  const rows = page.locator('[data-league-row]');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Bee');
  await expect(rows.nth(0)).toContainText('3.8M');
  await expect(rows.nth(1)).toContainText('Deb');
  await expect(rows.nth(1)).toHaveAttribute('data-you', 'true');
  await expect(rows.nth(1).locator('.league-mosaic')).toHaveAttribute('data-tiles', '2');
  await expect(rows.nth(0).locator('.league-mosaic')).toHaveAttribute('data-tiles', '3');
  await expect(page.locator('[data-league-standings]')).not.toContainText('beta');
  await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => null))));
  await page.screenshot({ path: info.outputPath('leagues-standings.png') });

  // Last week has no uploads, and the history stops after four weeks.
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.locator('[data-league-week]')).toHaveText('Dec 7 – Dec 13');
  await expect(page.getByText('No uploads this week')).toBeVisible();
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.locator('[data-league-week]')).toHaveText('This week');

  // The organizer removes a member, who loses access at once.
  await rows.nth(0).locator('button').click();
  await page.locator('[data-league-remove]').click();
  await expect(rows).toHaveCount(1);
  const id = (await page.locator('.league-rail button[aria-pressed="true"]').getAttribute('data-league'))!;
  expect((await call(env, 'GET', `/v1/leagues/${id}`, beta)).status).toBe(404);

  // Leaving the only league ends it. Public Rank was never touched.
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await page.locator('[data-league-leave]').click();
  await expect(page.getByText('No leagues yet')).toBeVisible();
  expect(((await call(env, 'GET', '/v1/leaderboard?period=7d&metric=tokens', null)).body.entries as unknown[]).length).toBe(0);
});

test('joining with a code shows the audience and the shared fields first', async ({ page }, info) => {
  const env: Service = { DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } };
  const alpha = await join(env, 'alpha', 1, true);
  const beta = await join(env, 'beta', 2, false);
  const id = ((await call(env, 'POST', '/v1/leagues', beta, { name: 'Weekend hackers', alias: 'Bee' })).body.league as { id: string }).id;
  const code = (await call(env, 'POST', `/v1/leagues/${id}/invites`, beta, {})).body.code as string;
  await open(page, env, alpha);
  await expect(page.getByText('No leagues yet')).toBeVisible();
  await page.locator('[data-league-code]').click();
  await page.getByLabel('Invitation code').fill(code);
  await page.getByRole('button', { name: 'Review' }).click();
  const preview = page.locator('[data-league-preview]');
  await expect(preview).toContainText('Weekend hackers');
  await expect(preview).toContainText('Bee');
  await expect(preview).toContainText('Tokens, Estimated value, Active days, One tile per active day');
  await page.screenshot({ path: info.outputPath('leagues-invitation.png') });
  await page.getByLabel('Your alias in it').fill('Bee');
  await page.getByRole('button', { name: 'Join league' }).click();
  await expect(page.getByRole('alert')).toHaveText('Someone in this league already uses that alias.');
  await page.getByLabel('Your alias in it').fill('Deb');
  await page.getByRole('button', { name: 'Join league' }).click();
  await expect(page.locator('[data-league-name]')).toHaveText('Weekend hackers');
  await expect(page.locator('[data-league-row]')).toHaveCount(2);
  // The code is spent.
  expect((await call(env, 'POST', '/v1/invites/preview', alpha, { code })).body.error).toBe('invite_unavailable');
});
