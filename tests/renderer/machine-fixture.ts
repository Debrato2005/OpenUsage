import type { Page } from '@playwright/test';
import { mockIpc } from './explore-fixture';
import { fixClock } from './fixed-inputs';

// Synthetic IPC for the shared parts of the new design (SC-061). It answers on top of the Explore fixture.
export const accountIds = ['22222222-2222-4222-8222-222222222222', '66666666-6666-4666-8666-666666666666'] as const;
type Issue = 'sign_in_required' | 'provider_error' | null;
export type Scenario = {
  /** The saved theme value. */
  theme?: 'system' | 'light' | 'dark';
  accounts?: 'two' | 'none';
  logs?: 'year' | 'none';
  /** One monitoring issue for each account, in order. */
  issues?: Issue[];
  scanFailed?: boolean;
  stale?: boolean;
  /** Commands that never answer. */
  hold?: string[];
  /** Replaces the bootstrap reply. */
  startup?: 'unreadable' | 'locked' | 'recovery_required';
  width?: number;
  height?: number;
  motion?: 'reduce' | 'no-preference';
};
export type MachineWindow = Window & { machine: { calls: { command: string; args: Record<string, unknown> }[]; issues: Issue[]; scanFailed: boolean } };

function machineIpc({ ids, scenario }: { ids: readonly string[]; scenario: Scenario }) {
  const { theme = 'dark', accounts = 'two', logs = 'year', issues = [], scanFailed = false, stale = false, hold = [], startup } = scenario;
  const state = { calls: [] as { command: string; args: Record<string, unknown> }[], issues, scanFailed };
  Object.assign(window, { machine: state });
  type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  const original = (window as unknown as { __TAURI__: { core: { invoke: Invoke } } }).__TAURI__.core.invoke;
  const metadata = { path: '/synthetic/reviewed-codex', fileBytes: '100', sha256: 'a'.repeat(64), testedVersion: '0.163.0', versionChecked: false, sourceVerified: true, sourceKind: 'test_fixture', sourceUrl: null };
  const approvalId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const website = { configured: true, authorizing: null, lastSyncAtMs: Date.UTC(2026, 11, 20, 6), pending: false, retryAtMs: null, browsers: ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'], issue: null, lastRefresh: null, sharing: { reviewed: true, leagues: true, accounts: [], tools: [] }, state: 'linked' };
  const invoke: Invoke = async (command, args = {}) => {
    state.calls.push({ command, args });
    if (hold.includes(command)) return new Promise(() => {});
    switch (command) {
      case 'bootstrap': {
        const ready = { ...(await original(command, args)) as Record<string, unknown>, theme, activeProfiles: accounts === 'none' ? 0 : ids.length };
        if (startup === 'unreadable') return { ...ready, storage: ['ready'] };
        return startup ? { ...ready, storage: startup, schemaVersion: null, activeProfiles: null } : ready;
      }
      case 'list_profiles': return accounts === 'none' ? { activeProfiles: 0, profiles: [] } : original(command, args);
      case 'load_profile_quota': return { ...(await original(command, args)) as Record<string, unknown>, ...(stale && { freshness: 'stale' }) };
      case 'load_monitoring': return { state: 'stopped', readingRevision: '11111111-1111-4111-8111-111111111111', profiles: accounts === 'none' ? [] : ids.map((profileId, i) => ({ profileId, state: 'stopped', eligible: !state.issues[i], issue: state.issues[i] ?? null, nextReadInSeconds: null, readingActive: false })) };
      case 'load_local_logs': case 'scan_local_logs': return { ...(await original('load_local_logs')) as Record<string, unknown>,
        ...(logs === 'none' && { tools: [{ tool: 'claude', detected: false, granted: true }, { tool: 'codex', detected: false, granted: true }] }),
        scan: state.scanFailed ? { state: 'failed', lastScanAtUtc: '2026-12-20T06:00:00.000Z', failedTools: ['codex'] } : { state: 'idle', lastScanAtUtc: '2026-12-20T06:00:00.000Z' } };
      case 'load_local_usage': {
        const view = await original(command, args) as Record<string, unknown>;
        return logs === 'year' ? view : { ...view, available: true, dated: true, tools: [], models: [], buckets: [], differences: [], sessions: [], projects: [], hours: [], activeDays: 0, longestStreakDays: 0, busiestDay: null };
      }
      case 'inspect_provider_executable': return { ...metadata, candidateId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' };
      case 'approve_provider_executable': case 'prepare_provider_connection': return { ...metadata, approvalId };
      case 'prepare_profile_removal': return { approvalId, profileId: args.profileId, label: 'Work', history: args.history };
      case 'cancel_profile_removal': return { cancelled: true };
      case 'load_alert_history': return { events: [], truncated: false };
      case 'load_private_sync': case 'load_private_sync_browsers': return website;
      case 'load_leaderboard': case 'refresh_leaderboard': return { configured: true, enrollment: 'joined', login: 'synthetic-user', busy: false, operation: null };
      case 'load_leaderboard_rank': return { title: 'Self-reported', period: args.period, metric: args.metric, snapshotAt: '2026-12-20T00:00:00.000Z', totalParticipants: '105', entry: { rank: '7', login: 'synthetic-user', totalTokens: '9007199254740991', estimatedValueMicros: null, activeDays: '12', lastActive: '2026-12-19' }, board: null, field: null };
    }
    return original(command, args);
  };
  (window as unknown as { __TAURI__: unknown }).__TAURI__ = { core: { invoke } };
}

export async function openMachine(page: Page, scenario: Scenario = {}) {
  await page.setViewportSize({ width: scenario.width ?? 1280, height: scenario.height ?? 850 });
  await page.emulateMedia({ reducedMotion: scenario.motion ?? 'reduce' });
  await fixClock(page);
  await page.addInitScript(mockIpc, { theme: scenario.theme ?? 'dark' });
  await page.addInitScript(machineIpc, { ids: accountIds, scenario });
  await page.goto('/');
}
export const commands = (page: Page) => page.evaluate(() => (window as unknown as MachineWindow).machine.calls.map(call => call.command));
