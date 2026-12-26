import { expect, type Page } from '@playwright/test';
import { FIXED_NOW } from './fixed-inputs';
import { accountIds, openMachine, type MachineWindow, type Scenario } from './machine-fixture';

// Synthetic replies for the parts of Settings that the machine fixture does not answer: tray, widgets, alerts, plans, tools and the Codex download.
export type SettingsScenario = Scenario & {
  alerts?: { id: string; label: string; kind: 'quota_reset' | 'quota_threshold' | 'authentication_required' | 'collection_failure'; at: string; percent?: 80 | 90 | 100 }[];
  /** One hundred saved alerts, with older ones cut off. */
  cut?: boolean;
  /** The Codex download. It waits until the test ends it. */
  download?: 'waits' | 'ready' | 'unavailable' | 'unverified';
  tokens?: Record<string, string>;
  /** Commands that fail each time they run. */
  refuse?: string[];
  /** Saves of tray and widget choices that never answer. */
  holdSaves?: boolean;
  /** Both accounts have the same plan record state: a full record and one without a price. */
  plans?: boolean;
};
export type SettingsWindow = MachineWindow & { settings: { download: NonNullable<SettingsScenario['download']>; finish: () => void } };

function settingsIpc({ scenario, ids, now }: { scenario: SettingsScenario; ids: readonly string[]; now: number }) {
  type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  const uuid = (n: number) => `62000000-0000-4000-8000-${String(n).padStart(12, '0')}`, iso = (t: number) => new Date(t).toISOString();
  const allowed: Record<string, boolean> = { claude: true, codex: true, gemini: false };
  const { tokens = { claude: '750', codex: '250' } } = scenario;
  const control = { download: scenario.download ?? 'ready', finish: () => {} };
  Object.assign(window, { settings: control });

  let tray = { enabled: true, order: [] as string[], hidden: [] as string[], icon: 'tightest', label: true, tools: true, refreshSeconds: 60 }, login = false, presentation = false;
  const surface = (id: string, kind: string, name: string) => ({
    id, kind, name, enabled: true, scope: { profiles: [], providers: [], limits: [] }, metrics: { showPercent: true, showReset: true, showTools: true, showAge: true }, order: [], hidden: [],
    direction: 'remaining', density: 'compact', view: 'compact', columns: 1, pageSize: 4, cycleEnabled: false, cycleSeconds: 10, paceState: true, paceMark: true, paceProjection: true, accent: 'neutral',
    monitor: null, bounds: kind === 'widget' ? { x: 80, y: 80, width: 420, height: 520 } : null,
  });
  let surfaces = [surface('panel', 'panel', 'Tray panel'), surface('desk', 'widget', 'Desk widget')];
  const limits = ids.map((profileId, i) => ({
    key: `${profileId}/codex/primary`, profileId, profileLabel: ['Work', 'Personal'][i]!, limitName: null, durationMins: 300, remainingPercent: [62, 41][i]!, resetsAtUtc: iso(now + 7_200_000), observedAtUtc: iso(now - 60_000), mark: null,
    pace: { state: 'on_pace', evenPaceBp: 5000, rateBpPerHour: 1200, projectedUsedBp: 8500 },
  }));
  const trayState = () => ({ available: true, preferences: tray, startAtLogin: login, summary: { monitoring: 'running', limits, tools: [] } });
  const surfacesState = () => ({ presentationMode: presentation, surfaces, summary: { monitoring: 'running', signInActive: false, tools: [], limits: limits.map(limit => ({ ...limit, provider: 'codex', connectionState: 'connected' })) } });
  const sample = (state: string) => {
    const read = state === 'low' || state === 'stale';
    return { sample: true, monitoring: 'running', signInActive: false, tools: [], limits: [{
      key: `sample/${state}/primary`, profileId: uuid(1), profileLabel: 'Sample account', provider: 'codex', limitName: read ? '5-hour' : null, durationMins: read ? 300 : null, remainingPercent: state === 'low' ? 8 : read ? 45 : null,
      resetsAtUtc: read ? iso(now + 3_600_000) : null, observedAtUtc: read ? iso(now - (state === 'low' ? 60_000 : 10_800_000)) : null, mark: state === 'low' ? null : read ? 'stale' : 'not_available',
      connectionState: state === 'sign_in_needed' ? 'authentication_required' : 'connected',
      pace: state === 'low' ? { state: 'fast_burn', evenPaceBp: 5000, rateBpPerHour: 3000, projectedUsedBp: 12000 } : { state: 'not_available', evenPaceBp: null, rateBpPerHour: null, projectedUsedBp: null },
    }] };
  };

  const rule = { enabled: true, profileOverrides: [] };
  let alerts: unknown = { reset: { ...rule, timeZone: 'Asia/Kolkata', quietEnabled: true, quietStart: '22:00', quietEnd: '07:00' }, usage: rule, authentication: rule, collectionFailure: rule };
  const event = (id: string, profileLabel: string, kind: string, evidenceAtUtc: string, percent: number | null) => ({
    id, profileId: ids[0], profileLabel, kind, evidenceAtUtc, sourceKind: 'test_fixture', deliveryState: 'recorded',
    ...(kind.startsWith('quota') && { thresholdPercent: percent, evidenceRunId: uuid(3), limitId: 'codex', windowRole: 'primary', windowDurationMins: 300 }),
  });
  const events = scenario.cut
    ? Array.from({ length: 100 }, (_, i) => event(uuid(100 + i), `Cut ${i}`, 'collection_failure', iso(now - i * 3_600_000), null))
    : (scenario.alerts ?? []).map(a => event(a.id, a.label, a.kind, a.at, a.percent ?? null));

  const record = (n: number, profileId: string, fields: object) => ({
    id: uuid(n), profileId, provider: 'openai', plan: 'Synthetic Pro', tier: null, currency: 'USD', price: '200.00', amountMinor: '20000', currencyScale: 2, intervalUnit: 'month', intervalCount: 1, startDate: null, renewalDate: '2026-12-28',
    endDate: null, cancellationDate: null, autoRenew: true, archived: false, revision: uuid(n + 1), source: 'user_confirmed', createdAtUtc: '2026-10-22T00:00:00.000Z', confirmedAtUtc: '2026-10-22T00:00:00.000Z', updatedAtUtc: '2026-10-22T00:00:00.000Z', ...fields,
  });
  const plans = scenario.plans ? [record(20, ids[0]!, {}), record(30, ids[1]!, { plan: 'Synthetic Plus', price: null, amountMinor: null, intervalUnit: null, intervalCount: null, renewalDate: null, autoRenew: null })] : [];

  const metadata = { path: '/synthetic/codex', fileBytes: '1', sha256: 'a'.repeat(64), testedVersion: '0.163.0', versionChecked: false, sourceVerified: true, sourceKind: 'official_artifact', sourceUrl: 'https://github.com/openai/codex/releases/tag/rust-v0.163.0' };
  const missing = { state: 'not_available', reason: 'synthetic', detail: 'Synthetic reason', evidence: 'synthetic' };
  const saved = <T,>(value: T) => scenario.holdSaves ? new Promise<T>(() => {}) : value;
  const handled: Record<string, (args: Record<string, unknown>) => unknown> = {
    load_tray: trayState,
    save_tray_preferences: args => { tray = args.preferences as typeof tray; return saved(trayState()); },
    set_start_at_login: args => { login = args.enabled === true; return trayState(); },
    load_surfaces: surfacesState,
    save_surface_preferences: args => { const next = args.surface as typeof surfaces[number]; surfaces = surfaces.map(s => s.id === next.id ? next : s); return saved(surfacesState()); },
    load_surface_preview: args => sample(String(args.state)),
    set_presentation_mode: args => { presentation = args.enabled === true; return surfacesState(); },
    load_notification_preferences: () => alerts,
    save_notification_preferences: args => alerts = args.preferences,
    save_local_log_consent: args => {
      for (const tool of Object.keys(allowed)) allowed[tool] = (args.tools as string[]).includes(tool);
      return (window as unknown as { __TAURI__: { core: { invoke: Invoke } } }).__TAURI__.core.invoke('load_local_logs');
    },
    load_notification_snooze: () => ({ snoozeUntilUtc: null }),
    load_alert_history: () => ({ events, truncated: scenario.cut === true }),
    load_project_switches: () => [{ tool: 'claude', available: true, on: false, saved: false }],
    load_capabilities: () => ({ enabled: {}, record: { schemaVersion: 1, providers: [{ id: 'codex', name: 'Codex', quotaRoute: 'synthetic', logSources: [], adapters: [], capabilities: { quota: missing, balance: missing, activity: missing, cost: missing, history: missing, signIn: missing } }] } }),
    list_subscriptions: args => ({ profileId: args.profileId, records: plans.filter(p => p.profileId === args.profileId), nextCursor: null, currencies: [{ code: 'USD', scale: 2 }] }),
    discover_provider_executables: () => ({ candidates: [], truncated: false }),
    prepare_provider_connection: () => {
      const end = () => { if (control.download === 'unavailable') throw 'provider_setup_unavailable'; if (control.download === 'unverified') throw 'provider_source_unverified'; return { ...metadata, approvalId: uuid(9) }; };
      return control.download === 'waits' ? new Promise((resolve, reject) => { control.finish = () => { try { resolve(end()); } catch (cause) { reject(cause); } }; }) : end();
    },
  };

  const layer = () => {
    const core = (window as unknown as { __TAURI__: { core: { invoke: Invoke } } }).__TAURI__.core, inner = core.invoke;
    const { calls } = (window as unknown as MachineWindow).machine;
    core.invoke = async (command, args = {}) => {
      if (scenario.hold?.includes(command)) return inner(command, args);
      if (scenario.refuse?.includes(command)) { calls.push({ command, args: structuredClone(args) }); throw 'storage_unavailable'; }
      if (handled[command]) { calls.push({ command, args: structuredClone(args) }); return structuredClone(await handled[command](args)); }
      const value = await inner(command, args);
      if (command === 'load_local_logs' || command === 'scan_local_logs') {
        const view = value as { tools: { tool: string }[] };
        return { ...view, tools: [...view.tools.map(t => ({ ...t, granted: allowed[t.tool] })), { tool: 'gemini', detected: false, granted: allowed.gemini }] };
      }
      if (command === 'load_local_usage' && args.days === 30 && scenario.logs !== 'none') {
        const view = value as { tools: { tool: string }[] };
        return { ...view, tools: view.tools.map(t => ({ ...t, inputTokens: null, outputTokens: null, cacheWriteTokens: null, cacheReadTokens: null, reasoningTokens: null, totalTokens: tokens[t.tool] })) };
      }
      return value;
    };
  };
  // openMachine adds its layers and loads the page in one call. This event comes after those layers and before the app's module.
  document.addEventListener('readystatechange', layer, { once: true });
}

export const sizes = { desktop: { width: 1360, height: 850 }, tablet: { width: 768, height: 1024 }, phone: { width: 390, height: 844 } } as const;
export const sections = [
  ['general', 'General'], ['tray', 'Widgets and tray'], ['time', 'Date and time'], ['accounts', 'Accounts and plans'], ['tools', 'Tools'], ['notifications', 'Alerts'],
  ['data', 'Backups and exports'], ['connection', 'Connection'], ['website', 'Website'], ['sharing', 'Sharing'], ['privacy', 'Privacy and data'],
] as const;
export type Section = typeof sections[number][0];

export async function openApp(page: Page, scenario: SettingsScenario = {}) {
  await page.addInitScript(settingsIpc, { scenario, ids: accountIds, now: FIXED_NOW });
  await openMachine(page, { ...sizes.desktop, pages: {}, ...scenario });
}
export const settingsLink = (page: Page) => page.getByRole('navigation', { name: 'Main', exact: true }).locator('[data-workspace-nav="settings"]');
/** Presses Settings in the main navigation, and nothing else. */
export async function openSettings(page: Page, scenario: SettingsScenario = {}) {
  await openApp(page, scenario);
  await settingsLink(page).click();
  await expect(page.locator('[data-workspace-view="settings"]')).toBeVisible();
}
export const keys = (page: Page) => page.getByRole('navigation', { name: 'Settings sections', exact: true });
export const key = (page: Page, id: Section) => keys(page).locator(`[data-settings-tile="${id}"]`);
export const pane = (page: Page, id: Section) => page.locator(`[data-settings-pane="${id}"]`);
export const shownPanes = (page: Page) => page.locator('[data-settings-pane]').filter({ visible: true }).evaluateAll(nodes => nodes.map(node => (node as HTMLElement).dataset.settingsPane));
export const sent = (page: Page, command: string) => page.evaluate(name => (window as unknown as MachineWindow).machine.calls.filter(call => call.command === name).map(call => call.args), command);
