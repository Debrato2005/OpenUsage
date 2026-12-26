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
  /** Tokens of 30 days for each tool. A tool that is not named has no saved count. */
  tokens?: Record<string, string>;
  /** Commands that fail each time they run. */
  refuse?: string[];
  /** Saves of tray and widget choices that never answer. */
  holdSaves?: boolean;
  /** Both accounts have the same plan record state: a full record and one without a price. */
  plans?: boolean;
  /** What the low sample of the preview has left. The app sends 8. */
  sampleLeft?: number;
  /** Commands whose first reply waits until the test lets it go. */
  late?: string[];
  /** Leaving Rank starts and then fails on the service. */
  leaveFails?: boolean;
  /** The link of the website. By default it is linked and the person has made the choice. */
  website?: 'not_linked' | 'unreviewed' | 'reviewed';
  /** The names of the saved backup files, the newest first. */
  backups?: string[];
  /** The two alert levels that the app stores beside each other. Without this the app knows no such fields and refuses them. */
  levels?: { lowPercentLeft?: number; veryLowPercentLeft?: number };
};
export type SettingsWindow = MachineWindow & { settings: { download: NonNullable<SettingsScenario['download']>; finish: () => void; release: () => void; refuse: string[] } };

function settingsIpc({ scenario, ids, now }: { scenario: SettingsScenario; ids: readonly string[]; now: number }) {
  type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  const uuid = (n: number) => `62000000-0000-4000-8000-${String(n).padStart(12, '0')}`, iso = (t: number) => new Date(t).toISOString();
  const allowed: Record<string, boolean> = { claude: true, codex: true, gemini: false };
  const { tokens = { claude: '750', codex: '250' } } = scenario;
  const control = { download: scenario.download ?? 'ready', finish: () => {}, release: () => {}, refuse: [...scenario.refuse ?? []] };
  const released = new Promise<void>(resolve => { control.release = resolve; }), early = new Set(scenario.late);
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
      key: `sample/${state}/primary`, profileId: uuid(1), profileLabel: 'Sample account', provider: 'codex', limitName: read ? '5-hour' : null, durationMins: read ? 300 : null, remainingPercent: state === 'low' ? scenario.sampleLeft ?? 8 : read ? 45 : null,
      resetsAtUtc: read ? iso(now + 3_600_000) : null, observedAtUtc: read ? iso(now - (state === 'low' ? 60_000 : 10_800_000)) : null, mark: state === 'low' ? null : read ? 'stale' : 'not_available',
      connectionState: state === 'sign_in_needed' ? 'authentication_required' : 'connected',
      pace: state === 'low' ? { state: 'fast_burn', evenPaceBp: 5000, rateBpPerHour: 3000, projectedUsedBp: 12000 } : { state: 'not_available', evenPaceBp: null, rateBpPerHour: null, projectedUsedBp: null },
    }] };
  };

  const rule = { enabled: true, profileOverrides: [] };
  type Alerts = Record<'reset' | 'usage' | 'authentication' | 'collectionFailure', Record<string, unknown>>;
  let alerts: Alerts = { reset: { ...rule, timeZone: 'Asia/Kolkata', quietEnabled: true, quietStart: '22:00', quietEnd: '07:00' }, usage: { ...rule, ...scenario.levels }, authentication: rule, collectionFailure: rule };
  /** The same refusals as the app: no field that it does not know, no level outside its range, and no pair in the wrong order. */
  const checkAlerts = (next: Alerts) => {
    const only = (value: object, known: string[]) => Object.keys(value).every(name => known.includes(name)), plain = ['enabled', 'profileOverrides'];
    const { lowPercentLeft: low = 20, veryLowPercentLeft: veryLow = 10 } = next.usage as { lowPercentLeft?: unknown; veryLowPercentLeft?: unknown };
    const level = (value: unknown, from: number, to: number) => Number.isInteger(value) && Number(value) >= from && Number(value) <= to;
    if (!only(next, ['reset', 'usage', 'authentication', 'collectionFailure']) || !only(next.authentication, plain) || !only(next.collectionFailure, plain)
      || !only(next.reset, [...plain, 'timeZone', 'quietEnabled', 'quietStart', 'quietEnd']) || !only(next.usage, scenario.levels ? [...plain, 'lowPercentLeft', 'veryLowPercentLeft'] : plain)
      || !level(low, 11, 50) || !level(veryLow, 1, 24) || Number(veryLow) >= Number(low)
      || ![next.reset.quietStart, next.reset.quietEnd].every(time => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(time)))) throw 'invalid_arguments';
  };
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

  const checkpoint = (n: number) => `${String(n).padStart(8, '0')}-7777-4777-8777-777777777777`, people = (active: number, archived: string) => ({ activeProfiles: active, archivedProfiles: archived, accounts: '2' });
  const linkState = scenario.website ?? 'reviewed', account = ids[0]!;
  let hidden: { accounts: string[]; tools: string[]; leagues: boolean } = { accounts: [], tools: [], leagues: false }, reviewed = linkState === 'reviewed', linked = linkState !== 'not_linked';
  const website = () => ({ configured: true, authorizing: null, lastSyncAtMs: linked && reviewed ? now - 60_000 : null, pending: false, retryAtMs: null, browsers: linked ? [uuid(70)] : null, issue: null, lastRefresh: null, state: linked ? 'linked' : 'not_linked',
    sharing: linked ? { reviewed, leagues: !hidden.leagues, accounts: [{ id: account, label: 'Work', shared: !hidden.accounts.includes(account) }], tools: [{ id: 'codex', label: 'Codex', shared: !hidden.tools.includes('codex') }] } : null });
  const ended = new Set<string>();
  let leave: 'none' | 'sent' | 'done' | 'failed' = 'none';
  const rankView = () => ({ configured: true, enrollment: leave === 'done' ? 'not_joined' : 'joined', login: leave === 'done' ? null : 'synthetic-user', busy: leave === 'sent',
    operation: leave === 'none' ? null : { id: uuid(80), kind: 'leave', ...(leave === 'sent' ? { phase: 'dispatching' } : { phase: 'finished', outcome: leave === 'done' ? { state: 'left', login: 'synthetic-user', credentials: 'removed' } : { state: 'failed', issue: 'remote_unavailable', remoteEffect: 'none' } }) } });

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
    save_notification_preferences: args => { checkAlerts(args.preferences as Alerts); return alerts = args.preferences as Alerts; },
    save_local_log_consent: args => {
      for (const tool of Object.keys(allowed)) allowed[tool] = (args.tools as string[]).includes(tool);
      return (window as unknown as { __TAURI__: { core: { invoke: Invoke } } }).__TAURI__.core.invoke('load_local_logs');
    },
    load_notification_snooze: () => ({ snoozeUntilUtc: null }),
    load_alert_history: () => ({ events, truncated: scenario.cut === true }),
    load_project_switches: () => [{ tool: 'claude', available: true, on: false, saved: false }],
    load_capabilities: () => ({ enabled: {}, record: { schemaVersion: 1, providers: [{ id: 'codex', name: 'Codex', quotaRoute: 'synthetic', logSources: [], adapters: [], capabilities: { quota: missing, balance: missing, activity: missing, cost: missing, history: missing, signIn: missing } }] } }),
    list_subscriptions: args => ({ profileId: args.profileId, records: plans.filter(p => p.profileId === args.profileId), nextCursor: null, currencies: [{ code: 'USD', scale: 2 }] }),
    load_private_sync: website,
    load_private_sync_browsers: website,
    set_private_sync_sharing: args => { hidden = { accounts: args.hiddenAccounts as string[], tools: args.hiddenTools as string[], leagues: args.hideLeagues === true }; reviewed = true; return website(); },
    unlink_private_sync: args => { if (args.confirmed !== true) throw 'invalid_arguments'; linked = false; ended.add('private_sync'); return website(); },
    ...(scenario.backups && { list_backups: () => ({ backups: scenario.backups!.map(fileName => ({ fileName, fileBytes: '4096' })), truncated: false }) }),
    // An older copy than the one that the restore made is the first in the list.
    list_restore_checkpoints: () => ({ checkpoints: [{ id: checkpoint(91), fileBytes: '4096', modifiedAt: iso(now) }, { id: checkpoint(90), fileBytes: '4096', modifiedAt: iso(now - 60_000) }], truncated: false }),
    prepare_checkpoint_restore_preview: args => ({ previewId: checkpoint(95), checkpointId: args.checkpointId, current: people(3, '1'), incoming: people(2, '0'), checkpoint: { id: checkpoint(96), fileBytes: '4096' }, restoreAvailable: true }),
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
      if (early.delete(command)) await released;
      if (scenario.hold?.includes(command)) return inner(command, args);
      if (control.refuse.includes(command)) { calls.push({ command, args: structuredClone(args) }); throw 'storage_unavailable'; }
      if (handled[command]) { calls.push({ command, args: structuredClone(args) }); return structuredClone(await handled[command](args)); }
      if (command === 'begin_leaderboard' && args.kind === 'leave') { calls.push({ command, args: structuredClone(args) }); if (args.confirmed !== true) throw 'invalid_arguments'; leave = 'sent'; return rankView(); }
      const value = await inner(command, args);
      if (command === 'load_leaderboard' && leave !== 'none') {
        const view = rankView();
        // The service answers after one more look. Leaving Rank ends everything that needs it.
        if (leave === 'sent') { leave = scenario.leaveFails ? 'failed' : 'done'; if (leave === 'done') for (const id of ['rank', 'public_profile', 'leagues', 'weather']) ended.add(id); }
        return view;
      }
      if (command === 'load_sharing_overview') {
        const view = value as { services: { id: string }[] };
        return { ...view, services: view.services.map(service => ended.has(service.id) ? { ...service, enabled: false, lastSentAtMs: null } : service) };
      }
      if (command === 'load_local_logs' || command === 'scan_local_logs') {
        const view = value as { tools: { tool: string }[] };
        return { ...view, tools: [...view.tools.map(t => ({ ...t, granted: allowed[t.tool] })), { tool: 'gemini', detected: false, granted: allowed.gemini }] };
      }
      if (command === 'load_local_usage' && args.days === 30 && scenario.logs !== 'none') {
        const view = value as Record<'tools' | 'models' | 'buckets', { tool: string }[]>, counted = (part: { tool: string }) => tokens[part.tool] !== undefined;
        return { ...view, models: view.models.filter(counted), buckets: view.buckets.filter(counted), tools: view.tools.filter(counted).map(t => ({ ...t, inputTokens: null, outputTokens: null, cacheWriteTokens: null, cacheReadTokens: null, reasoningTokens: null, totalTokens: tokens[t.tool] })) };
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
  ['data', 'Backups and exports'], ['connection', 'Connection'], ['sharing', 'Sharing'], ['privacy', 'Privacy and data'],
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
export const release = (page: Page) => page.evaluate(() => (window as unknown as SettingsWindow).settings.release());
/** The commands that change or send something, with their arguments. Reading is no such command. */
export const sends = (page: Page) => page.evaluate(() => (window as unknown as MachineWindow).machine.calls.filter(({ command, args }) => !/^(load|list|get|discover)_|^(bootstrap|refresh_leaderboard|scan_local_logs)$/.test(command)
  && !(command === 'league_request' && ['list', 'listing', 'standings'].includes(String((args as { action?: string }).action)))).map(({ command, args }) => [command, args] as const));
