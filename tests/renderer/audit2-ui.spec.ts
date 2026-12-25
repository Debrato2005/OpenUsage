import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { present, modeFor } from '../../desktop/src/presentation';
import { providerFailure } from '../../desktop/src/provider-errors';
import { accountIds, openMachine } from './machine-fixture';
import { fixClock } from './fixed-inputs';
import { navigate, openAccount, openPane, openScene, selectedCard } from './navigation';

// Repair · Audit Wave 2, the desktop UI. Synthetic IPC only. The website cases are in apps/web/test/workspace.spec.mjs.
type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
type Tauri = { __TAURI__: { core: { invoke: Invoke } } };
test.use({ actionTimeout: 5000 });

/** Replies that wait. The answer is made when the page asks, so a held reply has the state of that moment. */
type Gate = Window & { gate: { hold: string[]; held: { name: string; go: (error?: string) => void }[]; asked: string[] } };
function gateIpc() {
  const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke;
  const gate = (window as unknown as Gate).gate = { hold: [] as string[], held: [] as Gate['gate']['held'], asked: [] as string[] };
  core.invoke = async (command, args = {}) => {
    const name = command === 'league_request' ? `${args.action}:${args.league ?? ''}:${args.week ?? ''}` : command;
    gate.asked.push(name);
    let outcome: { value: unknown } | { error: unknown } = await inner(command, args).then(value => ({ value: structuredClone(value) }), (error: unknown) => ({ error }));
    if (gate.hold.some(start => name.startsWith(start))) await new Promise<void>(done => gate.held.push({ name, go: error => { if (error) outcome = { error }; done(); } }));
    if ('error' in outcome) throw outcome.error;
    return outcome.value;
  };
}
const hold = (page: Page, ...names: string[]) => page.evaluate(names => { (window as unknown as Gate).gate.hold = names; }, names);
const heldCount = (page: Page, name: string) => page.evaluate(name => (window as unknown as Gate).gate.held.filter(h => h.name.startsWith(name)).length, name);
const asked = (page: Page, name: string) => page.evaluate(name => (window as unknown as Gate).gate.asked.filter(own => own.startsWith(name)).length, name);
/** Lets the oldest held reply of this name go, then lets the page draw it. */
const release = (page: Page, name: string, error?: string) => page.evaluate(async ({ name, error }) => {
  const { held } = (window as unknown as Gate).gate, at = held.findIndex(h => h.name.startsWith(name));
  if (at < 0) throw new Error(`No held reply: ${name}`);
  held.splice(at, 1)[0]!.go(error);
  for (let i = 0; i < 3; i++) await new Promise(done => requestAnimationFrame(done));
}, { name, error });

/** Runs a script on the product modules in its own process, because a loop that never ends would also stop the test runner. */
function bounded(script: string) {
  const run = spawnSync('bun', ['-e', script], { cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL' });
  expect(run.error?.message ?? run.signal, 'the script ends within 5 seconds').toBeNull();
  expect(run.status, run.stderr).toBe(0);
  return JSON.parse(run.stdout) as unknown;
}

test.describe('F-02 the last calendar day (OU-UI-032)', () => {
  test('a calendar that ends on 9999-12-31 ends', () => {
    const script = (from: string, to: string) => bounded(`
      import { calendar } from './desktop/src/stage/calendar';
      const days = calendar('${from}', '${to}', [{ startDate: '9999-12-31', tool: 'claude', totalTokens: '7' }]);
      console.log(JSON.stringify(days.map(day => [day.date, day.total === null ? null : String(day.total)])));`);
    expect(script('2028-02-28', '2028-03-01')).toEqual([['2028-02-28', null], ['2028-02-29', null], ['2028-03-01', null]]);
    expect(script('9999-12-29', '9999-12-30')).toEqual([['9999-12-29', null], ['9999-12-30', null]]);
    expect(script('9999-12-29', '9999-12-31')).toEqual([['9999-12-29', null], ['9999-12-30', null], ['9999-12-31', '7']]);
    expect(script('9999-12-31', '9999-12-31')).toEqual([['9999-12-31', '7']]);
  });

  test('the Overview answers and draws Fingerprint and Records with that day saved', async ({ page }) => {
    test.setTimeout(20_000);
    await openMachine(page);
    await page.addInitScript(() => {
      const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke, last = '9999-12-31';
      core.invoke = async (command, args = {}) => {
        const reply = await inner(command, args) as Record<string, unknown> & { tools: { tool: string }[] };
        if (command !== 'load_local_usage') return reply;
        // The clock of the computer that wrote the log was wrong. The range is a week that ends on that day.
        const totals = (reply.tools as Record<string, unknown>[]).slice(0, 1).map(tool => ({ ...tool, inputTokens: '7', outputTokens: '0', cacheWriteTokens: '0', cacheReadTokens: '0', reasoningTokens: null, totalTokens: '7' }));
        return { ...reply, startDate: args.since === last ? last : '9999-12-25', endDate: last, startUtc: null, endUtc: null, hours: [], hourTools: [], sessions: [], projects: [], models: [],
          tools: totals, buckets: totals.length ? [{ startDate: last, tool: reply.tools[0]!.tool, totalTokens: '7' }] : [],
          activeDays: 1, longestStreakDays: 1, busiestDay: { date: last, totalTokens: '7' } };
      };
    });
    /** The poll ends at its limit also when the page never answers. The runner then ends the process of that page. */
    const shows = (selector: string, wanted: RegExp, what: string) => expect.poll(() => page.evaluate(selector => { const node = document.querySelector<HTMLElement>(selector); return node?.dataset.exactValue ?? node?.innerText ?? ''; }, selector).catch(() => 'no page'), { message: what, timeout: 5000 }).toMatch(wanted);
    await page.reload({ waitUntil: 'commit' });
    await shows('[data-overview-strip="tokens"] [data-exact-value]', /^7$/, 'Overview');
    await openScene(page, 'days');
    for (const [picture, option, table, day] of [
      ['Fingerprint', 'fingerprint', 'Usage fingerprint', /9999-12-31\s+7\b/],
      ['Records', 'records', 'Personal records in this period', /9999-12-31\s+\S/],
    ] as const) {
      await page.locator('.stage-options').getByRole('group', { name: 'Show as', exact: true }).getByRole('button', { name: picture, exact: true }).click({ noWaitAfter: true });
      const stage = `[data-stage="days"][data-stage-option="${option}"]`;
      await shows(`${stage} caption`, new RegExp(`^${table}$`), picture);
      await shows(`${stage} table`, day, `${picture}, the last day`);
    }
  });
});

test.describe('CDR-02 a replay and a model without every price (OU-STATE-002, OU-STATE-003, OU-LOG-013)', () => {
  const opus = 'claude-opus-5-5';
  // Rust adds a model only when each of its rows has a price. A tool may show the priced part with the mark Incomplete.
  /** The value of Claude Code and of its only model on each day, in micros. The amounts are on days that every shown step has passed. */
  async function replayed(page: Page, days: Record<string, string | null>, usual: string | null = '0') {
    await openMachine(page);
    await page.addInitScript(({ opus, days, usual }) => {
      const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke;
      core.invoke = async (command, args = {}) => {
        const reply = await inner(command, args) as { startDate: string; endDate: string; tools: { tool: string; totalTokens: string }[]; models: { tool: string }[] };
        if (command !== 'load_local_usage' || reply.startDate !== reply.endDate) return reply;
        const value = reply.startDate in days ? days[reply.startDate]! : usual, claude = reply.tools.find(t => t.tool === 'claude');
        return { ...reply, tools: reply.tools.map(t => t === claude ? { ...t, estimatedValueUsdMicros: value, estimateComplete: value !== null } : { ...t, estimatedValueUsdMicros: '0', estimateComplete: true }),
          models: [...claude ? [{ tool: 'claude', model: opus, totalTokens: claude.totalTokens, estimatedValueUsdMicros: value }] : [], ...reply.models.filter(m => m.tool !== 'claude').map(m => ({ ...m, estimatedValueUsdMicros: '0' }))] };
      };
    }, { opus, days, usual });
    await page.reload();
    const strip = (id: string) => page.locator(`[data-overview-strip="${id}"]`);
    await expect(strip('model')).toContainText(opus);
    await openScene(page, 'days');
    await expect(page.locator('[data-overview]')).toHaveAttribute('data-facts', 'ready');
    // The replay waits at a step while the page clock stands still.
    await page.clock.pauseAt(new Date('2026-12-20T07:00:00Z'));
    await page.keyboard.press('p');
    // The whole range has more days, so the first step shows that the replay started.
    await expect(strip('days')).toContainText(/Active days\s*1 day(?!s)/);
    await expect.poll(async () => { await page.clock.runFor(120); return strip('days').innerText(); }, { intervals: [20], timeout: 15_000 }).toMatch(/Active days\s*1[5-9] days/i);
    await expect(strip('model')).toContainText(opus);
    return strip;
  }
  const row = (page: Page, name: string) => page.locator('[data-detail-panel][open] dt', { hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]');

  const priced = { '2026-11-24': '1250000', '2026-11-26': '2500000' }, bare = '2026-11-28';
  /** Checks that the synthetic days have usage, then reads both amounts of one step in the middle. */
  async function amounts(page: Page, days: Record<string, string | null>, usual?: string | null) {
    const strip = await replayed(page, days, usual);
    for (const [date, value] of Object.entries(days)) expect(await page.evaluate(async ({ date, opus }) => (await (window as unknown as Tauri).__TAURI__.core.invoke('load_local_usage', { since: date, until: date, period: 'day' }) as { models: { model: string; estimatedValueUsdMicros: string | null }[] }).models.find(m => m.model === opus)?.estimatedValueUsdMicros, { date, opus }), `usage on ${date}`).toBe(value);
    const mark = await strip('value').getByText('Incomplete', { exact: true }).count();
    await strip('value').getByRole('button').click();
    const tool = await row(page, 'Claude Code').innerText();
    await page.locator('[data-detail-panel][open] [data-detail-panel-close]').click();
    await strip('model').getByRole('button').click();
    await expect(row(page, 'Model')).toHaveText(opus);
    return { mark, tool, model: await row(page, 'Estimated value').innerText() };
  }

  test('after a day without a price, the tool gives the priced part and the model gives no amount', async ({ page }) => {
    expect(await amounts(page, { ...priced, [bare]: null })).toEqual({ mark: 1, tool: '$3.75. Some models have no price.', model: 'Not available' });
  });

  test('with every price, both give the exact amount', async ({ page }) => {
    expect(await amounts(page, { ...priced, [bare]: '10000' })).toEqual({ mark: 0, tool: '$3.76', model: '$3.76 at public API prices, not money paid' });
  });

  test('days without any price give no amount', async ({ page }) => {
    expect(await amounts(page, { [bare]: null }, null)).toMatchObject({ tool: 'Not available', model: 'Not available' });
  });

  test('measured zeros give zero', async ({ page }) => {
    expect(await amounts(page, { [bare]: '0' })).toEqual({ mark: 0, tool: '$0.00', model: '$0.00 at public API prices, not money paid' });
  });
});

test.describe('INV-09 the cache read rate of a tool (OU-CACHE-002, AT-144)', () => {
  // [uncached input, cache reads, cache writes, output, reasoning], then the rate or the reason that Rust sends, and the rate on the page.
  const cases: [string, (number | null)[], string | null, string | null, RegExp][] = [
    ['output and reasoning stay outside: 18 of 100 input', [82, 18, 0, 90, 10], '18', null, /^18(\.0+)?%$/],
    ['a cache write is input and counts once', [32, 18, 50, 100, null], '18', null, /^18(\.0+)?%$/],
    ['zero reads of 10 is a measured zero', [10, 0, 0, 90, null], '0', null, /^0(\.0+)?%$/],
    ['no input at all has no rate', [0, 0, 0, 90, null], null, 'No input tokens', /^Not available/],
    ['a missing input count has no rate', [null, 18, 0, 90, null], null, 'Input tokens missing', /^Not available/],
    ['a missing cache read count has no rate', [82, null, 0, 90, null], null, 'Cache reads missing', /^Not available/],
    ['a missing cache write count has no rate', [82, 18, null, 90, null], null, 'Cache writes missing', /^Not available/],
    // Every count is there, so only the reply of Rust says that they do not belong together.
    ['counts of different scopes have no rate', [82, 18, 0, 90, null], null, 'Incompatible scope', /^Not available/],
    ['counts with an unknown overlap have no rate', [82, 18, 0, 90, null], null, 'Overlap unknown', /^Not available/],
    ['more reads than input have no rate', [82, 18, 0, 90, null], null, 'Cache reads exceed input', /^Not available/],
  ];
  for (const [name, counts, percent, reason, shown] of cases) test(name, async ({ page }) => {
    await openMachine(page);
    await page.addInitScript(({ counts, percent, reason }) => {
      const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke;
      core.invoke = async (command, args = {}) => {
        const reply = await inner(command, args) as { tools: { tool: string }[] };
        if (command !== 'load_local_usage') return reply;
        const text = (n: number | null) => n === null ? null : String(n), [input, read, write, output, reasoning] = counts;
        return { ...reply, tools: reply.tools.map(t => t.tool !== 'claude' ? t : { ...t, inputTokens: text(input!), cacheReadTokens: text(read!), cacheWriteTokens: text(write!), outputTokens: text(output!), reasoningTokens: text(reasoning!),
          totalTokens: String([input, read, write, output].reduce<number>((sum, n) => sum + (n ?? 0), 0)), inputCacheHitPercent: percent, cacheHitReason: reason }) };
      };
    }, { counts, percent, reason });
    await page.reload();
    await expect(page.locator('[data-overview-strip="tokens"] [data-exact-value]')).toHaveAttribute('data-exact-value', /[1-9]/);
    await page.keyboard.press('Control+k');
    await page.locator('[data-find][open]').getByRole('combobox').fill('tool claude');
    await page.keyboard.press('Enter');
    const dock = page.locator('[data-entity-dock="tool:claude"]'), details = page.locator('[data-detail-panel][open]'), rate = (root: ReturnType<Page['locator']>) => root.locator('dt', { hasText: /^Cache read$/ }).locator('xpath=following-sibling::dd[1]');
    await expect(rate(dock)).toHaveText(shown);
    await dock.locator('.entity-dock-value').click();
    await expect(rate(details)).toHaveText(shown);
    // The details hold the reasons (OU-DES-007).
    if (reason) await expect(details.getByText(reason)).toBeVisible();
  });
});

/** The panel or a widget with its own synthetic workspace. `window.desk` is the state that Rust would build at that moment. */
type Desk = Window & { desk: { presentationMode: boolean; actions: unknown[]; limits: Record<string, unknown>[] } };
async function openSurface(page: Page, query: string, limits: Record<string, unknown>[], failFirst = false) {
  await page.setViewportSize({ width: 380, height: 620 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixClock(page);
  await page.addInitScript(({ limits, failFirst }) => {
    const desk = (window as unknown as Desk).desk = { presentationMode: false, actions: [] as unknown[], limits };
    let fail = failFirst;
    const surface = (id: string, kind: string) => ({ id, kind, name: id, enabled: true, scope: { profiles: [], providers: [], limits: [] }, metrics: { showPercent: true, showReset: true, showTools: true, showAge: true }, order: [], hidden: [], direction: 'remaining', density: 'compact', view: 'expanded', columns: 1, pageSize: 16, cycleEnabled: false, cycleSeconds: 10, paceState: true, paceMark: true, paceProjection: true, accent: 'neutral', monitor: null, bounds: null });
    (window as unknown as Tauri).__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'tray_action') { desk.actions.push(args); return null; }
      if (command !== 'load_surfaces') throw 'unavailable';
      if (fail) { fail = false; throw 'storage_unavailable'; }
      const on = desk.presentationMode;
      return { presentationMode: on, surfaces: [surface('panel', 'panel'), surface('desk-a', 'widget')], summary: { monitoring: 'running', signInActive: false,
        limits: desk.limits.map(limit => ({ ...limit, ...(on ? { profileLabel: `Account ${String(limit.profileId).slice(0, 8)}` } : {}) })), tools: [{ tool: 'claude', date: '2026-12-20', timeZone: 'UTC', tokens: '1234567' }] } };
    } } };
  }, { limits, failFirst });
  await page.addInitScript(gateIpc);
  await page.goto(`/panel.html${query}`);
}
const limit = (n: number, extra: Record<string, unknown> = {}) => ({ key: `${n}/codex/primary`, profileId: `6200000${n}-0000-4000-8000-000000000000`, profileLabel: `Synthetic ${n}`, provider: 'codex', limitName: null, durationMins: 300, remainingPercent: 65, resetsAtUtc: '2026-12-20T09:00:00.000Z', observedAtUtc: '2026-12-20T06:28:00.000Z', mark: null, connectionState: 'connected',
  pace: { state: 'not_available', evenPaceBp: null, rateBpPerHour: null, projectedUsedBp: null }, ...extra });
const surfaces = [['the tray panel', ''], ['a widget', '?surface=widget&instance=desk-a']] as const;

for (const [name, query] of surfaces) test(`RS-02 ${name} shows no live meter for an account that must sign in (OU-PORT-006, OU-QUOTA-015)`, async ({ page }) => {
  const out = (['authentication_required', 'unauthorized'] as const).flatMap((connectionState, i) => [65, 35, 8].map((remainingPercent, j) => limit(i * 3 + j + 1, { connectionState, remainingPercent })));
  await openSurface(page, query, [...out, limit(7, { mark: 'stale' }), limit(8)]);
  const row = (n: number) => page.locator(`[data-limit="${n}/codex/primary"]`), fill = (n: number) => row(n).locator('.panel-meter span').evaluate(node => getComputedStyle(node).backgroundImage);
  await expect(page.locator('[data-surface-row]')).toHaveCount(8);
  expect(await fill(8)).not.toBe(await fill(7));
  for (const [i, { remainingPercent }] of out.entries()) {
    await expect(row(i + 1)).toContainText('Sign-in needed');
    // The saved reading stays (OU-STATE-002). Only its live colour goes.
    await expect(row(i + 1)).toContainText(`${remainingPercent}%`);
    await expect(row(i + 1).locator('.panel-meter'), `${out[i]!.connectionState} ${remainingPercent}`).toHaveAttribute('data-level', 'marked');
    expect(await fill(i + 1)).toBe(await fill(7));
  }
  await expect(row(8).locator('.panel-meter')).toHaveAttribute('data-level', 'plenty');
});

test.describe('RS-03 the panel and its reads (OU-PROJ-003, SC-067)', () => {
  const email = 'owner@example.invalid', panel = (page: Page) => page.locator('#panel'), dashboard = (page: Page) => page.getByRole('button', { name: 'Open dashboard', exact: true });
  const changed = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event('openusage:surfaces')); });
  const actions = (page: Page) => page.evaluate(() => (window as unknown as Desk).desk.actions);

  for (const [name, query] of surfaces) test(`${name} stays hidden when a read from before presentation mode answers last`, async ({ page }) => {
    await openSurface(page, query, [limit(1, { profileLabel: email })]);
    await expect(panel(page)).toContainText(email);
    await expect(panel(page)).toContainText('1,234,567');
    // The timer asks while the mode is off, and that reply is slow.
    await hold(page, 'load_surfaces');
    await page.clock.runFor(30_000);
    await expect.poll(() => heldCount(page, 'load_surfaces')).toBe(1);
    await hold(page);
    await page.evaluate(() => { (window as unknown as Desk).desk.presentationMode = true; });
    await changed(page);
    await expect(panel(page)).toContainText('Account 62000001');
    await expect(panel(page)).not.toContainText(email);
    await release(page, 'load_surfaces');
    await expect(panel(page)).toContainText('Account 62000001');
    await expect(panel(page)).not.toContainText(email);
    await expect(panel(page)).not.toContainText('1,234,567');
  });

  test('a late failure of an old read does not replace a newer reading', async ({ page }) => {
    await openSurface(page, '', [limit(1)]);
    await expect(panel(page)).toContainText('65%');
    await hold(page, 'load_surfaces');
    await page.clock.runFor(30_000);
    await expect.poll(() => heldCount(page, 'load_surfaces')).toBe(1);
    await hold(page);
    await page.evaluate(() => { (window as unknown as Desk).desk.limits[0]!.remainingPercent = 64; });
    await changed(page);
    await expect(panel(page)).toContainText('64%');
    await release(page, 'load_surfaces', 'storage_unavailable');
    await expect(panel(page)).toContainText('64%');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  for (const [name, query] of surfaces) test(`${name} keeps Open dashboard after a read that failed`, async ({ page }) => {
    await openSurface(page, query, [limit(1)], true);
    await expect(page.getByRole('alert')).toHaveText('OpenUsage could not read the saved readings.');
    await expect(dashboard(page)).toBeVisible();
    await dashboard(page).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => actions(page)).toEqual([{ action: 'dashboard' }]);
    // It also stays when a surface that already showed readings fails, and the next good read clears the message.
    await changed(page);
    await expect(panel(page)).toContainText('65%');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await hold(page, 'load_surfaces');
    await changed(page);
    await expect.poll(() => heldCount(page, 'load_surfaces')).toBe(1);
    await release(page, 'load_surfaces', 'storage_unavailable');
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(dashboard(page)).toBeVisible();
  });
});

test.describe('RS-06 the coverage of saved plans (OU-STATE-002, OU-STATE-003)', () => {
  const third = '77777777-7777-4777-8777-777777777777', names = ['Work', 'Personal', 'Third'];
  type Room = boolean | null;
  /** The room of each account in each of the 42 blocks. The rest of the blocks has no reading. `early` puts one reading just before the first block. */
  async function open(page: Page, blocks: Room[][], early = false) {
    await openMachine(page, { workbench: true });
    await page.addInitScript(({ ids, blocks, early }) => {
      const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke, HOUR = 3_600_000, STEP = 300_000;
      const plan = (id: string) => `${id.slice(0, 8)}-4444-4444-8444-444444444444`;
      core.invoke = async (command, args = {}) => {
        if (command === 'list_profiles') {
          const view = await inner(command, args) as { profiles: Record<string, unknown>[] };
          return { activeProfiles: ids.length, profiles: ids.map((id, i) => ({ ...view.profiles[Math.min(i, 1)]!, id, label: ['Work', 'Personal', 'Third'][i] })) };
        }
        if (command === 'load_profile_quota' && args.profileId === ids[2]) return null;
        if (command === 'list_subscriptions') {
          const view = await inner(command, args) as { records: Record<string, unknown>[] };
          return { ...view, records: view.records.map(record => ({ ...record, id: plan(String(args.profileId)) })) };
        }
        if (command !== 'subscription_coverage') return inner(command, args);
        const a = ids.findIndex(id => plan(id) === args.first), b = ids.findIndex(id => plan(id) === args.second), from = Number(args.from), checks: [number, string][] = [], counts = { both: 0, onlyA: 0, onlyB: 0, neither: 0, unknown: 0 };
        for (let time = early ? from - STEP : from; time < Number(args.to); time += STEP) {
          const block = early ? time < from ? blocks[0] : undefined : blocks[Math.floor((time - from) / (8 * HOUR))], x = block?.[a] ?? null, y = block?.[b] ?? null;
          const kind = x === null || y === null ? 'unknown' : x ? y ? 'both' : 'a' : y ? 'b' : 'neither';
          checks.push([time, kind]); counts[kind === 'a' ? 'onlyA' : kind === 'b' ? 'onlyB' : kind]++;
        }
        return { ...counts, checks };
      };
    }, { ids: [...accountIds, third].slice(0, blocks[0]!.length), blocks, early });
    await page.reload();
    await openAccount(page, accountIds[0]);
    await selectedCard(page).getByRole('group', { name: 'Account view', exact: true }).getByRole('button', { name: 'Coverage', exact: true }).click();
    const counts = selectedCard(page).locator('.coverage-counts');
    await expect(counts).toBeVisible();
    await expect(selectedCard(page).locator('.coverage-names')).toHaveText(names.slice(0, blocks[0]!.length).join(''));
    return (name: string) => counts.locator('dt', { hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]');
  }

  test('with three accounts, a block without a reading of one account is not Some, One or None', async ({ page }) => {
    const count = await open(page, [
      [true, true, true], [true, true, false], [true, false, false], [false, false, false],
      [true, true, null], [true, false, null], [false, false, null], [false, null, true],
    ]);
    await expect(count('All 3')).toHaveText('1');
    await expect(count('Some')).toHaveText('1');
    await expect(count('One')).toHaveText('1');
    await expect(count('None')).toHaveText('1');
  });

  test('with two accounts, only blocks with both readings count', async ({ page }) => {
    const count = await open(page, [[true, true], [true, false], [false, true], [false, false], [true, null], [null, false]]);
    await expect(count('Both')).toHaveText('1');
    await expect(count('One')).toHaveText('2');
    await expect(count('None')).toHaveText('1');
  });

  test('a reading just before the first block counts in that block and is not lost', async ({ page }) => {
    const count = await open(page, [[true, true]], true);
    await expect(count('Both')).toHaveText('1');
    await expect(count('None')).toHaveText('0');
  });
});

test.describe('RS-07 Settings → Website while a check is slow (OU-SEC-023, OU-SYNC-009, OU-SYNC-020)', () => {
  const pane = (page: Page) => page.locator('#settings-website'), key = (page: Page, name: string) => pane(page).getByRole('button', { name, exact: true });
  const sent = (page: Page, command: string) => page.evaluate(command => (window as unknown as { site: { calls: string[] } }).site.calls.filter(own => own === command).length, command);
  async function open(page: Page, state: 'linked' | 'linking', waits?: string) {
    await openMachine(page);
    await page.addInitScript(state => {
      const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke, calls: string[] = [], browsers = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'];
      const base = { configured: true, authorizing: null, lastSyncAtMs: null, pending: false, retryAtMs: null, browsers: null, issue: null, lastRefresh: null, sharing: null };
      const sharing = (hidden: string[]) => ({ reviewed: true, leagues: true, accounts: [], tools: [{ id: 'codex', label: 'Codex', shared: !hidden.includes('codex') }] });
      let own: Record<string, unknown> = state === 'linking' ? { ...base, state, authorizing: { userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', expiresInSeconds: 900 } } : { ...base, state, browsers, sharing: sharing([]) };
      Object.assign(window, { site: { calls } });
      core.invoke = async (command, args = {}) => {
        if (!command.includes('private_sync') && command !== 'sync_private_now') return inner(command, args);
        calls.push(command);
        if (command === 'open_private_sync_login_page') return null;
        if (command === 'revoke_private_sync_browser') own = { ...own, browsers: (own.browsers as string[]).filter(id => id !== args.browserId) };
        if (command === 'set_private_sync_sharing') own = { ...own, sharing: sharing(args.hiddenTools as string[]) };
        if (command === 'sync_private_now') own = { ...own, lastSyncAtMs: Date.UTC(2026, 11, 20, 6) };
        if (command === 'set_private_sync_paused') own = { ...own, state: args.paused ? 'paused' : 'linked' };
        if (command === 'unlink_private_sync' || command === 'cancel_private_sync_link') own = { ...base, state: 'not_linked' };
        return own;
      };
    }, state);
    await page.addInitScript(gateIpc);
    await page.reload();
    await navigate(page, 'settings');
    if (waits) await hold(page, waits);
    await openPane(page, 'website');
    await expect(key(page, state === 'linked' ? 'Sync now' : 'Open GitHub')).toBeEnabled();
  }
  /** One timed check starts now, and its reply waits. */
  async function slowCheck(page: Page) {
    await hold(page, 'load_private_sync');
    await page.clock.runFor(15_000);
    await expect.poll(() => heldCount(page, 'load_private_sync')).toBeGreaterThan(0);
    await hold(page);
  }
  const releaseAll = async (page: Page) => { while (await heldCount(page, 'load_private_sync')) await release(page, 'load_private_sync'); };

  test('an old reply does not bring back a browser that was removed', async ({ page }) => {
    await open(page, 'linked');
    await expect(key(page, 'Remove')).toHaveCount(2);
    await slowCheck(page);
    await key(page, 'Remove').first().click();
    await expect(key(page, 'Remove')).toHaveCount(1);
    await releaseAll(page);
    await expect(key(page, 'Remove')).toHaveCount(1);
  });

  test('an old reply does not bring back a sharing choice or the time before the sync', async ({ page }) => {
    await open(page, 'linked');
    await pane(page).getByText('Leave something out').click();
    await slowCheck(page);
    await pane(page).getByRole('checkbox', { name: 'Codex' }).uncheck();
    await key(page, 'Save').click();
    await expect(pane(page)).toContainText('1 left out');
    await key(page, 'Sync now').click();
    await expect(pane(page)).not.toContainText('Not yet');
    await releaseAll(page);
    await expect(pane(page).getByRole('checkbox', { name: 'Codex' })).not.toBeChecked();
    await expect(pane(page)).toContainText('1 left out');
    await expect(pane(page)).not.toContainText('Not yet');
  });

  test('the first list of browsers does not bring back a sharing choice or the time before the sync', async ({ page }) => {
    const list = 'load_private_sync_browsers';
    await open(page, 'linked', list);
    // The pane asks for this list once, when it opens. No timer asks again.
    await expect.poll(() => heldCount(page, list)).toBe(1);
    await hold(page);
    await pane(page).getByText('Leave something out').click();
    await pane(page).getByRole('checkbox', { name: 'Codex' }).uncheck();
    await key(page, 'Save').click();
    await expect(pane(page)).toContainText('1 left out');
    await key(page, 'Sync now').click();
    await expect(pane(page)).not.toContainText('Not yet');
    await release(page, list);
    await expect(pane(page)).toContainText('1 left out');
    await expect(pane(page).getByRole('checkbox', { name: 'Codex' })).not.toBeChecked();
    await expect(pane(page)).not.toContainText('Not yet');
    await expect(key(page, 'Remove')).toHaveCount(2);
  });

  test('an old reply does not undo Pause or Unlink', async ({ page }) => {
    await open(page, 'linked');
    await slowCheck(page);
    await key(page, 'Pause').click();
    await expect(key(page, 'Resume')).toBeEnabled();
    await releaseAll(page);
    await expect(key(page, 'Resume')).toBeVisible();
    await expect(pane(page).getByText('Paused', { exact: true })).toBeVisible();
    await slowCheck(page);
    await key(page, 'Unlink').click();
    await pane(page).getByRole('button', { name: 'Confirm unlink', exact: true }).click();
    await expect(key(page, 'Sign in with GitHub')).toBeVisible();
    await releaseAll(page);
    await expect(key(page, 'Sign in with GitHub')).toBeVisible();
  });

  test('a failed check says nothing inside the question about Unlink, and a failed unlink does', async ({ page }) => {
    await open(page, 'linked');
    await slowCheck(page);
    await key(page, 'Unlink').click();
    const question = page.getByRole('alertdialog', { name: 'Unlink this desktop?', exact: true }), confirm = question.getByRole('button', { name: 'Confirm unlink', exact: true });
    await expect(confirm).toBeEnabled();
    await release(page, 'load_private_sync', 'remote_unavailable');
    await expect(question).toBeVisible();
    await expect(question.getByRole('alert')).toHaveCount(0);
    await expect(question).not.toContainText('could not be reached');
    await hold(page, 'unlink_private_sync');
    await confirm.click();
    await expect.poll(() => heldCount(page, 'unlink_private_sync')).toBe(1);
    await release(page, 'unlink_private_sync', 'remote_refused');
    await expect(question).toContainText('The website refused the request.');
  });

  for (const [name, command] of [['Open GitHub', 'open_private_sync_login_page'], ['Cancel', 'cancel_private_sync_link']] as const) test(`${name} runs once while the sign-in works on it`, async ({ page }) => {
    await open(page, 'linking');
    await hold(page, command);
    await key(page, name).click();
    await expect.poll(() => heldCount(page, command)).toBe(1);
    for (const own of ['Open GitHub', 'Cancel']) await expect(key(page, own), own).toBeDisabled();
    expect(await sent(page, command)).toBe(1);
    await hold(page);
    await release(page, command);
    if (name === 'Cancel') await expect(key(page, 'Sign in with GitHub')).toBeEnabled();
    else for (const own of ['Open GitHub', 'Cancel']) await expect(key(page, own), own).toBeEnabled();
  });
});

const rank = (page: Page) => page.locator('[data-workspace-view="rank"]');
const showView = (page: Page, name: string) => rank(page).getByRole('group', { name: 'Views', exact: true }).getByRole('button', { name, exact: true }).click();

test.describe('RS-08 the Rank board in a narrow window (OU-ACC-007, OU-BOARD-014)', () => {
  for (const width of [320, 390, 600]) test(`it shows the measure that orders it at ${width} px`, async ({ page }) => {
    await openMachine(page, { width, height: 800, pages: {} });
    await page.addInitScript(() => {
      const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke;
      const people = (metric: unknown) => [['ada', '5000000000', '90000000'], ['synthetic-user', '7000000000', '45000000'], ['cleo', '3000000000', metric === 'value' ? '12340000' : null]]
        .sort((a, b) => Number(b[metric === 'value' ? 2 : 1]) - Number(a[metric === 'value' ? 2 : 1]))
        .map(([login, totalTokens, estimatedValueMicros], i) => ({ rank: String(i + 1), login, totalTokens, estimatedValueMicros, activeDays: '12', lastActive: '2026-12-19' }));
      core.invoke = async (command, args = {}) => {
        const reply = await inner(command, args);
        if (command !== 'load_leaderboard_rank') return reply;
        const board = people(args.metric);
        return { ...reply as object, totalParticipants: '3', entry: board.find(row => row.login === 'synthetic-user'), board };
      };
    });
    await page.reload();
    await navigate(page, 'rank');
    await showView(page, 'Board');
    const rows = rank(page).locator('[data-rank-row]'), by = (name: string) => rank(page).getByRole('group', { name: 'Rank by', exact: true }).getByRole('button', { name, exact: true }).click();
    /** The measures that a person can see in each row: painted, and inside the row and every box that cuts its content. */
    const seen = () => rows.evaluateAll(all => all.map(row => [...row.querySelectorAll<HTMLElement>('.rank-metric-col')].filter(node => {
      const own = node.getBoundingClientRect();
      if (!own.width || !own.height || node.scrollWidth > node.clientWidth + 1 || !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
      for (let box: HTMLElement | null = node; box; box = box === row ? null : box.parentElement) {
        const style = getComputedStyle(box), edge = box.getBoundingClientRect();
        if (style.clipPath !== 'none' || Number(style.opacity) < .5) return false;
        if ((box === row || style.overflow !== 'visible') && (own.left < edge.left - 1 || own.right > edge.right + 1 || own.top < edge.top - 1 || own.bottom > edge.bottom + 1)) return false;
      }
      return own.left >= 0 && own.right <= innerWidth;
    }).map(node => node.textContent)));
    await expect(rows.first()).toContainText('synthetic-user');
    await expect.poll(seen).toEqual([['7,000,000,000'], ['5,000,000,000'], ['3,000,000,000']].map(own => expect.arrayContaining(own)));
    await by('Estimated value');
    await expect(rows.first()).toContainText('ada');
    await expect.poll(seen).toEqual(['$90', '$45', '$12.34'].map(value => expect.arrayContaining([value])));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

test.describe('RS-09 Leagues (OU-LEAGUE-001, OU-LEAGUE-003)', () => {
  const A = 'a'.repeat(24), B = 'b'.repeat(24), code = 'c'.repeat(32);
  const league = (page: Page, id: string) => page.locator(`[data-league="${id}"]`), rows = (page: Page) => page.locator('[data-league-row]'), title = (page: Page) => page.locator('[data-league-name]');
  async function open(page: Page, tie = false) {
    await openMachine(page, { pages: {} });
    await page.addInitScript(({ A, B, code, tie }) => {
      const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke, DAY = 86_400_000, iso = (time: number) => new Date(time).toISOString().slice(0, 10);
      const names = { [A]: 'Night owls', [B]: 'Copper circle' };
      core.invoke = async (command, args = {}) => {
        if (command !== 'league_request') return inner(command, args);
        const id = String(args.league), today = Date.parse(iso(Date.now())), monday = iso(today - ((new Date(today).getUTCDay() + 6) % 7) * DAY), start = String(args.week ?? monday);
        switch (args.action) {
          case 'list': return { leagues: [A, B].map(id => ({ id, name: names[id], alias: 'Deb', organizer: true, members: '2' })) };
          case 'listing': return { listed: false };
          case 'invite': return { code, expiresAt: '2026-12-21T06:30:00.000Z' };
          case 'standings': {
            // Each league has its own friend, and each week its own count.
            const friend = id === A ? 'Owl friend' : 'Copper friend', most = tie ? '2000000' : start === '2026-12-14' ? '3000000' : start === '2026-12-07' ? '4000000' : '5000000';
            const member = (rank: string, alias: string, you: boolean, totalTokens: string) => ({ rank, alias, organizer: you, you, totalTokens, estimatedValueMicros: null, activeDays: '1', tiles: [start] });
            return { title: 'Self-reported', league: { id, name: names[id] }, week: { start, end: iso(Date.parse(start) + 6 * DAY) }, snapshotAt: '2026-12-20T06:00:00.000Z', members: [member('1', friend, false, most), member('2', 'Deb', true, '2000000')] };
          }
        }
        throw 'unavailable';
      };
    }, { A, B, code, tie });
    await page.addInitScript(gateIpc);
    await page.reload();
    await navigate(page, 'rank');
    await showView(page, 'Leagues');
    await expect(title(page)).toHaveText('Night owls');
    await expect(rows(page).first()).toContainText('Owl friend');
  }

  test('no league shows the members of another one while its standings load', async ({ page }) => {
    await open(page);
    await hold(page, 'standings');
    await league(page, B).click();
    await expect(title(page)).toHaveText('Copper circle');
    await expect.poll(() => heldCount(page, `standings:${B}`)).toBe(1);
    await expect(rows(page)).toHaveCount(0);
    // Back to the first league before the second one answers. Its late reply belongs to no visible league.
    await league(page, A).click();
    await expect(title(page)).toHaveText('Night owls');
    await release(page, `standings:${B}`);
    await expect.poll(() => heldCount(page, `standings:${A}`)).toBe(1);
    await expect(rows(page).filter({ hasText: 'Copper friend' })).toHaveCount(0);
    await release(page, `standings:${A}`);
    await expect(rows(page).first()).toContainText('Owl friend');
  });

  test('no week shows the numbers of another one', async ({ page }) => {
    await open(page);
    await expect(rows(page).first()).toContainText('3M');
    await hold(page, 'standings');
    await page.getByRole('button', { name: 'Previous week' }).click();
    await expect(page.locator('[data-league-week]')).toHaveText('Dec 7 – Dec 13');
    await expect.poll(() => heldCount(page, 'standings')).toBe(1);
    await expect(rows(page).filter({ hasText: '3M' })).toHaveCount(0);
    await release(page, 'standings');
    await expect(rows(page).first()).toContainText('4M');
  });

  test('a week that answers late does not show its numbers under this week', async ({ page }) => {
    await open(page);
    await hold(page, 'standings');
    await page.getByRole('button', { name: 'Previous week' }).click();
    await expect.poll(() => heldCount(page, `standings:${A}:2026-12-07`)).toBe(1);
    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(page.locator('[data-league-week]')).toHaveText('This week');
    // League requests go one at a time (rank/queue.ts), so the old week answers while the new request still waits its turn.
    const old = rows(page).filter({ hasText: '4M' });
    await release(page, `standings:${A}:2026-12-07`);
    // This week either stayed on the page or is asked for again. Both leave no number of the old week.
    await expect.poll(async () => await heldCount(page, `standings:${A}:`) + await rows(page).filter({ hasText: '3M' }).count()).toBeGreaterThan(0);
    await expect(old).toHaveCount(0);
    await hold(page);
    while (await heldCount(page, 'standings')) await release(page, 'standings');
    await expect(rows(page).first()).toContainText('3M');
    await expect(rows(page)).toHaveCount(2);
    await expect(old).toHaveCount(0);
    await expect(page.locator('[data-league-week]')).toHaveText('This week');
    await expect(rank(page)).toContainText('Dec 14 – Dec 20, UTC');
  });

  test('an invitation stays with the league that made it', async ({ page }) => {
    await open(page);
    await hold(page, 'invite');
    await page.locator('[data-league-invite]').click();
    await expect.poll(() => heldCount(page, 'invite')).toBe(1);
    await league(page, B).click();
    await expect(title(page)).toHaveText('Copper circle');
    await release(page, 'invite');
    await expect(rows(page).first()).toContainText('Copper friend');
    await expect(page.locator('[data-league-invitation]')).toHaveCount(0);
    await hold(page);
    await page.locator('[data-league-invite]').click();
    await expect(page.locator('[data-league-invite-code]')).toHaveText(code);
  });

  test('a tie says Tied and never 0 behind', async ({ page }) => {
    await open(page, true);
    const own = rank(page).getByRole('region', { name: 'This league', exact: true });
    await expect(own).toContainText(/Tied with\s*Owl friend/);
    await expect(own).not.toContainText(/\b0( tokens)? behind/);
  });

  test('a distance keeps its number', async ({ page }) => {
    await open(page);
    await expect(rank(page).getByRole('region', { name: 'This league', exact: true })).toContainText(/1M( tokens)? behind\s*Owl friend/);
  });

  test('a league loads its standings also when the list failed at that moment', async ({ page }) => {
    await open(page);
    await hold(page, 'list:');
    await page.locator('[data-league-refresh]').click();
    await expect.poll(() => heldCount(page, 'list:')).toBe(1);
    await league(page, B).click();
    await expect(title(page)).toHaveText('Copper circle');
    await hold(page);
    await release(page, 'list:', 'remote_unavailable');
    await expect(rows(page).first()).toContainText('Copper friend');
  });

  test('after Sunday the next look shows the new week with its own numbers', async ({ page }) => {
    await open(page);
    const before = await asked(page, 'standings');
    await expect(rank(page)).toContainText('Dec 14 – Dec 20, UTC');
    await page.clock.fastForward('17:31:00');
    // Any action draws the page again, and its week is then the week of the new Monday.
    await page.locator('[data-league-new]').click();
    await expect(rank(page)).toContainText('Dec 21 – Dec 27, UTC');
    await expect.poll(() => asked(page, 'standings')).toBeGreaterThan(before);
    await expect(rows(page).first()).toContainText('5M');
  });

  test('two clicks on a member in one frame open one dialog without an error', async ({ page }) => {
    await open(page);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(String(error)));
    // Both clicks come before the frame that opens the dialog, so it is asked to open twice.
    await rows(page).first().getByRole('button').evaluate((button: HTMLElement) => { button.click(); button.click(); });
    await expect(page.getByRole('dialog', { name: 'Member', exact: true })).toBeVisible();
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(errors).toEqual([]);
  });
});

test.describe('F-04 names that every object has (OU-PROJ-003, OU-STATE-008)', () => {
  const inherited = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf'];

  test('a provider error with such a name gives the general message', async ({ page }) => {
    const general = providerFailure('synthetic_unknown_error');
    expect(general).toMatch(/could not complete this request/);
    for (const name of inherited) expect.soft(providerFailure(name), name).toBe(general);
    expect(providerFailure('provider_quota_failed')).toMatch(/could not read quotas/);
    // The same reply on the page: Start monitoring fails, and the page stays.
    const errors: string[] = [];
    let ready = false;
    // WebKit reports the unfinished imports of a page that reloads, so only the page under test counts.
    page.on('pageerror', error => { if (ready) errors.push(String(error)); });
    for (const name of ['__proto__', 'constructor']) {
      ready = false;
      await openMachine(page);
      await page.addInitScript(name => {
        const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke;
        core.invoke = async (command, args) => { if (/^(start|resume|pause)_/.test(command) && command.includes('monitoring')) throw name; return inner(command, args); };
      }, name);
      await page.reload();
      await navigate(page, 'accounts');
      const start = page.locator('[data-monitoring-start]').first();
      await expect(start).toBeEnabled();
      ready = true;
      await start.click();
      await expect.soft(page.getByText(general, { exact: true }).first(), name).toBeVisible();
      await expect.soft(page.locator('[data-workspace-view="accounts"]'), name).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test('presentation mode masks its own commands only', async () => {
    let asks = 0;
    const ask = async () => { asks++; return { presentationMode: true }; };
    for (const name of inherited) expect.soft(modeFor(name, ask), name).toBeNull();
    expect.soft(asks).toBe(0);
    present('set_presentation_mode', { presentationMode: true, surfaces: [], summary: null });
    const masked = present('list_profiles', { activeProfiles: 1, profiles: [{ id: '62000001-0000-4000-8000-000000000000', label: 'owner@example.invalid' }] });
    expect(masked.profiles[0]!.label).toBe('Account 62000001');
    for (const name of inherited) {
      const reply = { count: 7 };
      let shown: unknown;
      try { shown = present(name, reply); } catch (error) { shown = error; }
      expect.soft(shown, name).toBe(reply);
    }
  });
});
