import { expect, test, type Page } from '@playwright/test';
import type { ProfileAuthMode, ProfileProvider, ProfileRecord, SavedProfileQuota } from '../../desktop/src/contracts';
import { navigate } from './navigation';

// Frozen SC-042 multi-provider acceptance spec (written 2026-12-19 before implementation).
// Synthetic renderer IPC only; real provider execution, OS keyring, SQLCipher and native layout run separately.

const FIXED_NOW_SEC = 1_797_642_000; // 2026-12-19T01:00:00Z
const FIXED_NOW_ISO = new Date(FIXED_NOW_SEC * 1000).toISOString();

type ProviderStatusMock = {
  profileId: string;
  provider: ProfileProvider;
  installed: boolean;
  executablePath: string | null;
  cliVersion: string | null;
  hookInstalled: boolean;
  hookChained: boolean;
  hookBlockedReason: string | null;
  quotaSupported: boolean;
  signInMode: 'codex' | 'command' | 'interactive_terminal';
  signInCommand: string;
  lastCaptureAtUtc: string | null;
};

type FixtureState = {
  calls: { command: string; args: Record<string, unknown> }[];
  profiles: ProfileRecord[];
  quotas: Record<string, SavedProfileQuota | null>;
  statuses: Record<string, ProviderStatusMock>;
};

declare global {
  interface Window {
    multiProviderFixture: FixtureState;
  }
}

async function installFixture(page: Page, initial?: {
  profiles?: ProfileRecord[];
  suggestClaude?: boolean;
  quotas?: Record<string, SavedProfileQuota | null>;
}) {
  await page.clock.install({ time: new Date(FIXED_NOW_SEC * 1000) });
  await page.addInitScript(({ nowSec, nowIso, initialProfiles, initialQuotas, suggestClaude }) => {
    const ids = [
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000003',
      '10000000-0000-4000-8000-000000000004',
      '10000000-0000-4000-8000-000000000005',
      '10000000-0000-4000-8000-000000000006',
      '10000000-0000-4000-8000-000000000007',
      '10000000-0000-4000-8000-000000000008',
      '10000000-0000-4000-8000-000000000009',
      '10000000-0000-4000-8000-000000000010',
    ];
    let nextId = 0;
    const bindingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const approvalId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const profiles: ProfileRecord[] = initialProfiles ?? [];
    const quotas: Record<string, SavedProfileQuota | null> = initialQuotas ?? {};
    const statuses: Record<string, ProviderStatusMock> = {};
    const calls: { command: string; args: Record<string, unknown> }[] = [];
    const makeStatus = (p: ProfileRecord): ProviderStatusMock => {
      const provider = p.provider ?? 'codex';
      return {
        profileId: p.id,
        provider,
        installed: true,
        executablePath: provider === 'codex' ? '/synthetic/codex' : `/synthetic/${provider}`,
        cliVersion: provider === 'codex' ? '0.163.0' : provider === 'claude' ? '2.1.353' : provider === 'antigravity' ? '1.6.1' : '0.49.0',
        hookInstalled: false,
        hookChained: false,
        hookBlockedReason: null,
        quotaSupported: provider !== 'gemini',
        signInMode: provider === 'codex' ? 'codex' : provider === 'gemini' ? 'interactive_terminal' : 'command',
        signInCommand: provider === 'claude'
          ? `CLAUDE_CONFIG_DIR='/synthetic/profiles/${p.id}' claude auth login`
          : provider === 'antigravity'
            ? `HOME='/synthetic/profiles/${p.id}' ANTIGRAVITY_DATA_DIR='/synthetic/profiles/${p.id}' agy login`
            : provider === 'gemini'
              ? `GEMINI_CLI_HOME='/synthetic/profiles/${p.id}' gemini`
              : `CODEX_HOME='/synthetic/profiles/${p.id}' codex`,
        lastCaptureAtUtc: null,
      };
    };
    for (const p of profiles) statuses[p.id] = makeStatus(p);
    const state: FixtureState = { calls, profiles, quotas, statuses };
    window.multiProviderFixture = state;

    const bootstrap = () => ({
      storage: 'ready',
      theme: 'dark',
      schemaVersion: 19,
      activeProfiles: profiles.filter(p => !p.archived).length,
      monitoring: 'stopped',
      provider: 'not_configured',
      keyProtection: 'os_store',
      storageIssue: null,
    });
    const metadata = {
      path: '/synthetic/codex',
      fileBytes: '100',
      sha256: 'a'.repeat(64),
      testedVersion: '0.163.0',
      versionChecked: false,
      sourceVerified: true,
      sourceKind: 'official_artifact',
      sourceUrl: 'https://github.com/openai/codex/releases/tag/rust-v0.163.0',
    };
    const mkQuota = (profileId: string, provider: ProfileProvider): SavedProfileQuota | null => {
      if (provider === 'gemini') return null;
      if (provider === 'claude') {
        return {
          profileId,
          bindingId,
          collectionRunId: '20000000-0000-4000-8000-000000000003',
          providerVersion: '2.1.353',
          sourceKind: 'test_fixture',
          observedAtUtc: nowIso,
          identityConfidence: 'provisional',
          verifiedIdentityKey: null,
          monitoring: 'stopped',
          accepted: true,
          coverage: 'unknown',
          scope: 'account_quota_with_unknown_application_scope',
          audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' },
          freshness: 'fresh',
          availableResetCredits: null,
          resetCreditDetails: null,
          limits: [{
            limitId: 'claude',
            limitName: 'Claude Code',
            reachedType: null,
            monthlyCreditLimit: null,
            spendControlReached: null,
            primary: { usedPercent: 45, derivedRemainingPercent: 55, windowDurationMins: 300, resetsAtUnix: nowSec + 3 * 3600, label: 'Five-hour', resetState: 'expected' },
            secondary: { usedPercent: 90, derivedRemainingPercent: 10, windowDurationMins: 10080, resetsAtUnix: nowSec + 48 * 3600, label: 'Seven-day', resetState: 'expected' },
          }],
        };
      }
      if (provider === 'antigravity') {
        return {
          profileId,
          bindingId,
          collectionRunId: '20000000-0000-4000-8000-000000000004',
          providerVersion: '1.6.1',
          sourceKind: 'test_fixture',
          observedAtUtc: nowIso,
          identityConfidence: 'provisional',
          verifiedIdentityKey: null,
          monitoring: 'stopped',
          accepted: true,
          coverage: 'unknown',
          scope: 'account_quota_with_unknown_application_scope',
          audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' },
          freshness: 'fresh',
          availableResetCredits: null,
          resetCreditDetails: null,
          limits: [{
            limitId: 'antigravity:gemini-models',
            limitName: 'Gemini Models',
            reachedType: null,
            monthlyCreditLimit: null,
            spendControlReached: null,
            primary: { usedPercent: 70, derivedRemainingPercent: 30, windowDurationMins: 300, resetsAtUnix: nowSec + 4 * 3600, label: 'Five-hour', resetState: 'expected' },
            secondary: { usedPercent: 17, derivedRemainingPercent: 83, windowDurationMins: 10080, resetsAtUnix: nowSec + 144 * 3600, label: 'Seven-day', resetState: 'expected' },
          }],
        };
      }
      return {
        profileId,
        bindingId,
        collectionRunId: `20000000-0000-4000-8000-00000000000${profileId.slice(-1)}`,
        providerVersion: '0.163.0',
        sourceKind: 'test_fixture',
        observedAtUtc: nowIso,
        identityConfidence: 'provisional',
        verifiedIdentityKey: null,
        monitoring: 'stopped',
        accepted: true,
        coverage: 'unknown',
        scope: 'account_quota_with_unknown_application_scope',
        audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' },
        freshness: 'fresh',
        availableResetCredits: '2',
        resetCreditDetails: null,
        limits: [{
          limitId: 'codex',
          limitName: 'Codex',
          reachedType: null,
          monthlyCreditLimit: null,
          spendControlReached: null,
          primary: { usedPercent: 20, derivedRemainingPercent: 80, windowDurationMins: 300, resetsAtUnix: nowSec + 2 * 3600, label: 'Five-hour', resetState: 'expected' },
          secondary: { usedPercent: 35, derivedRemainingPercent: 65, windowDurationMins: 10080, resetsAtUnix: nowSec + 96 * 3600, label: 'Seven-day', resetState: 'expected' },
        }],
      };
    };

    window.__TAURI__ = {
      core: {
        invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
          calls.push({ command, args });
          switch (command) {
            case 'bootstrap': return bootstrap() as T;
            case 'get_display_scale': return { percent: 100 } as T;
            case 'load_time_zone': return { timeZone: 'UTC' } as T;
            case 'list_profiles':
              return { activeProfiles: profiles.filter(p => !p.archived).length, profiles: [...profiles] } as T;
            case 'create_profile': {
              const id = ids[nextId++] ?? `10000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`;
              const provider = (args.provider as ProfileProvider | undefined) ?? 'codex';
              const authMode = (args.authMode as ProfileAuthMode | undefined) ?? 'device_code';
              const created: ProfileRecord = {
                id,
                label: String(args.label),
                environment: 'native',
                connectionState: 'authentication_required',
                archived: false,
                provider,
                authMode,
              };
              profiles.push(created);
              quotas[id] = null;
              statuses[id] = makeStatus(created);
              return { activeProfiles: profiles.filter(p => !p.archived).length, profiles: [...profiles] } as T;
            }
            case 'prepare_profile_removal': {
              const p = profiles.find(x => x.id === args.profileId)!;
              return { approvalId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', profileId: p.id, label: p.label, history: args.history } as T;
            }
            case 'cancel_profile_removal': return { cancelled: true } as T;
            case 'load_monitoring':
              return { state: 'stopped', readingRevision: bindingId, profiles: profiles.map(p => ({ profileId: p.id, state: 'stopped', eligible: p.connectionState === 'connected', issue: p.connectionState === 'connected' ? null : 'sign_in_required', nextReadInSeconds: null, readingActive: false })) } as T;
            case 'load_local_logs':
              return {
                consentRequired: false,
                tools: [
                  { tool: 'codex', detected: true, granted: true },
                  { tool: 'claude', detected: true, granted: true },
                  { tool: 'antigravity', detected: true, granted: true },
                  { tool: 'gemini', detected: true, granted: !suggestClaude },
                ],
                scan: { state: 'idle', lastScanAtUtc: nowIso },
                connections: suggestClaude ? [{ tool: 'claude', connection: 'claude' }] : [],
              } as T;
            case 'load_local_usage':
              return {
                scope: 'combined',
                scopes: [{ id: 'combined', kind: 'combined', tool: null, timeZone: null, folder: null, totalTokens: null }],
                available: true,
                dated: true,
                startDate: '2026-12-12',
                endDate: '2026-12-19',
                timeZone: 'UTC',
                scannerVersions: ['20.0.48'],
                tools: [{
                  tool: 'antigravity',
                  inputTokens: '600',
                  outputTokens: '300',
                  cacheWriteTokens: '0',
                  cacheReadTokens: '100',
                  reasoningTokens: '0',
                  totalTokens: '1000',
                  estimatedValueUsdMicros: null,
                  estimateComplete: false,
                  logsGone: false,
                }],
                models: [{ tool: 'antigravity', model: 'model_placeholder_m999', totalTokens: '1000', estimatedValueUsdMicros: null }],
                buckets: [{ startDate: '2026-12-19', tool: 'antigravity', totalTokens: '1000' }],
                differences: [],
                activeDays: 1,
                longestStreakDays: 1,
                busiestDay: { date: '2026-12-19', totalTokens: '1000' },
                sessions: [{
                  key: 'session-agy-unknown',
                  tool: 'antigravity',
                  project: null,
                  startUtc: nowIso,
                  endUtc: nowIso,
                  totalTokens: '1000',
                  reasoningTokens: '0',
                  estimatedValueUsdMicros: null,
                }],
                projects: [],
                startUtc: '2026-12-12T00:00:00.000Z',
                endUtc: '2026-12-20T00:00:00.000Z',
                hours: [],
                hourTools: [],
              } as T;
            case 'load_local_usage_day':
              return {
                date: String(args.date),
                tools: [{ tool: 'antigravity', totalTokens: '1000', estimatedValueUsdMicros: null }],
                models: [{ tool: 'antigravity', model: 'model_placeholder_m999', totalTokens: '1000', estimatedValueUsdMicros: null }],
                sessions: [],
                projects: [],
              } as T;
            case 'load_local_usage_hours':
              return { hours: [], tools: [] } as T;
            case 'load_profile_refresh_status': return { profileId: args.profileId, retryAfterSeconds: 0 } as T;
            case 'load_profile_quota': return (quotas[String(args.profileId)] ?? null) as T;
            case 'load_profile_activity': return null as T;
            case 'load_profile_plan': return { profileId: args.profileId, bindingId: args.bindingId, plan: null } as T;
            case 'load_profile_quota_history': return { profileId: args.profileId, entries: [], nextBeforeRunId: null } as T;
            case 'load_profile_activity_history': return { profileId: args.profileId, entries: [], nextBeforeRunId: null } as T;
            case 'load_activity_dashboard':
              return { view: args.view, status: 'unavailable', mode: args.mode, periodStart: args.startDate, periodEnd: args.endDate, sourceKind: 'unverified', observedAtUtc: null, scopeVerified: false, totalTokens: null, knownContributions: 0, expectedContributions: 0, scaleMaximum: null, members: [], exclusions: [], cells: [] } as T;
            case 'sign_out_profile': {
              const account = profiles.find(p => p.id === args.profileId);
              if (!account || !args.confirmed) throw 'invalid_arguments';
              account.connectionState = 'authentication_required';
              return { activeProfiles: profiles.filter(p => !p.archived).length, profiles: [...profiles] } as T;
            }
            case 'begin_profile_collection_read':
              return { profileId: args.profileId, approvalId, requestId: bindingId,
                sourceKind: 'official_artifact', monitoring: 'stopped', accepted: false } as T;
            case 'complete_profile_collection_read': {
              const profileId = String(args.profileId);
              // R7: the reading comes from the profile's own provider. Gemini CLI has no quota reading.
              const provider = profiles.find(p => p.id === profileId)?.provider ?? 'codex';
              const quota = provider === 'gemini' ? null : mkQuota(profileId, provider)!;
              if (quota) quotas[profileId] = quota;
              return { profileId, approvalId, requestId: bindingId, providerVersion: '0.163.0',
                sourceKind: 'official_artifact', identityConfidence: 'provisional', verifiedIdentityKey: null,
                monitoring: 'stopped', accepted: quota !== null, activity: null,
                quota: quota && { bindingId, collectionRunId: quota.collectionRunId, observedAtUtc: nowIso } } as T;
            }
            case 'prepare_provider_connection': return { ...metadata, approvalId } as T;
            case 'load_provider_status': {
              const p = profiles.find(x => x.id === args.profileId);
              if (!p) throw 'profile_not_found';
              return (statuses[p.id] ?? makeStatus(p)) as T;
            }
            case 'start_provider_cli_login': {
              const p = profiles.find(x => x.id === args.profileId);
              if (!p) throw 'profile_not_found';
              return { profileId: p.id, provider: p.provider ?? 'codex', started: true, launchedInTerminal: p.provider === 'gemini', authUrl: null, message: 'Sign-in started in isolated profile folder.' } as T;
            }
            case 'install_claude_statusline_hook': {
              const id = String(args.profileId);
              if (!args.confirmed) throw 'invalid_arguments';
              statuses[id] = { ...statuses[id]!, hookInstalled: true, hookChained: true, hookBlockedReason: null };
              return { profileId: id, hookInstalled: true, hookChained: true, hookBlockedReason: null } as T;
            }
            case 'uninstall_claude_statusline_hook': {
              const id = String(args.profileId);
              statuses[id] = { ...statuses[id]!, hookInstalled: false, hookChained: false, hookBlockedReason: null };
              return { profileId: id, hookInstalled: false, hookChained: false, hookBlockedReason: null } as T;
            }
            case 'refresh_provider_quota': {
              const p = profiles.find(x => x.id === args.profileId);
              if (!p) throw 'profile_not_found';
              const provider = p.provider ?? 'codex';
              if (provider === 'gemini') {
                return { profileId: p.id, provider, status: 'not_available', message: 'Gemini CLI does not expose non-interactive quota yet.', quota: null } as T;
              }
              const q = mkQuota(p.id, provider);
              p.connectionState = 'connected';
              quotas[p.id] = q;
              return { profileId: p.id, provider, status: 'saved', message: 'Quota updated.', quota: q } as T;
            }
            case 'load_workbench':
              return {
                profileId: String(args.profileId),
                bindingId: null,
                runId: null,
                windows: [],
                blocks: [],
                events: [],
                visitedAt: null,
                ghost: false,
                renewal: false,
                weather: false,
                truncated: false,
              } as T;
            case 'exchange_weather': return { groups: [], voted: false } as T;
            case 'load_private_sync':
              return {
                authorizing: null,
                browsers: [],
                configured: false,
                issue: null,
                lastRefresh: null,
                lastSyncAtMs: null,
                pending: false,
                retryAtMs: null,
                sharing: { accounts: [], tools: [] },
                state: 'not_linked',
              } as T;
            case 'list_subscriptions': return { profileId: String(args.profileId), subscriptions: [] } as T;
            default: throw new Error(`Unexpected multi-provider fixture command: ${command}`);
          }
        },
      },
    };
  }, { nowSec: FIXED_NOW_SEC, nowIso: FIXED_NOW_ISO, initialProfiles: initial?.profiles ?? null, initialQuotas: initial?.quotas ?? null, suggestClaude: initial?.suggestClaude ?? false });
}

test('unified Add account flow creates 2 Codex, 1 Claude Code, 1 Gemini CLI, and 1 Antigravity account with badges and honest limits', async ({ page }) => {
  await installFixture(page);
  await page.goto('/');
  await navigate(page, 'accounts');

  // Accounts replaces "Add OpenAI account" with one unified "Add account" button.
  await expect(page.getByRole('button', { name: 'Add OpenAI account', exact: true })).toHaveCount(0);
  const addButton = page.locator('[data-account-connect]');
  await expect(addButton).toHaveText('Add account');

  const additions: { provider: ProfileProvider; alias: string; authMode: ProfileAuthMode; codexFlow?: 'device_code' | 'browser' }[] = [
    { provider: 'codex', alias: 'Codex Work', authMode: 'device_code', codexFlow: 'device_code' },
    { provider: 'codex', alias: 'Codex Personal', authMode: 'browser', codexFlow: 'browser' },
    { provider: 'claude', alias: 'Claude Main', authMode: 'status_line' },
    { provider: 'gemini', alias: 'Gemini CLI', authMode: 'local_only' },
    { provider: 'antigravity', alias: 'AGY Main', authMode: 'cli' },
  ];

  for (const item of additions) {
    if (!(await page.locator('#profile-add-panel').isVisible())) await addButton.click();
    await page.locator('#profile-provider').selectOption(item.provider);
    if (item.codexFlow) {
      await page.locator('#profile-auth-mode').selectOption(item.codexFlow);
    }
    await page.locator('#profile-label').fill(item.alias);
    await page.locator('#profile-add-panel button[type="submit"]').click();
    await expect(page.locator('.account-row-name', { hasText: item.alias })).toBeVisible();
  }

  // Verify exact IPC args sent for all 5 creations.
  const createCalls = await page.evaluate(() =>
    window.multiProviderFixture.calls.filter(c => c.command === 'create_profile').map(c => c.args),
  );
  expect(createCalls).toEqual(additions.map(a => ({ label: a.alias, provider: a.provider, authMode: a.authMode })));

  // Claude Code: isolated CLAUDE_CONFIG_DIR login + opt-in statusLine hook install & undo.
  await page.locator('[data-account-row="10000000-0000-4000-8000-000000000003"]').click();
  await expect(page.locator('[data-provider-panel="claude"]')).toBeVisible();
  const hookConsent = page.locator('[data-claude-hook-consent]');
  const hookInstall = page.locator('[data-claude-hook-install]');
  await expect(hookInstall).toBeDisabled();
  await hookConsent.check();
  await expect(hookInstall).toBeEnabled();
  await hookInstall.click();
  await expect(page.locator('[data-claude-hook-status]')).toContainText('Chained');
  await page.locator('[data-claude-hook-uninstall]').click();
  await expect(page.locator('[data-claude-hook-status]')).toContainText('Not installed');
  await page.locator('[data-provider-refresh="10000000-0000-4000-8000-000000000003"]').click();
  await expect(page.locator('[data-account-row="10000000-0000-4000-8000-000000000003"]')).toContainText('55%');

  // Antigravity: manual refresh via agy -p /usage --output-format json (no background polling!).
  const agyRefreshBefore = await page.evaluate(() =>
    window.multiProviderFixture.calls.filter(c => c.command === 'refresh_provider_quota' && c.args.profileId === '10000000-0000-4000-8000-000000000005').length,
  );
  expect(agyRefreshBefore).toBe(0);
  await page.locator('[data-account-row="10000000-0000-4000-8000-000000000005"]').click();
  await expect(page.locator('[data-provider-panel="antigravity"]')).toBeVisible();
  await page.locator('[data-provider-refresh="10000000-0000-4000-8000-000000000005"]').click();
  await expect(page.locator('[data-account-row="10000000-0000-4000-8000-000000000005"]')).toContainText('30%');
  await expect(page.locator('[data-account-row="10000000-0000-4000-8000-000000000005"]')).toContainText('83%');

  // Gemini CLI: honest "Not available" quota.
  await page.locator('[data-account-row="10000000-0000-4000-8000-000000000004"]').click();
  await expect(page.locator('[data-provider-panel="gemini"]')).toBeVisible();
  await expect(page.locator('[data-account-row="10000000-0000-4000-8000-000000000004"]')).toContainText('Not available');

  // Provider badges present on every row.
  await expect(page.locator('[data-provider-badge="codex"]')).toHaveCount(2);
  await expect(page.locator('[data-provider-badge="claude"]')).toHaveCount(1);
  await expect(page.locator('[data-provider-badge="gemini"]')).toHaveCount(1);
  await expect(page.locator('[data-provider-badge="antigravity"]')).toHaveCount(1);
});

test('unlike limits never share one ranking on Accounts or one comparison table on Overview', async ({ page }) => {
  const bindingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const profiles: ProfileRecord[] = [
    { id: '10000000-0000-4000-8000-000000000001', label: 'Codex Work', environment: 'native', connectionState: 'connected', archived: false, provider: 'codex', authMode: 'device_code' },
    { id: '10000000-0000-4000-8000-000000000002', label: 'Claude Main', environment: 'native', connectionState: 'connected', archived: false, provider: 'claude', authMode: 'status_line' },
    { id: '10000000-0000-4000-8000-000000000003', label: 'AGY Main', environment: 'native', connectionState: 'connected', archived: false, provider: 'antigravity', authMode: 'cli' },
    { id: '10000000-0000-4000-8000-000000000004', label: 'Restored Codex', environment: 'native', connectionState: 'authentication_required', archived: false, provider: 'codex', authMode: 'browser' },
  ];
  const makeQuota = (profileId: string, limitId: string, limitName: string, pLeft: number, sLeft: number): SavedProfileQuota => ({
    profileId, bindingId, collectionRunId: '20000000-0000-4000-8000-000000000001',
    providerVersion: '1.0.0', sourceKind: 'test_fixture', observedAtUtc: FIXED_NOW_ISO,
    identityConfidence: 'provisional', verifiedIdentityKey: null, monitoring: 'stopped', accepted: true,
    coverage: 'unknown', scope: 'account_quota_with_unknown_application_scope',
    audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' },
    freshness: 'fresh', availableResetCredits: null, resetCreditDetails: null,
    limits: [{
      limitId, limitName, reachedType: null, monthlyCreditLimit: null, spendControlReached: null,
      primary: { usedPercent: 100 - pLeft, derivedRemainingPercent: pLeft, windowDurationMins: 300, resetsAtUnix: FIXED_NOW_SEC + 3600, label: 'Five-hour', resetState: 'expected' },
      secondary: { usedPercent: 100 - sLeft, derivedRemainingPercent: sLeft, windowDurationMins: 10080, resetsAtUnix: FIXED_NOW_SEC + 86400, label: 'Seven-day', resetState: 'expected' },
    }],
  });
  await installFixture(page, {
    profiles,
    quotas: {
      [profiles[0]!.id]: makeQuota(profiles[0]!.id, 'codex', 'Codex', 20, 65),
      [profiles[1]!.id]: makeQuota(profiles[1]!.id, 'claude', 'Claude Code', 90, 10),
      [profiles[2]!.id]: makeQuota(profiles[2]!.id, 'antigravity:gemini-models', 'Gemini Models', 5, 83),
      [profiles[3]!.id]: null,
    },
  });
  await page.goto('/');
  await navigate(page, 'accounts');

  // Accounts groups rows by provider so unlike limits are never ranked in one mixed list.
  const groups = page.locator('[data-accounts-provider-group]');
  await expect(groups).toHaveCount(3);
  await expect(page.locator('[data-accounts-provider-group="codex"] .account-row')).toHaveCount(2);
  await expect(page.locator('[data-accounts-provider-group="claude"] .account-row')).toHaveCount(1);
  await expect(page.locator('[data-accounts-provider-group="antigravity"] .account-row')).toHaveCount(1);

  // Restored profile keeps its Sign in / Reconnect action.
  await expect(page.locator(`[data-row-signin="${profiles[3]!.id}"]`)).toBeVisible();

  // Delete History dialog discloses removal of isolated tool home and OS keyring entry.
  await page.locator(`[data-account-row="${profiles[3]!.id}"]`).click();
  await page.locator(`[data-profile-id="${profiles[3]!.id}"] [data-profile-action="options"]`).click();
  await page.locator(`[data-profile-id="${profiles[3]!.id}"] [data-profile-action="remove"]`).click();
  const dialog = page.locator(`[data-profile-removal-dialog="${profiles[3]!.id}"]`);
  await dialog.getByRole('radio', { name: 'Delete History' }).click();
  await expect(dialog).toContainText('home');
  await expect(dialog).toContainText('keyring');
  await dialog.locator('[data-profile-removal-cancel]').click();

  // Overview > Left > Compare never mixes unlike provider limits inside one table.
  await navigate(page, 'overview');
  await page.locator('[data-scene="left"]').click();
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  const compareTables = page.locator('[data-quota-compare-provider]');
  await expect(compareTables).toHaveCount(3);
  // Codex 5h table contains only Codex rows; Claude and Antigravity stay in their own sections.
  await expect(page.locator('[data-quota-compare-provider="codex"] [data-quota-compare-account]')).toHaveCount(2);
  await expect(page.locator('[data-quota-compare-provider="claude"] [data-quota-compare-account]')).toHaveCount(1);
  await expect(page.locator('[data-quota-compare-provider="antigravity"] [data-quota-compare-account]')).toHaveCount(1);
});

test('unknown Antigravity placeholder models stay marked unavailable without guessed pricing', async ({ page }) => {
  await installFixture(page, {
    profiles: [
      { id: '10000000-0000-4000-8000-000000000005', label: 'AGY Main', environment: 'native', connectionState: 'connected', archived: false, provider: 'antigravity', authMode: 'cli' },
    ],
  });
  await page.goto('/');
  await page.locator('[data-scene="days"]').click();
  await page.getByRole('button', { name: 'Bars', exact: true }).click();
  await expect(page.locator('[data-local-tool="antigravity"]')).toContainText('Not available');
  await expect(page.locator('[data-local-tool="antigravity"]')).not.toContainText('$');
  await page.locator('[data-scene="sessions"]').click();
  await page.locator('[data-overview-measure] button', { hasText: 'Estimated value' }).click();
  await expect(page.locator('[data-stage-panel]')).toContainText('value not available');
});

// Concurrent accounts exercise the real renderer with synthetic IPC, never a live login.
test.describe('CP concurrent accounts', () => {
  test.use({ timezoneId: 'UTC', reducedMotion: 'reduce' });
  const accounts: [ProfileProvider, ProfileAuthMode, string, number | null][] = [
    ['codex', 'device_code', 'Oak', 72], ['codex', 'browser', 'Ash', 24],
    ['claude', 'status_line', 'Cedar', 33], ['claude', 'status_line', 'Pine', 74],
    ['antigravity', 'cli', 'Elm', 16], ['antigravity', 'cli', 'Maple', 81],
    ['gemini', 'local_only', 'Birch', null],
  ];
  const profiles: ProfileRecord[] = accounts.map(([provider, authMode, label], i) => ({
    id: '10000000-0000-4000-8000-00000000000' + (i + 1), provider, authMode, label,
    environment: 'native', archived: false, connectionState: 'connected',
  }));

  test('CP-01 add seven, keep four groups and add an eleventh account (AT-03, OU-CAP-001)', async ({ page }) => {
    await installFixture(page);
    await page.goto('/');
    await navigate(page, 'accounts');
    const add = page.getByRole('button', { name: 'Add account', exact: true }).first();

    async function create(provider: ProfileProvider, method: ProfileAuthMode, alias: string) {
      if (!(await page.getByLabel('Alias', { exact: true }).isVisible())) await add.click();
      await page.getByLabel('Provider', { exact: true }).selectOption(provider);
      if (provider === 'codex') await page.getByLabel('Sign-in method').selectOption(method);
      await page.getByLabel('Alias', { exact: true }).fill(alias);
      await page.getByLabel('Alias', { exact: true }).press('Enter');
      const group = page.getByRole('region', { name: provider + ' accounts', exact: true });
      await expect(group.getByText(alias, { exact: true })).toBeVisible();
    }
    for (const [provider, method, alias] of accounts) await create(provider, method, alias);

    await expect(page.getByRole('region', { name: /^(codex|gemini|claude|antigravity) accounts$/ })).toHaveCount(4);
    const calls = await page.evaluate(() => window.multiProviderFixture.calls);
    expect(calls.filter(c => c.command === 'create_profile').map(c => c.args)).toEqual(
      accounts.map(([provider, authMode, label]) => ({ provider, authMode, label })));
    expect(calls.filter(c => c.command === 'begin_profile_login' &&
      profiles.some(p => p.id === c.args.profileId && p.provider !== 'codex'))).toEqual([]);
    for (const label of ['Hazel', 'Pear', 'Fir']) await create('gemini', 'local_only', label);

    expect(await page.evaluate(() => window.multiProviderFixture.profiles)).toHaveLength(10);
    await expect(add, 'AT-03 Add remains available at ten').toBeEnabled({ timeout: 1500 });
    await create('gemini', 'local_only', 'Walnut');
  });

  test('CP-05 select a separate Claude settings folder for a second account', async ({ page }) => {
    await installFixture(page, { profiles });
    await page.goto('/');
    await navigate(page, 'accounts');
    for (const [index, scope] of [[2, 'default'], [3, 'isolated']] as const) {
      const account = profiles[index]!;
      await page.locator('[data-account-row="' + account.id + '"]').click();
      const panel = page.locator('[data-profile-id="' + account.id + '"] [data-provider-panel="claude"]');
      await expect(panel).toBeVisible();
      const choice = panel.getByRole('radio', { name: new RegExp(scope, 'i') });
      const select = panel.getByRole('combobox', { name: /scope|folder|location|configuration/i });
      await expect(choice.or(select)).toBeVisible();
      if (await choice.isVisible()) await choice.check();
      else await select.selectOption(scope);
      await panel.locator('[data-claude-hook-consent]').check();
      await panel.locator('[data-claude-hook-install]').click();
      await expect(panel.locator('[data-claude-hook-status]')).toContainText('Chained');
      const calls = await page.evaluate(() => window.multiProviderFixture.calls.filter(c => c.command === 'install_claude_statusline_hook'));
      expect(calls.at(-1)?.args).toMatchObject({ profileId: account.id, confirmed: true, scope });
    }
  });

  test('CP-06 aliases, quota values and source details stay with their providers', async ({ page }) => {
    const quotas: Record<string, SavedProfileQuota | null> = {};
    for (const [i, [provider, , , left]] of accounts.entries()) {
      if (left === null) continue;
      const profileId = profiles[i]!.id;
      const pool = provider === 'antigravity';
      quotas[profileId] = {
        profileId, bindingId: '20000000-0000-4000-8000-00000000000' + (i + 1),
        collectionRunId: '30000000-0000-4000-8000-00000000000' + (i + 1),
        providerVersion: '1.0.0', sourceKind: 'official_artifact', observedAtUtc: FIXED_NOW_ISO,
        identityConfidence: 'provisional', verifiedIdentityKey: null, monitoring: 'stopped', accepted: true,
        coverage: 'unknown', scope: 'account_quota_with_unknown_application_scope',
        audit: pool ? { availability: 'legacy_gap' } : { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' },
        freshness: 'fresh', availableResetCredits: null, resetCreditDetails: null,
        limits: [{
          limitId: pool ? 'antigravity:gemini-models' : provider,
          limitName: pool ? 'Gemini Models' : provider === 'claude' ? 'Claude Code' : 'Codex',
          reachedType: null, monthlyCreditLimit: null, spendControlReached: null,
          primary: { usedPercent: 100 - left, derivedRemainingPercent: left, windowDurationMins: 300,
            resetsAtUnix: FIXED_NOW_SEC + 3600, label: 'Five-hour', resetState: 'expected' },
          secondary: null,
        }],
      };
    }
    await installFixture(page, { profiles, quotas });
    await page.goto('/');
    await navigate(page, 'accounts');
    for (const p of profiles) {
      const group = page.locator('[data-accounts-provider-group="' + p.provider + '"]');
      await expect(group.getByText(p.label, { exact: true })).toBeVisible();
    }
    await navigate(page, 'overview');
    await page.locator('[data-scene="left"]').click();
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    const compare = page.locator('[data-quota-compare]');
    await expect(compare.locator('[data-quota-compare-provider]')).toHaveCount(4);
    for (const [provider, , label, left] of accounts) {
      const group = compare.locator('[data-quota-compare-provider="' + provider + '"]');
      if (provider !== 'codex') await expect(group).not.toContainText(/Codex|OpenAI/i);
      if (left === null) {
        await expect(group).toContainText('Not available');
        await expect(group).not.toContainText('0%');
        continue;
      }
      const row = group.getByRole('row').filter({ hasText: label });
      await expect(row).toContainText(left + '% left');
      if (provider === 'codex') continue;
      await row.getByText(left + '% left', { exact: true }).click();
      const detail = page.locator('[data-detail-panel][open]');
      await expect(detail).toBeVisible();
      const source = await detail.locator('dt:has-text("Source") + dd').innerText();
      expect.soft(source, label).not.toMatch(/Codex|OpenAI/i);
      expect.soft(source, label).toMatch(provider === 'claude' ? /Claude/i : /Antigravity|agy\b/i);
      await page.keyboard.press('Escape');
      await expect(detail).toHaveCount(0);
    }
  });
});

test('Compare keeps missing accounts visible and filters on remaining quota in either display mode', async ({ page }) => {
  const profiles: ProfileRecord[] = (['claude', 'antigravity', 'gemini'] as const).map((provider, index) => ({
    id: '10000000-0000-4000-8000-00000000000' + (index + 1), provider,
    label: ['Oak', 'Ash', 'Elm'][index]!, environment: 'native', archived: false, connectionState: 'connected',
  }));
  await installFixture(page, { profiles });
  await page.goto('/');
  await page.evaluate(async () => {
    for (const profile of window.multiProviderFixture.profiles.slice(0, 2))
      await window.__TAURI__!.core.invoke('refresh_provider_quota', { profileId: profile.id });
  });
  await navigate(page, 'overview');
  await page.locator('[data-scene="left"]').click();
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  const view = page.locator('[data-quota-compare]');
  await expect(view.getByRole('row', { name: /Elm/ })).toContainText('Not available');
  await view.getByRole('combobox', { name: 'Show quota' }).selectOption({ label: 'Used' });
  await expect(view.getByRole('row', { name: /Oak/ })).toContainText('90% used');
  const filter = view.getByRole('combobox', { name: 'Filter accounts' });
  const expectOnlyAccount = async (alias: string) => {
    const header = view.getByRole('rowheader');
    await expect(header).toHaveCount(1);
    await expect(header).toHaveAccessibleName(alias);
    await expect(view.getByRole('row').getByText(alias, { exact: true })).toBeVisible();
  };
  await filter.selectOption({ label: '25% or less left' });
  await expectOnlyAccount('Oak');
  await filter.selectOption({ label: 'Unavailable' });
  await expectOnlyAccount('Elm');
  await expect(view.getByRole('meter')).toHaveCount(0);
  await filter.selectOption({ label: 'All accounts' });
  await expect(view.getByRole('rowheader')).toHaveCount(3);
});

for (const size of [10, 11, 14, 50, 100]) {
  test(`AT-137 OU-ACCT-002 Compare finds the last of ${size} accounts`, async ({ page }) => {
    const profiles: ProfileRecord[] = Array.from({ length: size }, (_, index) => ({
      id: '10000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'),
      provider: 'codex', label: 'Account ' + String(index + 1).padStart(3, '0'),
      environment: 'native', archived: false, connectionState: 'connected',
    }));
    await installFixture(page, { profiles });
    await page.goto('/');
    const views = page.getByRole('group', { name: 'Views', exact: true });
    const main = page.getByRole('navigation', { name: 'Main' });
    const failed = page.getByRole('region', { name: /could not read its local state/ });
    await expect(main.or(failed)).toBeVisible();
    expect(await failed.isVisible(), 'The app must accept the complete roster at startup').toBe(false);
    await views.getByRole('button', { name: 'Left', exact: true }).click();
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    const last = profiles[size - 1]!.label;
    await page.getByRole('searchbox', { name: 'Find account' }).fill(last);
    await expect(page.getByRole('rowheader', { name: last, exact: true })).toBeVisible();
    await expect(page.getByRole('rowheader', { name: 'Account 001' })).toHaveCount(0);
  });
}

const retained: ProfileRecord = {
  id: '10000000-0000-4000-8000-000000000042', label: 'retained Oak',
  provider: 'codex', environment: 'native', archived: false, connectionState: 'connected',
};

test('AT-04 OU-CAP-003 archived accounts remain searchable', async ({ page }) => {
  await installFixture(page, { profiles: [{ ...retained, archived: true }] });
  await page.goto('/');
  await navigate(page, 'accounts');
  await page.getByText(/^Archived profiles \(1\)$/).click();
  const search = page.getByRole('searchbox', { name: /account|profile|alias/i });
  await expect(search).toBeVisible();
  await search.fill('absent');
  const row = page.getByRole('button', { name: /retained Oak/ });
  await expect(row).toBeHidden();
  await search.fill('Oak');
  await expect(row).toBeVisible();
});

test('AT-137 OU-CAP-004 a storage failure names the failed action and remedy', async ({ page }) => {
  await installFixture(page, { profiles: [retained] });
  await page.goto('/');
  await navigate(page, 'accounts');
  await page.evaluate(() => {
    const core = window.__TAURI__!.core;
    const invoke = core.invoke;
    core.invoke = (command, args) => command === 'create_profile'
      ? Promise.reject('profile_unavailable') : invoke(command, args);
  });
  const add = page.getByRole('button', { name: 'Add account', exact: true });
  await add.click();
  await page.getByLabel('Alias', { exact: true }).fill('New account');
  await add.last().click();
  const alert = page.getByRole('alert').filter({ hasText: /profile|account/i });
  await expect(alert).toBeVisible();
  expect(await page.evaluate(() => window.multiProviderFixture.profiles)).toEqual([retained]);
  await expect(page.getByRole('button', { name: /retained Oak/ })).toBeVisible();
  const message = await alert.innerText();
  expect(message).toMatch(/add|creat/i);
  expect(message).toMatch(/try again|retry|space|permission/i);
});

test.describe('AT-118 OU-ACCT-020–023', () => {
  const providers = ['codex', 'claude', 'gemini', 'antigravity'] as const;
  const names = ['Codex', 'Claude Code', 'Gemini CLI', 'Antigravity'];
  const profiles: ProfileRecord[] = providers.map((provider, i) => ({
    ...retained, provider, id: retained.id.slice(0, -1) + i, label: ['Ocean', 'Forest', 'Field', 'Sky'][i]!,
  }));
  const row = (page: Page, p: ProfileRecord) => page.getByRole('button', { name: new RegExp(p.label) });
  test('Enabled detected tools suggest a connection without creating an identity', async ({ page }) => {
    await installFixture(page, { suggestClaude: true });
    await page.goto('/');
    await expect(page.getByRole('button', { name: /Connect (Anthropic|Claude)/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Connect Gemini/ })).toHaveCount(0);
    const state = await page.evaluate(() => window.multiProviderFixture);
    expect(state.profiles).toEqual([]);
    expect(state.calls.filter(c => /login|create_profile|refresh_provider|credential/.test(c.command))).toEqual([]);
  });

  test('Overview Add offers every provider without creating a default account', async ({ page }) => {
    await installFixture(page);
    await page.goto('/');
    const add = page.getByRole('button', { name: /^Add .*account$/i });
    await expect(add).toBeVisible();
    expect.soft(await add.innerText()).not.toMatch(/OpenAI|Codex/i);
    await add.click();
    const chooser = page.getByRole('combobox', { name: 'Provider', exact: true });
    await expect(chooser).toBeVisible();
    for (const name of names) await expect(chooser.getByRole('option', { name, exact: true })).toHaveCount(1);
    expect(await page.evaluate(() => window.multiProviderFixture.profiles)).toEqual([]);
  });

  test('Refresh all updates supported readings once and keeps unavailable distinct from zero', async ({ page }) => {
    await installFixture(page, { profiles });
    await page.goto('/');
    await navigate(page, 'accounts');
    const refresh = page.getByRole('button', { name: 'Refresh all', exact: true });
    await expect(refresh).toBeEnabled();
    await refresh.click();
    await expect(refresh).toBeVisible();
    await expect.soft(row(page, profiles[0]!)).toContainText('80%');
    await expect.soft(row(page, profiles[1]!)).toContainText('55%');
    await expect(row(page, profiles[2]!)).toContainText(/Not available|Unsupported/);
    await expect.soft(row(page, profiles[3]!)).toContainText('30%');
    const saved = await page.evaluate(() => window.multiProviderFixture.quotas);
    for (const index of [0, 1, 3]) {
      const id = profiles[index]!.id;
      expect.soft(saved[id]?.profileId).toBe(id);
    }
    expect(saved[profiles[2]!.id] ?? null).toBeNull();
    const reads = await page.evaluate(() => window.multiProviderFixture.calls.filter(c =>
      ['begin_profile_collection_read', 'refresh_provider_quota'].includes(c.command)).map(c => c.args.profileId));
    expect(new Set(reads).size).toBe(reads.length);
  });

  for (const account of profiles) {
    test('OU-ACCT-012 OU-ACCT-014 OU-SEC-010 Disconnect only ' + account.provider, async ({ page }) => {
      await installFixture(page, { profiles });
      await page.goto('/');
      await navigate(page, 'accounts');
      await row(page, account).click();
      if (account.provider === 'codex') {
        await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
        await expect(row(page, account)).toContainText('80%');
      }
      await page.getByRole('button', { name: 'Manage profile', exact: true }).click();
      const signout = page.getByRole('button', { name: /^(Sign out|Disconnect)$/ });
      await expect(page.getByRole('button', { name: 'Rename profile' })).toBeVisible();
      expect(await signout.isVisible(), 'The selected provider offers Disconnect').toBe(true);
      await signout.click();
      const dialog = page.getByRole('alertdialog', { name: new RegExp(account.label) });
      if (account.provider !== 'codex') await expect(dialog).not.toContainText(/OpenAI|Codex/);
      await dialog.getByRole('button', { name: /^(Sign out|Disconnect)$/ }).click();
      await expect(row(page, account)).toContainText(/sign in|signed out|not connected/i);
      const state = await page.evaluate(() => window.multiProviderFixture.profiles);
      if (account.provider === 'codex') await expect(row(page, account)).toContainText('80%');
      expect(state).toEqual(profiles.map(p => p.id === account.id ? { ...p, connectionState: 'authentication_required' } : p));
      // OU-ACCT-014: Disconnect keeps history and removes nothing.
      const removals = await page.evaluate(() => window.multiProviderFixture.calls.filter(c => /removal|delete|archive/.test(c.command)));
      expect(removals).toEqual([]);
    });
  }

  test('A busy sign-in slot explains how to continue', async ({ page }) => {
    const account = { ...profiles[1]!, connectionState: 'authentication_required' as const };
    await installFixture(page, { profiles: [account] });
    await page.goto('/');
    await navigate(page, 'accounts');
    await row(page, account).click();
    await page.evaluate(() => {
      const core = window.__TAURI__!.core;
      const invoke = core.invoke;
      core.invoke = (command, args) => command === 'start_provider_cli_login'
        ? Promise.reject('provider_capacity_reached') : invoke(command, args);
    });
    await page.getByRole('button', { name: 'Sign in with Claude Code' }).click();
    const error = page.getByRole('alert').filter({ hasText: /sign.in/i });
    await expect(error).toBeVisible();
    expect(await error.innerText()).toMatch(/busy|in progress|already|another|running/i);
    expect(await error.innerText()).toMatch(/wait|finish|cancel|try again/i);
  });
});
