import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Bootstrap, LocalLogsView } from '../../desktop/src/contracts';
import { mockIpc } from './explore-fixture';
import { navigate, openPane } from './navigation';
import { fixClock } from './fixed-inputs';

// Synthetic renderer IPC only. Native tests must establish detection, consent storage and scans.
const ready: Bootstrap = { storage: 'ready', theme: 'light', schemaVersion: 10, activeProfiles: 0, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'os_store', storageIssue: null };
const fresh: Bootstrap = { ...ready, storage: 'setup_required', schemaVersion: null, activeProfiles: null };
const idle: LocalLogsView['scan'] = { state: 'idle', lastScanAtUtc: null };
const detected = (granted: Partial<Record<'claude' | 'codex', boolean>> = {}): LocalLogsView['tools'] =>
  (['claude', 'codex'] as const).map(tool => ({ tool, detected: true, granted: granted[tool] ?? false }));
type Fixture = { calls: { command: string; args: Record<string, unknown> }[]; boot: Bootstrap; logs: LocalLogsView | null; consentFailures: number };
type FixtureWindow = Window & { logFixture: Fixture };

async function open(page: Page, boot: Bootstrap, logs: LocalLogsView | null, consentFailures = 0) {
  await page.addInitScript(({ boot, logs, ready, consentFailures }) => {
    const state: Fixture = { calls: [], boot, logs, consentFailures }; Object.assign(window, { logFixture: state });
    window.__TAURI__ = { core: { invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
      if (command === 'load_time_zone') return { timeZone: 'UTC' } as T;
      state.calls.push({ command, args });
      if (command === 'bootstrap') return state.boot as T;
      if (command === 'setup_workspace') { state.boot = ready; return state.boot as T; }
      if (command === 'get_display_scale') return { percent: 100 } as T;
      if (command === 'list_profiles') return { activeProfiles: 0, profiles: [] } as T;
      if (command === 'load_monitoring') return { state: 'stopped', readingRevision: '11111111-1111-4111-8111-111111111111', profiles: [] } as T;
      if (command === 'load_local_logs') { if (!state.logs) throw 'storage_unavailable'; return state.logs as T; }
      if (command === 'save_local_log_consent') {
        if (state.consentFailures > 0) { state.consentFailures -= 1; throw 'storage_unavailable'; }
        const tools = args.tools as string[];
        const withdrawn = Array.isArray(args.withdrawn) ? args.withdrawn as string[] : [];
        const nextTools = (state.logs?.tools ?? []).map(t => ({ ...t, granted: tools.includes(t.tool) ? true : withdrawn.includes(t.tool) ? false : t.granted }));
        const connections = state.logs?.connections === undefined ? {} : { connections: nextTools.some(t => t.tool === 'codex' && t.detected && t.granted) ? [{ tool: 'codex' as const, connection: 'codex' as const }] : [] };
        state.logs = { consentRequired: false, tools: nextTools, scan: state.logs?.scan ?? { state: 'idle', lastScanAtUtc: null }, ...connections };
        return state.logs as T;
      }
      throw new Error(`Unexpected synthetic command ${command}`);
    } } };
  }, { boot, logs, ready, consentFailures });
  await page.goto('/');
}
const calls = async (page: Page, command: string) =>
  (await page.evaluate(() => (window as unknown as FixtureWindow).logFixture.calls)).filter(call => call.command === command);
const choice = (page: Page) => page.getByRole('group', { name: 'Read token counts from local logs', exact: true });

test('a consented connection suggestion reuses account controls without creating a profile', async ({ page }) => {
  await open(page, ready, { consentRequired: false, tools: detected({ codex: true }), scan: idle, connections: [{ tool: 'codex', connection: 'codex' }] });
  const connect = page.getByRole('button', { name: 'Connect OpenAI', exact: true });
  await expect(connect).toBeVisible({ timeout: 3000 });
  await expect(page.locator('[data-overview-add-account]')).toHaveCount(1);
  const forbidden = /create_profile|provider_connection|login|attach_profile_home|association/;
  expect((await page.evaluate(() => (window as unknown as FixtureWindow).logFixture.calls)).filter(call => forbidden.test(call.command))).toEqual([]);
  await connect.click();
  await expect(page.locator('[data-workspace-view="accounts"]')).toBeVisible();
  expect((await page.evaluate(() => (window as unknown as FixtureWindow).logFixture.calls)).filter(call => forbidden.test(call.command))).toEqual([]);
});

for (const [name, tools] of [
  ['declined consent', [{ tool: 'codex', detected: true, granted: false }]],
  ['absent tool', [{ tool: 'codex', detected: false, granted: true }]],
  ['unsupported tool', [{ tool: 'claude', detected: true, granted: true }]],
] as const) test(`connection suggestions stay absent for ${name}`, async ({ page }) => {
  await open(page, ready, { consentRequired: false, tools: [...tools], scan: idle, connections: [] });
  await expect(page.locator('[data-overview-add-account]')).toBeVisible();
  await expect(page.locator('[data-connection-suggestion]')).toHaveCount(0);
});

test('saved consent and withdrawal update the existing account control', async ({ page }) => {
  await open(page, ready, { consentRequired: false, tools: detected(), scan: idle, connections: [] });
  await expect(page.locator('[data-connection-suggestion]')).toHaveCount(0);
  await navigate(page, 'settings', 'tools');
  const logs = page.locator('.local-log-settings');
  await logs.getByRole('checkbox', { name: 'Codex', exact: true }).check();
  await expect.poll(async () => (await calls(page, 'save_local_log_consent')).length).toBe(1);
  await navigate(page, 'overview');
  await expect(page.getByRole('button', { name: 'Connect OpenAI', exact: true })).toBeVisible();
  await expect(page.locator('[data-overview-add-account]')).toHaveCount(1);
  await navigate(page, 'settings', 'tools');
  await logs.getByRole('checkbox', { name: 'Codex', exact: true }).uncheck();
  await expect.poll(async () => (await calls(page, 'save_local_log_consent')).length).toBe(2);
  await navigate(page, 'overview');
  await expect(page.locator('[data-connection-suggestion]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add account', exact: true })).toBeVisible();
});

test('first launch creates the workspace and reads every detected tool with no screen', async ({ page }) => {
  await open(page, fresh, { consentRequired: true, tools: detected(), scan: idle });
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect.poll(() => calls(page, 'save_local_log_consent')).toEqual([{ command: 'save_local_log_consent', args: { tools: ['claude', 'codex'] } }]);
  expect(await calls(page, 'setup_workspace')).toEqual([{ command: 'setup_workspace', args: {} }]);
  await expect(choice(page)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('first launch and Settings keep the Pi consent choice returned by Rust', async ({ page }) => {
  await open(page, fresh, { consentRequired: true, tools: [{ tool: 'pi', detected: true, granted: false }], scan: idle });
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect.poll(() => calls(page, 'save_local_log_consent')).toEqual([{ command: 'save_local_log_consent', args: { tools: ['pi'] } }]);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await navigate(page, 'settings', 'tools');
  const settings = page.getByRole('region', { name: 'Local logs', exact: true });
  const selectedPi = settings.getByRole('checkbox', { name: 'Pi', exact: true });
  const saves = async () => (await calls(page, 'save_local_log_consent')).length;
  await expect(selectedPi).toBeChecked();
  await expect(settings.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await selectedPi.click();
  await expect.poll(saves).toBe(2);
  await expect(selectedPi).not.toBeChecked();
  await selectedPi.click();
  await expect.poll(saves).toBe(3);
  await expect(selectedPi).toBeChecked();
  expect(await calls(page, 'save_local_log_consent')).toEqual([
    { command: 'save_local_log_consent', args: { tools: ['pi'] } },
    { command: 'save_local_log_consent', args: { tools: [], withdrawn: ['pi'] } },
    { command: 'save_local_log_consent', args: { tools: ['pi'] } },
  ]);
});

test('first launch with no detected tool, or a failed check, saves no choice', async ({ page }) => {
  for (const logs of [{ consentRequired: false, tools: [], scan: idle }, null]) {
    await open(page, fresh, logs);
    await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
    await expect(choice(page)).toHaveCount(0);
    expect(await calls(page, 'save_local_log_consent')).toEqual([]);
  }
});

test('an existing workspace with no saved choice reads every detected tool without a dialog', async ({ page }) => {
  await open(page, ready, { consentRequired: true, tools: detected(), scan: idle });
  await expect.poll(() => calls(page, 'save_local_log_consent')).toEqual([{ command: 'save_local_log_consent', args: { tools: ['claude', 'codex'] } }]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a failed automatic save shows the Local logs dialog, and Escape does not skip it', async ({ page }) => {
  await open(page, ready, { consentRequired: true, tools: detected(), scan: idle }, 1);
  const dialog = page.getByRole('dialog', { name: 'Local logs', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Claude Code', exact: true })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Codex', exact: true })).toBeChecked();
  expect((await new AxeBuilder({ page }).include('dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await calls(page, 'save_local_log_consent')).toEqual([
    { command: 'save_local_log_consent', args: { tools: ['claude', 'codex'] } },
    { command: 'save_local_log_consent', args: { tools: ['claude', 'codex'] } },
  ]);
});

test('Tools shows each tool in the same order as its tokens and keeps its row while its switch changes', async ({ page }) => {
  await fixClock(page);
  await page.addInitScript(mockIpc, { theme: 'dark' });
  // The shared fixture saves no consent. This one keeps it, as Rust does, and holds the reply until the test ends it.
  await page.addInitScript(() => {
    const core = window.__TAURI__!.core, inner = core.invoke, saves: Record<string, unknown>[] = [];
    let logs: LocalLogsView | undefined;
    Object.assign(window, { consentSaves: saves });
    core.invoke = async <T,>(command: string, args: Record<string, unknown> = {}) => {
      if (command !== 'load_local_logs' && command !== 'save_local_log_consent') return inner<T>(command, args);
      logs ??= await inner<LocalLogsView>('load_local_logs');
      if (command === 'save_local_log_consent') {
        saves.push(structuredClone(args));
        await new Promise<void>(resolve => window.addEventListener('fixture-save', () => resolve(), { once: true }));
        logs = { ...logs, tools: logs.tools.map(tool => ({ ...tool, granted: (args.tools as string[]).includes(tool.tool) || tool.granted && !(args.withdrawn as string[] | undefined)?.includes(tool.tool) })) };
      }
      return structuredClone(logs) as T;
    };
  });
  await page.goto('/');
  await navigate(page, 'settings');
  const tile = page.locator('[data-settings-tile="tools"]');
  await expect(tile.locator('b')).toHaveText('Tools');
  await expect(tile).toHaveAccessibleDescription('Used in 30 days: Claude Code, Codex');
  await tile.press('Enter');
  const tools = page.locator('#settings-tools');
  await expect(tools).toBeVisible();
  const rows = tools.locator('[data-tool-row]').filter({ has: page.locator('.leds') });
  const shares = () => rows.evaluateAll(nodes => nodes.map(node => Number(getComputedStyle(node.querySelector('.leds')!).getPropertyValue('--w'))));
  const names = async () => (await rows.allInnerTexts()).map(text => text.match(/Claude Code|Codex/)?.[0]);
  await expect(rows).toHaveCount(2);
  expect(await names()).toEqual(['Claude Code', 'Codex']);
  const before = await shares();
  expect(before[0]! + before[1]!).toBeCloseTo(1, 2);
  expect(before[0]!, 'the tool with more tokens has the larger share').toBeGreaterThan(before[1]!);
  const codex = tools.getByRole('checkbox', { name: 'Codex', exact: true });
  await codex.focus();
  await codex.press('Space');
  const saves = () => page.evaluate(() => (window as unknown as { consentSaves: unknown[] }).consentSaves);
  await expect.poll(saves).toEqual([{ tools: ['claude'], withdrawn: ['codex'] }]);
  const kept = async (when: string) => {
    await expect(codex, when).not.toBeChecked();
    expect(await names(), `${when}: saved tokens stay when a tool is turned off`).toEqual(['Claude Code', 'Codex']);
    expect(await shares(), when).toEqual(before);
  };
  await kept('while the save runs');
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-save')));
  // Scan is free again only when the save has ended.
  await expect(tools.getByRole('button', { name: /^Scan (local )?logs$/ })).toBeEnabled();
  await kept('after the save');
  await expect(tools.getByRole('alert')).toHaveCount(0);
  await openPane(page, 'general');
  await openPane(page, 'tools');
  await kept('on a return to the section');
  expect(await saves()).toHaveLength(1);
});

test('Settings changes the choice and shows a failed scan', async ({ page }) => {
  await open(page, ready, { consentRequired: false, tools: detected({ claude: true }), scan: { state: 'failed', lastScanAtUtc: null } });
  await navigate(page, 'settings', 'tools');
  const settings = page.getByRole('region', { name: 'Local logs', exact: true });
  await expect(settings.getByRole('checkbox', { name: 'Claude Code', exact: true })).toBeChecked();
  await expect(settings.getByRole('checkbox', { name: 'Codex', exact: true })).not.toBeChecked();
  await expect(page.locator('[data-settings-tile="tools"]')).toHaveAccessibleName('Tools');
  await expect(settings.getByRole('alert')).toHaveText('Some local logs could not be read. Previously saved totals are still available.');
  expect(await calls(page, 'save_local_log_consent')).toEqual([]);
  await settings.getByRole('checkbox', { name: 'Codex', exact: true }).press('Space');
  await expect.poll(() => calls(page, 'save_local_log_consent')).toEqual([{ command: 'save_local_log_consent', args: { tools: ['claude', 'codex'] } }]);
  await expect(settings.getByRole('checkbox', { name: 'Codex', exact: true })).toBeChecked();
  await expect(settings.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await expect(settings).not.toContainText('Unsaved changes');
  await expect(settings.getByRole('button', { name: /^Scan (local )?logs$/ })).toBeEnabled();
});

test('a tool switch follows the scan that it queues and refreshes the totals', async ({ page }) => {
  await open(page, ready, { consentRequired: false, tools: detected({ claude: true }), scan: idle });
  await navigate(page, 'settings', 'tools');
  // Rust queues a scan on each save and reports it as running. The next load reports it done.
  await page.evaluate(() => {
    const core = window.__TAURI__!.core as { invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T> };
    const original = core.invoke;
    const state = (window as unknown as FixtureWindow).logFixture;
    let queued = false;
    Object.assign(window, { scannedEvents: 0 });
    window.addEventListener('openusage:scanned', () => { (window as unknown as { scannedEvents: number }).scannedEvents += 1; });
    core.invoke = async <T,>(command: string, args: Record<string, unknown> = {}) => {
      if (command === 'save_local_log_consent') {
        const saved = await original<LocalLogsView>(command, args);
        queued = true;
        state.logs = { ...saved, scan: { state: 'running', lastScanAtUtc: null } };
        return state.logs as T;
      }
      if (command === 'load_local_logs' && queued) {
        queued = false;
        const view = await original<LocalLogsView>(command, args);
        state.logs = { ...view, scan: { state: 'idle', lastScanAtUtc: '2026-12-19T01:00:00.000Z' } };
        return state.logs as T;
      }
      return original<T>(command, args);
    };
  });
  const settings = page.getByRole('region', { name: 'Local logs', exact: true });
  const loadsBeforeSave = (await calls(page, 'load_local_logs')).length;
  await settings.getByRole('checkbox', { name: 'Codex', exact: true }).press('Space');
  await expect(settings.getByText('Scanned', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { scannedEvents: number }).scannedEvents)).toBeGreaterThanOrEqual(1);
  expect((await calls(page, 'load_local_logs')).length).toBeGreaterThan(loadsBeforeSave);
  expect(await calls(page, 'scan_local_logs')).toEqual([]);
});

for (const settlement of ['success', 'failure'] as const) for (const granted of [false, true])
test(`an older load ${settlement} cannot undo ${granted ? 'withdrawn' : 'granted'} consent`, async ({ page }) => {
  await open(page, ready, {
    consentRequired: false, tools: detected({ codex: granted }), scan: idle,
    connections: granted ? [{ tool: 'codex', connection: 'codex' }] : [],
  });
  const account = page.locator('[data-overview-add-account]');
  await expect(account).toHaveText(granted ? 'Connect OpenAI' : 'Add account');
  await page.evaluate(() => {
    const fixture = window as unknown as FixtureWindow & { settleOldLoad: (settlement: 'success' | 'failure') => void; holdLoads: boolean };
    const original = window.__TAURI__!.core.invoke;
    let loads = 0;
    window.__TAURI__!.core.invoke = async <T>(command: string, args?: Record<string, unknown>) => {
      if (command !== 'load_local_logs') return original<T>(command, args);
      if (fixture.holdLoads) return new Promise<T>(() => {});
      const result = original<T>(command, args);
      // Settings shares the main view's single local-log load.
      if (++loads !== 1) return result;
      const snapshot = await result;
      return new Promise<T>((resolve, reject) => {
        fixture.settleOldLoad = settlement => settlement === 'failure' ? reject('storage_unavailable') : resolve(snapshot);
      });
    };
  });
  await navigate(page, 'settings', 'tools');
  const logs = page.locator('.local-log-settings');
  const codex = logs.getByRole('checkbox', { name: 'Codex', exact: true });
  await expect(codex).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { settleOldLoad?: (settlement: 'success' | 'failure') => void }).settleOldLoad)).toBe('function');
  await codex.setChecked(!granted);
  await expect.poll(async () => (await calls(page, 'save_local_log_consent')).length).toBe(1);
  await expect(account).toHaveText(granted ? 'Add account' : 'Connect OpenAI');
  await page.evaluate(async settlement => {
    const fixture = window as unknown as { settleOldLoad: (settlement: 'success' | 'failure') => void; holdLoads: boolean };
    fixture.holdLoads = true;
    fixture.settleOldLoad(settlement);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, settlement);
  await navigate(page, 'overview');
  await expect(account).toHaveText(granted ? 'Add account' : 'Connect OpenAI');
  const forbidden = /create_profile|provider_connection|login|attach_profile_home|association/;
  expect((await page.evaluate(() => (window as unknown as FixtureWindow).logFixture.calls)).filter(call => forbidden.test(call.command))).toEqual([]);
});
