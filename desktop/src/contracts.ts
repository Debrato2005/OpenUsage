import { isTrayState, type TrayPreferences, type TrayState } from './tray-contract.ts';
import { isSurfacePreview, isSurfacesState, type PreviewState, type Surface, type SurfacePreview, type SurfacesState } from './surface-contract.ts';
import { modeFor, present } from './presentation.ts';
import { isCoverage, isReport, isWeatherView, type Report, type Coverage, type Change, type WeatherView } from './workbench/contract.ts';
import { allTools, providerConnectionFor, type LocalLogTool, type ProviderConnection } from './local-tools.ts';
export type { LocalLogTool } from './local-tools.ts';

export type MonitoringState = 'stopped' | 'running' | 'paused';
interface SavedAlertCommon {
  id: string; profileId: string; profileLabel: string;
  evidenceAtUtc: string; sourceKind: 'official_artifact' | 'test_fixture';
  deliveryState: 'recorded' | 'queued' | 'submitted' | 'failed' | 'suppressed' | 'uncertain' | 'covered';
}
export type SavedAlertEvent = (SavedAlertCommon & {
  kind: 'quota_reset' | 'quota_threshold'; thresholdPercent: 80 | 90 | 100 | null;
  evidenceRunId: string; limitId: string; windowRole: 'primary' | 'secondary'; windowDurationMins: number;
}) | (SavedAlertCommon & { kind: 'authentication_required' | 'collection_failure' });
export interface SavedAlertHistory { events: SavedAlertEvent[]; truncated: boolean }
export interface ResetNotificationPreferences {
  enabled: boolean; timeZone: string; quietEnabled: boolean; quietStart: string; quietEnd: string;
  profileOverrides: { profileId: string; enabled: boolean }[];
}
export interface ThresholdNotificationPreferences {
  enabled: boolean; profileOverrides: { profileId: string; enabled: boolean }[];
}
export interface NotificationPreferences {
  reset: ResetNotificationPreferences; usage: ThresholdNotificationPreferences;
  authentication: ThresholdNotificationPreferences; collectionFailure: ThresholdNotificationPreferences;
}
export interface ProfileMonitoringStatus {
  profileId: string; state: MonitoringState; eligible: boolean;
  issue: null | 'sign_in_required' | 'account_changed' | 'source_changed' | 'profile_unavailable' | 'unsupported' | 'storage_unavailable' | 'provider_error';
  nextReadInSeconds: number | null; readingActive: boolean;
  queue?: 'queued' | 'delayed' | null; intervalSeconds?: number;
}
export interface MonitoringStatus {
  state: MonitoringState; readingRevision: string; profiles: ProfileMonitoringStatus[];
}

export type Theme = 'system' | 'light' | 'dark';
export type StorageState = 'setup_required' | 'locked' | 'ready' | 'recovery_required';
export type KeyProtection = 'os_store' | 'key_file' | 'unavailable';
export type StorageIssue = 'key_store_unavailable' | 'missing_key' | 'missing_database' | 'invalid_key' | 'storage_unavailable' | 'workspace_in_use' | 'local_deletion_incomplete';
export interface Bootstrap {
  storage: StorageState;
  theme: Theme;
  schemaVersion: number | null;
  activeProfiles: number | null;
  monitoring: MonitoringState;
  provider: 'not_configured';
  keyProtection: KeyProtection;
  storageIssue: StorageIssue | null;
}

export type LeaderboardKind = 'join' | 'join_private' | 'reconnect' | 'sync' | 'leave' | 'recover_leave' | 'forget';
export const leaderboardIssues = ['unavailable','invalid_arguments','workspace_locked','busy','unsupported','stopped','unconfigured','consent_required','stale_operation','credential_unavailable','invalid_credential','already_joined','not_joined','save_failed','authorization_denied','authorization_expired','remote_unavailable','remote_refused','rate_limited','too_many_devices','incomplete_data','invalid_data','too_large','preview_expired','local_cleanup_failed','league_not_found','invite_unavailable','already_member','league_full','alias_taken','organizer_only','member_not_found','too_many_leagues'] as const;
export const privateSyncIssues = ['unavailable','invalid_arguments','workspace_locked','busy','stopped','unconfigured','unsupported','not_linked','already_linked','authorization_denied','authorization_expired','not_authorized','rate_limited','too_many_desktops','remote_unavailable','remote_refused','save_failed','too_large','invalid_data'] as const;
export type PrivateSyncIssue = typeof privateSyncIssues[number];
export interface PrivateSyncView {
  configured: boolean;
  state: 'not_linked' | 'linking' | 'linked' | 'paused';
  authorizing: { userCode: string; verificationUri: string; expiresInSeconds: number } | null;
  lastSyncAtMs: number | null;
  pending: boolean;
  retryAtMs: number | null;
  browsers: string[] | null;
  issue: PrivateSyncIssue | null;
  lastRefresh: { result: 'ran' | 'deferred'; atMs: number } | null;
  sharing: PrivateSyncSharing | null;
}
export interface PrivateSyncChoice { id: string; label: string; shared: boolean }
export interface PrivateSyncSharing { reviewed: boolean; accounts: PrivateSyncChoice[]; tools: PrivateSyncChoice[]; leagues: boolean }
export interface PrivateSyncLink { expiresAtMs: number; qrSvg: string | null }

export type LeaderboardIssue = typeof leaderboardIssues[number];
export type LeaderboardCredentials = 'removed' | 'not_present' | 'retained' | 'unavailable';
export type LeaderboardOutcome = { state: 'joined'; login: string } | { state: 'cancelled' } | { state: 'forgotten' }
  | { state: 'synced'; accepted: string }
  | { state: 'left'; login: string | null; credentials: LeaderboardCredentials }
  | { state: 'failed'; issue: LeaderboardIssue; remoteEffect: 'none' | 'confirmed' | 'unknown' };
export type LeaderboardOperation = { id: string; kind: LeaderboardKind } & (
  { phase: 'preparing' | 'dispatching' | 'settling' | 'cancelling' }
  | { phase: 'authorizing'; userCode: string; verificationUri: 'https://github.com/login/device'; expiresInSeconds: number }
  | { phase: 'preview'; body: string }
  | { phase: 'finished'; outcome: LeaderboardOutcome }
);
export interface LeaderboardView {
  configured: boolean;
  enrollment: 'not_checked' | 'not_joined' | 'pending' | 'joined' | 'invalid' | 'unavailable';
  login: string | null;
  busy: boolean;
  operation: LeaderboardOperation | null;
  statusIssue?: LeaderboardIssue;
}
export type LeaderboardPeriod = '7d' | '30d' | 'all';
export type LeaderboardMetric = 'tokens' | 'value';
export interface LeaderboardRank {
  title: 'Self-reported';
  period: LeaderboardPeriod;
  metric: LeaderboardMetric;
  /** Null for the public standings, which carry no snapshot time. */
  snapshotAt: string | null;
  /** Null for the public standings, which carry no participant count. */
  totalParticipants: string | null;
  entry: LeaderboardRow | null;
  /** The public top 100 when the page asked for it. Null means that the service gave no valid one. */
  board: LeaderboardRow[] | null;
  /** Counts of all eligible participants on the ranked metric, from the first to the last non-empty bin. Null means that the service gave no valid field. */
  field: LeaderboardFieldBin[] | null;
}
export type LeaderboardRow = { rank: string; login: string; totalTokens: string; estimatedValueMicros: string | null; activeDays: string; lastActive: string };
/** One bin `[low, high)` of the Rank Field chart, as decimal text. */
export type LeaderboardFieldBin = { low: string; high: string; count: string };

export interface BackupReceipt {
  fileName: string;
  directory: string;
}

export type ReadingExportFormat = 'csv' | 'json';
export interface ReadingExportReceipt {
  fileName: string;
  directory: string;
  format: ReadingExportFormat;
  profileCount: number;
  rowCount: number;
  identifiersIncluded: boolean;
  exportedAt: string;
}

export interface ApplicationExportReceipt {
  fileName: string;
  directory: string;
  format: 'json';
  schemaVersion: number;
  tableCount: number;
  recordCount: string;
  byteCount: string;
  exportedAt: string;
}

export type ProfileProvider =
  | 'codex'
  | 'claude'
  | 'gemini'
  | 'antigravity'
  | 'fixture_api'
  | 'fixture_device'
  | 'github-copilot'
  | 'kiro'
  | 'openrouter'
  | 'glm'
  | 'deepseek'
  | 'kimi'
  | 'minimax'
  | 'cline';
export type ProfileAuthMode = 'device_code' | 'browser' | 'status_line' | 'cli' | 'local_only' | 'api_key';

export type CapabilityEntry =
  | { state: 'available'; adapter: string; level: string; interface: string; accountScope: string; authentication: string; terms: string; version: string; platforms: string[]; fields: string[]; acceptance: string; mark: string | null }
  | { state: 'not_available' | 'unsupported'; reason: string; detail: string; evidence: string };
export interface AdapterManifest {
  id: string; contractVersion: number; provider: string; tool: string;
  level: 'official' | 'unofficial' | 'local_log'; metrics: string[]; signIn: string;
  hosts: string[]; folders: string[]; commands: string[]; fingerprints: string[];
  tolerances: Record<string, unknown>; schedule: string; intervalFloorMinutes: number | null;
  document?: string; termsReview?: { date: string; url: string; result: string }; defaultEnabled: boolean;
}
export interface CapabilityProviderRecord {
  id: string; name: string; quotaRoute: string; logSources: string[];
  adapters: AdapterManifest[];
  capabilities: { quota: CapabilityEntry; balance: CapabilityEntry; activity: CapabilityEntry; cost: CapabilityEntry; history: CapabilityEntry; signIn: CapabilityEntry };
}
export interface CapabilityRecord { schemaVersion: number; providers: CapabilityProviderRecord[]; }
export interface CapabilitiesState { record: CapabilityRecord; enabled: Record<string, boolean>; }
export interface ProfileBalanceRecord { profileId: string; observedAtUtc: string; entries: { kind: string; unit: string; amount: string; observedAtUtc: string }[]; }
export interface AdapterChangesRecord { changes: { observedAtUtc: string; kind: 'added_field' | 'changed_field' | 'missing_method'; fields: string[] }[]; }

export interface ProviderCliStatus {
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
}

export interface ProviderCliLoginResult {
  profileId: string;
  provider: ProfileProvider;
  started: boolean;
  launchedInTerminal: boolean;
  authUrl: string | null;
  message: string;
}

export interface ProviderCliCodeResult {
  profileId: string;
  accepted: boolean;
  message: string;
}

export interface ClaudeHookResult {
  profileId: string;
  hookInstalled: boolean;
  hookChained: boolean;
  hookBlockedReason: string | null;
}

export interface ProviderRefreshResult {
  profileId: string;
  provider: ProfileProvider;
  status: 'saved' | 'not_available' | 'no_capture' | 'auth_required';
  message: string;
  quota: SavedProfileQuota | null;
}

export interface CombinedAccount {
  provider: string;
  verifiedAccountId?: string;
  sources: string[];
  profileIds: string[];
  activityTokens?: string;
}

export interface LogAllocation {
  tool: string;
  profileId: string | null;
  totalTokens: string;
}

export interface AccountIdentitiesView {
  verifiedActivityTokens: string | null;
  combinedAccounts: CombinedAccount[];
  logAllocations: LogAllocation[];
}

export interface ProfileRecord {
  id: string;
  label: string;
  environment: 'native' | 'wsl';
  connectionState: 'connected' | 'authentication_required' | 'unauthorized' | 'offline' | 'unsupported' | 'error';
  archived: boolean;
  provider?: ProfileProvider;
  authMode?: ProfileAuthMode;
  possibleDuplicate?: boolean;
  returnedEmail?: string;
}

export interface ProfileView {
  profiles: ProfileRecord[];
  activeProfiles: number;
}

export type ProfileHistoryChoice = 'archive' | 'delete';
export interface ProfileRemovalPreview {
  approvalId: string;
  profileId: string;
  label: string;
  history: ProfileHistoryChoice;
}

export interface BackupList {
  backups: { fileName: string; fileBytes: string }[];
  truncated: boolean;
}

export interface BackupInspectionResult {
  fileName: string;
  archiveVersion: 1;
  manifestSchemaVersion: number;
  entryCount: number;
  totalBytes: string;
  entries: { name: string; bytes: string }[];
  databaseValidation: 'valid' | 'invalid' | 'unsupported';
  contentSummary: RestoreSummary | null;
  restoreAvailable: false;
}

export interface RestoreSummary {
  activeProfiles: number;
  archivedProfiles: string;
  accounts: string;
}

export interface RestorePreview {
  previewId: string;
  fileName: string;
  current: RestoreSummary;
  incoming: RestoreSummary;
  checkpoint: { id: string; fileBytes: string };
  restoreAvailable: true;
  projectNames?: boolean;
}

export interface RestoreReceipt {
  applied: true;
  restored: RestoreSummary;
  checkpoint: RestorePreview['checkpoint'];
  monitoring: 'stopped';
  authenticationRequired: true;
}

export interface RestoreCheckpointList {
  checkpoints: { id: string; fileBytes: string; modifiedAt: string | null }[];
  truncated: boolean;
}

export interface CheckpointRestorePreview extends Omit<RestorePreview, 'fileName'> {
  checkpointId: string;
}

interface ProviderExecutableMetadata {
  path: string;
  fileBytes: string;
  sha256: string;
  testedVersion: string;
  versionChecked: false;
  sourceVerified: boolean;
  sourceKind: 'official_artifact' | 'test_fixture' | 'unverified';
  sourceUrl: string | null;
}

export interface ProviderExecutableCandidate extends ProviderExecutableMetadata { candidateId: string }
export interface ProviderExecutableApproval extends ProviderExecutableMetadata { approvalId: string }
export interface ProviderConnectionDiagnostic {
  profileId: string;
  approvalId: string;
  providerVersion: string;
  authentication: 'authentication_required' | 'chatgpt' | 'unsupported';
  identityConfidence: 'unknown' | 'provisional';
  requiresOpenaiAuth: boolean;
  checkedAt: string | null;
  monitoring: MonitoringState;
  persisted: false;
  sourceKind: 'official_artifact' | 'test_fixture';
}

export interface ProviderLoginAttempt {
  profileId: string;
  attemptId: string;
  approvalId: string;
  sourceKind: ProviderConnectionDiagnostic['sourceKind'];
  monitoring: MonitoringState;
  applicationWaitLimitSeconds: 900;
}

export interface ProviderLoginPrompt {
  profileId: string;
  attemptId: string;
  verificationUrl: 'https://auth.openai.com/codex/device';
  userCode: string;
  sourceKind: ProviderConnectionDiagnostic['sourceKind'];
  applicationWaitLimitSeconds: 900;
}

export interface ProviderLoginDiagnostic extends Omit<ProviderConnectionDiagnostic, 'persisted' | 'authentication' | 'checkedAt'> {
  persisted: true;
  authentication: 'chatgpt';
  checkedAt: string;
}

export interface ProviderLoginCompletion {
  attemptId: string;
  diagnostic: ProviderLoginDiagnostic;
}

export interface ProviderExecutableDiscovery {
  candidates: { path: string; location: 'path' | 'standard' | 'npm_package' }[];
  truncated: boolean;
}

export interface ProfileRefreshStatus {
  profileId: string; retryAfterSeconds: number;
}

export interface ProfileReadingReference {
  profileId: string; bindingId: string; collectionRunId: string;
}
export interface CollectionReading {
  bindingId: string; collectionRunId: string; observedAtUtc: string;
}
export interface ProfileCollectionOutcome {
  requestId: string; profileId: string; approvalId: string;
  providerVersion: string; sourceKind: ProviderConnectionDiagnostic['sourceKind'];
  identityConfidence: 'provisional'; verifiedIdentityKey: null;
  monitoring: MonitoringState; accepted: boolean;
  quota: CollectionReading | null; activity: CollectionReading | null;
}

export interface ProfileQuotaRequest {
  profileId: string; requestId: string; approvalId: string;
  sourceKind: ProviderConnectionDiagnostic['sourceKind'];
  monitoring: MonitoringState; accepted: false;
}
export interface QuotaWindow {
  usedPercent: number; derivedRemainingPercent: number;
  windowDurationMins: number | null; resetsAtUnix: number | null; label: string;
}
export interface QuotaHistoryEntry {
  profileId: string; bindingId: string; collectionRunId: string; observedAtUtc: string;
  sourceKind: 'official_artifact' | 'test_fixture'; providerVersion: string;
  audit: ReadingAudit;
  limits: { limitId: string; limitName: string | null; primary: QuotaWindow | null; secondary: QuotaWindow | null }[];
}
export interface QuotaHistoryPage { profileId: string; entries: QuotaHistoryEntry[]; nextBeforeRunId: string | null }
export type PaceState = 'idle' | 'on_pace' | 'fast_burn' | 'not_available';
export interface WindowPace {
  evaluatedAtMs?: number;
  state: PaceState;
  evenPaceBp: number | null;
  rateBpPerHour: number | null;
  projectedUsedBp: number | null;
}
export interface SavedQuotaWindow extends QuotaWindow {
  resetState: 'expected' | 'due' | 'unconfirmed' | 'confirmed';
  pace?: WindowPace;
}
export interface RosterLayout {
  hidden: string[];
  order: string[];
  direction: 'left' | 'used';
}
export interface ResetCreditDetail {
  title: string | null; status: 'available' | 'redeeming' | 'redeemed' | 'unknown';
  grantedAtUnix: number; expiresAtUnix: number | null;
}
export interface ProfileQuotaSavedRead extends Omit<ProfileQuotaRequest, 'accepted'> {
  accepted: true; bindingId: string; collectionRunId: string;
  providerVersion: string; observedAtUtc: string;
  identityConfidence: 'provisional'; verifiedIdentityKey: null;
  availableResetCredits: string | null;
  resetCreditDetails: ResetCreditDetail[] | null;
  limits: { limitId: string; limitName: string | null; primary: QuotaWindow | null; secondary: QuotaWindow | null; reachedType: string | null; monthlyCreditLimit: string | null; spendControlReached: boolean | null }[];
}
export interface SavedProfileQuota extends Omit<ProfileQuotaSavedRead, 'requestId' | 'approvalId' | 'limits'> {
  coverage: 'unknown'; scope: 'account_quota_with_unknown_application_scope'; freshness: ActivityFreshness;
  audit: ReadingAudit;
  limits: (Omit<ProfileQuotaSavedRead['limits'][number], 'primary' | 'secondary'> & { primary: SavedQuotaWindow | null; secondary: SavedQuotaWindow | null })[];
}



export interface ProfileActivityRequest {
  profileId: string; requestId: string; approvalId: string;
  sourceKind: ProviderConnectionDiagnostic['sourceKind'];
  monitoring: MonitoringState; accepted: false;
}
export interface ProfileActivitySavedRead extends Omit<ProfileActivityRequest, 'accepted'> {
  accepted: true; collectionRunId: string; bindingId: string;
  providerVersion: string; observedAtUtc: string;
  identityConfidence: 'provisional'; verifiedIdentityKey: null;
  coverage: 'unknown'; scope: 'account_activity_with_unknown_application_scope';
  summary: { lifetimeTokens: string | null; peakDailyTokens: string | null; longestRunningTurnSec: string | null; currentStreakDays: string | null; longestStreakDays: string | null };
  dailyUsageBuckets: { startDate: string; tokens: string }[] | null;
}


export interface ProfileActivityAssociationReview {
  reviewId: string; profileId: string; approvalId: string; observedAtUtc: string;
  previous: { email: string; plan: string | null }; current: { email: string; plan: string | null };
  homeChanged: boolean; identityConfidence: 'provisional';
}

export type ActivityFreshness = 'unknown' | 'fresh' | 'stale';
export interface CombinedHeatmapEligibility { status: 'unavailable'; includedProfileIds: string[]; exclusions: { profileId: string; reason: 'not_connected' | 'activity_unavailable' | 'identity_unverified' }[] }
export type HeatmapMode = 'daily' | 'weekly' | 'cumulative';
export type ActivityView = 'individual' | 'verified' | 'profile_sum';
export interface ActivityDashboard {
  view: ActivityView; status: 'available' | 'unavailable'; mode: HeatmapMode;
  periodStart: string; periodEnd: string; sourceKind: 'official_artifact' | 'test_fixture' | 'unverified';
  observedAtUtc: string | null; scopeVerified: boolean; totalTokens: string | null;
  knownContributions: number; expectedContributions: number; scaleMaximum: string | null;
  members: { profileId: string; label: string; tokens: string | null; shareBasisPoints: number | null; knownDays: number;
    sourceKind: 'official_artifact' | 'test_fixture'; scope: string; observedAtUtc: string; bindingId: string; collectionRunId: string }[];
  exclusions: { profileId: string; reason: 'archived' | 'not_connected' | 'activity_unavailable' | 'truncated_history' | 'identity_unverified' | 'scope_unverified' | 'incompatible_scope' | 'duplicate_identity' }[];
  cells: (SavedProfileHeatmap['cells'][number] & { knownContributions: number; expectedContributions: number })[];
}
export interface SavedProfileHeatmap {
  profileId: string; bindingId: string; collectionRunId: string;
  sourceKind: ProviderConnectionDiagnostic['sourceKind']; scope: 'account_activity_with_unknown_application_scope';
  coverage: 'unknown'; observedAtUtc: string; mode: HeatmapMode;
  periodStart: string; periodEnd: string; scaleMaximum: string | null;
  cells: { startDate: string; endDate: string; tokens: string | null; level: number;
    knownDays: number; expectedDays: number; observedAtUtc: string | null; freshness: ActivityFreshness }[];
}
export interface SavedProfileActivity {
  profileId: string; bindingId: string; collectionRunId: string;
  providerVersion: string; sourceKind: ProviderConnectionDiagnostic['sourceKind']; observedAtUtc: string;
  identityConfidence: 'provisional'; verifiedIdentityKey: null; monitoring: MonitoringState; accepted: true;
  coverage: 'unknown'; scope: 'account_activity_with_unknown_application_scope'; freshness: ActivityFreshness; audit: ReadingAudit;
  summary: ProfileActivitySavedRead['summary']; dailyState: 'unavailable' | 'empty' | 'returned';
  dailyUsageBuckets: { date: string; tokens: string; observedAtUtc: string; freshness: ActivityFreshness;
    bindingId: string; collectionRunId: string; providerVersion: string; sourceKind: SavedProfileActivity['sourceKind']; audit: ReadingAudit }[];
  dailyTruncated: boolean;
  dailyChart: { maxTokens: string | null; bars: { date: string; heightBasisPoints: number }[] };
}

export type ReadingAudit =
  | { availability: 'complete'; readingStatus: 'official' | 'unofficial'; sourceLevel: 'official' | 'unofficial' }
  | { availability: 'legacy_gap' };

export type EvidenceMethod = 'activity' | 'quota';
export type ReadingEvidenceTarget = { profileId: string; runId: string; method: EvidenceMethod };
const evidenceLocations = ['activity_result', 'activity_summary', 'activity_daily_bucket', 'quota_result', 'quota_limit', 'quota_window', 'quota_individual_limit', 'quota_reset_credits', 'quota_credit_detail'] as const;
export type EvidenceLocation = (typeof evidenceLocations)[number];
const evidenceChecks = ['rpc_envelope', 'request_id', 'response_fields'] as const;
export interface ReadingEvidenceRecord {
  runId: string; method: EvidenceMethod;
  adapterId:
    | 'codex_app_server'
    | 'claude_status_line'
    | 'antigravity_cli'
    | 'key_api'
    | 'github_copilot_device'
    | 'kiro_cli'
    | 'openrouter_credits'
    | 'glm_quota'
    | 'deepseek_balance'
    | 'kimi_balance'
    | 'minimax_token_plan'
    | 'cline_pass';
  adapterRevision: number;
  sourceLevel: 'official' | 'unofficial'; readingStatus: 'official' | 'unofficial'; sourceKind: 'official_artifact' | 'test_fixture';
  providerVersion: string; observedAtUtc: string; projectionVersion: 1;
  redactedResponseHash: string; formatFingerprint: string;
  checkResults: { id: (typeof evidenceChecks)[number]; result: 'passed' }[];
  comparisonResult: 'not_performed'; unusedFields: { location: EvidenceLocation; fieldCount: number }[];
}
export type ProfileReadingEvidence =
  | { profileId: string; availability: 'complete'; record: ReadingEvidenceRecord }
  | { profileId: string; availability: 'legacy_gap'; runId: string; method: EvidenceMethod };

export interface ActivityHistoryEntry {
  profileId: string; bindingId: string; collectionRunId: string; observedAtUtc: string;
  sourceKind: 'official_artifact' | 'test_fixture'; providerVersion: string;
  audit: ReadingAudit;
  sourceScope: 'account_activity_with_unknown_application_scope'; coverage: 'unknown';
  summary: ProfileActivitySavedRead['summary']; dailyBucketsState: 'unavailable' | 'empty' | 'returned';
}
export interface ActivityHistoryPage { profileId: string; entries: ActivityHistoryEntry[]; nextBeforeRunId: string | null }

export interface SubscriptionInput {
  plan: string; tier: string | null; currency: string; price: string | null;
  intervalUnit: 'day' | 'week' | 'month' | 'year' | 'once' | null;
  intervalCount: number | null; startDate: string | null; renewalDate: string | null;
  endDate: string | null; cancellationDate: string | null; autoRenew: boolean | null;
}
export interface SubscriptionRecord extends SubscriptionInput {
  id: string; profileId: string; provider: 'openai'; amountMinor: string | null;
  currencyScale: number; archived: boolean; revision: string; source: 'user_confirmed';
  createdAtUtc: string; confirmedAtUtc: string; updatedAtUtc: string;
}
export interface SubscriptionsView {
  profileId: string; records: SubscriptionRecord[]; nextCursor: string | null;
  currencies: { code: string; scale: number }[];
}
function isSubscription(value: unknown): value is SubscriptionRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as SubscriptionRecord;
  const keys = ['plan','tier','currency','price','intervalUnit','intervalCount','startDate','renewalDate','endDate','cancellationDate','autoRenew','id','profileId','provider','amountMinor','currencyScale','archived','revision','source','createdAtUtc','confirmedAtUtc','updatedAtUtc'];
  if (Object.keys(v).length !== keys.length || !Object.keys(v).every(key => keys.includes(key))
    || !isUuid(v.id) || !isUuid(v.profileId) || !isUuid(v.revision) || v.provider !== 'openai' || v.source !== 'user_confirmed'
    || !quotaText(v.plan,100) || v.plan.trim().length === 0 || !(v.tier === null || quotaText(v.tier,100) && v.tier.trim().length > 0)
    || typeof v.currency !== 'string' || !/^[A-Z]{3}$/.test(v.currency) || !Number.isInteger(v.currencyScale) || v.currencyScale < 0 || v.currencyScale > 4
    || !isResetCreditCount(v.amountMinor) || typeof v.archived !== 'boolean' || !(v.autoRenew === null || typeof v.autoRenew === 'boolean')) return false;
  if (v.amountMinor === null) { if (v.price !== null) return false; }
  else {
    const digits = v.amountMinor.padStart(v.currencyScale + 1, '0');
    const expected = v.currencyScale ? digits.slice(0,-v.currencyScale) + '.' + digits.slice(-v.currencyScale) : digits;
    if (v.price !== expected) return false;
  }
  if (v.intervalUnit === null || v.intervalUnit === 'once') { if (v.intervalCount !== null) return false; }
  else if (!['day','week','month','year'].includes(v.intervalUnit) || !Number.isInteger(v.intervalCount) || Number(v.intervalCount) < 1 || Number(v.intervalCount) > 120) return false;
  if (![v.startDate,v.renewalDate,v.endDate,v.cancellationDate].every(date => date === null || isProviderDate(date))) return false;
  if (v.startDate && (v.endDate && v.startDate > v.endDate || v.renewalDate && v.startDate > v.renewalDate)) return false;
  return [v.createdAtUtc,v.confirmedAtUtc,v.updatedAtUtc].every(isUtcTimestamp)
    && v.createdAtUtc <= v.confirmedAtUtc && v.confirmedAtUtc <= v.updatedAtUtc;
}
function isSubscriptionsView(value: unknown): value is SubscriptionsView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as SubscriptionsView;
  if (Object.keys(v).length !== 4 || !isUuid(v.profileId) || !Array.isArray(v.records) || v.records.length > 50
    || !v.records.every(record => isSubscription(record) && record.profileId === v.profileId) || new Set(v.records.map(r => r.id)).size !== v.records.length
    || !(v.nextCursor === null || v.records.length === 50 && v.nextCursor === v.records.at(-1)?.id)
    || !Array.isArray(v.currencies) || v.currencies.length < 1 || v.currencies.length > 256) return false;
  const codes = new Set<string>();
  return v.currencies.every(c => {
    if (!c || typeof c !== 'object' || Object.keys(c).length !== 2 || typeof c.code !== 'string' || !/^[A-Z]{3}$/.test(c.code)
      || codes.has(c.code) || !Number.isInteger(c.scale) || c.scale < 0 || c.scale > 4) return false;
    codes.add(c.code); return true;
  }) && v.records.every(r => v.currencies.some(c => c.code === r.currency && c.scale === r.currencyScale));
}
export type LocalLogToolStatus = {
  failedTools: LocalLogTool[];
  tools: { tool: LocalLogTool; lastScanAtUtc: string | null; scanFailed: boolean; incomplete?: boolean }[];
};
function isLocalLogToolStatus(value: unknown): value is LocalLogToolStatus {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return exactKeys(v, ['failedTools', 'tools'])
    && Array.isArray(v.failedTools) && v.failedTools.every(t => allTools.includes(t as LocalLogTool))
    && Array.isArray(v.tools) && v.tools.every(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
      const t = item as Record<string, unknown>;
      return (exactKeys(item, ['tool', 'lastScanAtUtc', 'scanFailed'])
        || (exactKeys(t, ['tool', 'lastScanAtUtc', 'scanFailed', 'incomplete']) && typeof t.incomplete === 'boolean'))
        && allTools.includes(t.tool as LocalLogTool)
        && (t.lastScanAtUtc === null || isUtcTimestamp(t.lastScanAtUtc))
        && typeof t.scanFailed === 'boolean';
    });
}
export type LocalLogsView = {
  consentRequired: boolean;
  tools: { tool: LocalLogTool; detected: boolean; granted: boolean; replacement?: string }[];
  scan: { state: 'idle' | 'running' | 'failed' | 'unavailable'; lastScanAtUtc: string | null; failedTools?: LocalLogTool[] };
  connections?: { tool: LocalLogTool; connection: ProviderConnection }[];
};
function isLocalLogsView(value: unknown): value is LocalLogsView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const tools = v.tools;
  const scan = v.scan as Record<string, unknown> | null;
  if ((!exactKeys(v, ['consentRequired', 'tools', 'scan']) && !exactKeys(v, ['consentRequired', 'tools', 'scan', 'connections']))
    || typeof v.consentRequired !== 'boolean' || !Array.isArray(tools) || tools.length > allTools.length
    || !scan || typeof scan !== 'object'
    || !(exactKeys(scan, ['state', 'lastScanAtUtc']) || exactKeys(scan, ['state', 'lastScanAtUtc', 'failedTools']))
    || !['idle', 'running', 'failed', 'unavailable'].includes(scan.state as string)
    || !(scan.lastScanAtUtc === null || isUtcTimestamp(scan.lastScanAtUtc))
    || (Object.hasOwn(scan, 'failedTools') && (!Array.isArray(scan.failedTools) || !scan.failedTools.every(t => allTools.includes(t as LocalLogTool))))) return false;
  const seen = new Set<unknown>();
  if (!tools.every(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const t = item as Record<string, unknown>;
    const allowedKeys = Object.keys(t).every(k => ['tool', 'detected', 'granted', 'replacement', 'lastScanAtUtc', 'scanFailed'].includes(k));
    if (!allowedKeys || !allTools.includes(t.tool as LocalLogTool) || seen.has(t.tool)
      || typeof t.detected !== 'boolean' || typeof t.granted !== 'boolean'
      || (Object.hasOwn(t, 'replacement') && (typeof t.replacement !== 'string' || !/^[a-f0-9]{64}$/.test(t.replacement) || !t.detected || !t.granted))
      || (Object.hasOwn(t, 'lastScanAtUtc') && !(t.lastScanAtUtc === null || isUtcTimestamp(t.lastScanAtUtc)))
      || (Object.hasOwn(t, 'scanFailed') && typeof t.scanFailed !== 'boolean')) return false;
    seen.add(t.tool); return true;
  })) return false;
  if (!Object.hasOwn(v, 'connections')) return true;
  if (!Array.isArray(v.connections) || v.connections.length > allTools.length || v.consentRequired && v.connections.length > 0) return false;
  const suggested = new Set<LocalLogTool>();
  return v.connections.every(hint => {
    if (!exactKeys(hint, ['tool', 'connection']) || !localTool(hint.tool) || suggested.has(hint.tool)) return false;
    const connection = providerConnectionFor(hint.tool);
    if (connection === null || connection !== hint.connection
      || !tools.some(tool => tool.tool === hint.tool && tool.detected === true && tool.granted === true)) return false;
    suggested.add(hint.tool); return true;
  });
}
export type LocalUsagePeriod = 'hour' | 'day' | 'week' | 'month';
export type LocalUsageDays = 7 | 30 | 90 | 365;
// A fixed range ending today, or a custom range of at most 366 days that Rust checks again (OU-LOG-017).
export type LocalUsageRange = { days: LocalUsageDays } | { since: string; until: string };
export type MoneyAmount = { currency: string; micros: string };
export type ChannelCostSummary = {
  channel: 'direct' | 'subscription' | 'bedrock' | 'vertex' | null;
  equivalentApi: MoneyAmount[];
  estimatedCacheSavings: MoneyAmount | null;
  pricedTokens: string;
  unpricedTokens: string;
};
export type UsageCostSummary = {
  subscriptionPrice: MoneyAmount | null;
  reportedBalance: MoneyAmount | null;
  meteredUsage: MoneyAmount | null;
  combinedMicros: string | null;
  scannerEstimates: MoneyAmount[];
  priceTableDate: string | null;
  channels: ChannelCostSummary[];
};
export type LocalToolTotals = { tool: LocalLogTool; inputTokens: string | null; outputTokens: string | null; cacheWriteTokens: string | null; cacheReadTokens: string | null; reasoningTokens: string | null; inputCacheHitPercent?: string | null; cacheHitReason?: string | null; totalTokens: string; estimatedValueUsdMicros: string | null; estimateComplete: boolean; logsGone: boolean };
export type LocalSavedScope = { id: string; kind: 'combined' | 'grouped' | 'legacy' | 'unplaced'; tool: LocalLogTool | null; timeZone: string | null; folder: string | null; totalTokens: string | null };
export type LocalUsageView = {
  scope: string; scopes: LocalSavedScope[]; available: boolean; dated: boolean;
  startDate: string; endDate: string; timeZone: string; scannerVersions: string[];
  tools: LocalToolTotals[];
  inputCacheHitPercent?: string | null; cacheHitReason?: string | null;
  models: { tool: LocalLogTool; model: string; totalTokens: string | null; estimatedValueUsdMicros: string | null }[];
  buckets: { startDate: string; tool: LocalLogTool; totalTokens: string }[];
  differences: { date: string | null; tool: LocalLogTool; model: string | null; savedTotalTokens: string; newTotalTokens: string; scanAtUtc: string }[];
  activeDays: number | null; longestStreakDays: number | null; busiestDay: { date: string; totalTokens: string } | null;
  logAllocations?: LogAllocation[];
  cost?: UsageCostSummary;
  sessions: LocalSession[];
  projects: LocalProject[];
  // The range in UTC, and saved UTC hours for the hourly view. Only the tools in hourTools report hours (SC-021).
  startUtc: string | null; endUtc: string | null;
  hours: { startUtc: string; tool: LocalLogTool; totalTokens: string }[];
  hourTools: LocalLogTool[];
  tokenRates?: TokenRate[];
};
// Average tokens per minute with one decimal, or '<0.1'. A null tool means all tools together (SC-059).
export type TokenRate = { tool: LocalLogTool | null; startDate: string; endDate: string; coveredDays: number; days: number; total: string; input: string | null; cacheRead: string | null; cacheWrite: string | null; output: string | null };
// Keep only reported metadata. Missing activity times and reasoning remain null (SC-022).
export type LocalSession = { key: string; tool: LocalLogTool; project: string | null; startUtc: string | null; endUtc: string | null; totalTokens: string; reasoningTokens: string | null; estimatedValueUsdMicros: string | null };
export type LocalProject = { tool: LocalLogTool; project: string; sessions: number; totalTokens: string };
const localCount = (value: unknown): value is string => typeof value === 'string' && /^(0|[1-9]\d{0,38})$/.test(value)
  && (value.length < 39 || value <= '340282366920938463463374607431768211455');
const localTool = (value: unknown): value is LocalLogTool => allTools.includes(value as LocalLogTool);
const localModel = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9._:/@+-]{1,128}$/.test(value);
const exactKeys = (value: unknown, keys: string[]): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => key in (value as object));
const hasKeysWithin = (value: unknown, required: string[], optional: string[]): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  const allowed = new Set([...required, ...optional]);
  return required.every(key => key in obj) && Object.keys(obj).every(key => allowed.has(key));
};
const isMoneyAmount = (value: unknown): value is MoneyAmount =>
  exactKeys(value, ['currency', 'micros'])
  && typeof value.currency === 'string' && /^[A-Z]{3}$/.test(value.currency)
  && localCount(value.micros);
const costChannels = new Set(['direct', 'subscription', 'bedrock', 'vertex']);
const isChannelCost = (value: unknown): value is ChannelCostSummary =>
  exactKeys(value, ['channel', 'equivalentApi', 'estimatedCacheSavings', 'pricedTokens', 'unpricedTokens'])
  && (value.channel === null || (typeof value.channel === 'string' && costChannels.has(value.channel)))
  && Array.isArray(value.equivalentApi) && value.equivalentApi.every(isMoneyAmount)
  && (value.estimatedCacheSavings === null || isMoneyAmount(value.estimatedCacheSavings))
  && localCount(value.pricedTokens) && localCount(value.unpricedTokens);
const isUsageCostSummary = (value: unknown): value is UsageCostSummary =>
  exactKeys(value, ['subscriptionPrice', 'reportedBalance', 'meteredUsage', 'combinedMicros', 'scannerEstimates', 'priceTableDate', 'channels'])
  && (value.subscriptionPrice === null || isMoneyAmount(value.subscriptionPrice))
  && (value.reportedBalance === null || isMoneyAmount(value.reportedBalance))
  && (value.meteredUsage === null || isMoneyAmount(value.meteredUsage))
  && value.combinedMicros === null
  && Array.isArray(value.scannerEstimates) && value.scannerEstimates.every(isMoneyAmount)
  && (value.priceTableDate === null || isProviderDate(value.priceTableDate))
  && Array.isArray(value.channels) && value.channels.every(isChannelCost);
const localProject = (value: unknown): value is string => typeof value === 'string' && value.length >= 1 && value.length <= 600 && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
const isLocalSession = (s: unknown) => exactKeys(s, ['key', 'tool', 'project', 'startUtc', 'endUtc', 'totalTokens', 'reasoningTokens', 'estimatedValueUsdMicros'])
  && typeof s.key === 'string' && /^[A-Za-z0-9_./:-]{1,256}$/.test(s.key) && localTool(s.tool) && (s.project === null || localProject(s.project))
  && (s.endUtc === null || isUtcTimestamp(s.endUtc)) && (s.startUtc === null || (isUtcTimestamp(s.startUtc) && (s.endUtc === null || (s.startUtc as string) <= (s.endUtc as string))))
  && localCount(s.totalTokens) && (s.reasoningTokens === null || (localCount(s.reasoningTokens) && BigInt(s.reasoningTokens) <= BigInt(s.totalTokens)))
  && (s.estimatedValueUsdMicros === null || localCount(s.estimatedValueUsdMicros));
const isLocalProject = (p: unknown) => exactKeys(p, ['tool', 'project', 'sessions', 'totalTokens']) && localTool(p.tool) && localProject(p.project)
  && Number.isInteger(p.sessions) && (p.sessions as number) >= 1 && localCount(p.totalTokens);
const nullableLocalCount = (value: unknown) => value === null || localCount(value);
// Projects (OU-PROJ-001 to OU-PROJ-004, SC-060). Counts arrive as decimal text, and null means not known.
export type ProjectSwitch = { tool: LocalLogTool; available: boolean; on: boolean; saved: boolean };
export type ProjectRange = { since: string; until: string; scope?: string; tool?: LocalLogTool };
export type ProjectRow = { id: string | null; alias: string; tools: LocalLogTool[]; sessions: number | null; tokens: string; sharePercent: string; estimatedValueUsdMicros: string | null; estimateComplete: boolean; changeTokens: string | null; changePercent: string | null };
export type ProjectsReport = { startDate: string; endDate: string; timeZone: string; projects: ProjectRow[] };
export type LinkedProject = { id: string; alias: string; tools: LocalLogTool[] };
export type ProjectPart = { name: string | null; tokens: string };
export type ProjectDetail = { row: ProjectRow; inputTokens: string | null; outputTokens: string | null; cacheWriteTokens: string | null; cacheReadTokens: string | null;
  tools: ProjectPart[]; models: ProjectPart[]; sessions: { tool: LocalLogTool; startDate: string; endDate: string; tokens: string | null }[]; days: { startDate: string; endDate: string; tokens: string }[]; linked: LinkedProject[]; others: LinkedProject[] };
const projectId = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const projectTools = (value: unknown) => Array.isArray(value) && value.length <= allTools.length && value.every(localTool);
const every = <T>(value: unknown, valid: (item: unknown) => item is T): value is T[] => Array.isArray(value) && value.every(valid);
const isProjectSwitch = (value: unknown): value is ProjectSwitch => exactKeys(value, ['tool', 'available', 'on', 'saved']) && localTool(value.tool)
  && typeof value.available === 'boolean' && typeof value.on === 'boolean' && typeof value.saved === 'boolean';
const isProjectRow = (value: unknown): value is ProjectRow => exactKeys(value, ['id', 'alias', 'tools', 'sessions', 'tokens', 'sharePercent', 'estimatedValueUsdMicros', 'estimateComplete', 'changeTokens', 'changePercent'])
  && (value.id === null || projectId(value.id)) && localProject(value.alias) && projectTools(value.tools)
  && (value.sessions === null || Number.isInteger(value.sessions) && (value.sessions as number) >= 0) && localCount(value.tokens)
  && typeof value.sharePercent === 'string' && /^(?:<0\.1|\d{1,3}\.\d)$/.test(value.sharePercent) && nullableLocalCount(value.estimatedValueUsdMicros) && typeof value.estimateComplete === 'boolean'
  && (value.changeTokens === null || typeof value.changeTokens === 'string' && localCount(value.changeTokens.replace(/^-/, '')))
  && (value.changePercent === null || typeof value.changePercent === 'string' && /^-?\d+\.\d$/.test(value.changePercent));
const isLinkedProject = (value: unknown): value is LinkedProject => exactKeys(value, ['id', 'alias', 'tools']) && projectId(value.id) && localProject(value.alias) && projectTools(value.tools);
const isProjectPart = (value: unknown): value is ProjectPart => exactKeys(value, ['name', 'tokens']) && (value.name === null || typeof value.name === 'string') && localCount(value.tokens);
const isProjectsReport = (value: unknown): value is ProjectsReport => exactKeys(value, ['startDate', 'endDate', 'timeZone', 'projects'])
  && isProviderDate(value.startDate) && isProviderDate(value.endDate) && typeof value.timeZone === 'string' && every(value.projects, isProjectRow);
const isProjectDetail = (value: unknown): value is ProjectDetail => exactKeys(value, ['row', 'inputTokens', 'outputTokens', 'cacheWriteTokens', 'cacheReadTokens', 'tools', 'models', 'sessions', 'days', 'linked', 'others'])
  && isProjectRow(value.row) && [value.inputTokens, value.outputTokens, value.cacheWriteTokens, value.cacheReadTokens].every(nullableLocalCount)
  && every(value.tools, isProjectPart) && every(value.models, isProjectPart) && every(value.linked, isLinkedProject) && every(value.others, isLinkedProject)
  && Array.isArray(value.sessions) && value.sessions.every(s => exactKeys(s, ['tool', 'startDate', 'endDate', 'tokens']) && localTool(s.tool) && isProviderDate(s.startDate) && isProviderDate(s.endDate) && nullableLocalCount(s.tokens))
  && Array.isArray(value.days) && value.days.every(d => exactKeys(d, ['startDate', 'endDate', 'tokens']) && isProviderDate(d.startDate) && isProviderDate(d.endDate) && localCount(d.tokens));
function isLocalSavedScope(s: unknown): s is LocalSavedScope {
  if (!exactKeys(s, ['id', 'kind', 'tool', 'timeZone', 'folder', 'totalTokens']) || typeof s.id !== 'string' || !nullableLocalCount(s.totalTokens)) return false;
  if (s.kind === 'combined') return s.id === 'combined' && s.tool === null && s.timeZone === null && s.folder === null && s.totalTokens === null;
  if (!localTool(s.tool)) return false;
  if (s.kind === 'unplaced') return s.id === `unplaced:${s.tool}` && s.timeZone === null && s.folder === null;
  if (typeof s.timeZone !== 'string' || !/^[A-Za-z0-9_+./-]{1,128}$/.test(s.timeZone)) return false;
  if (s.kind === 'grouped') return s.id === `grouped:${s.tool}` && s.folder === null;
  return s.kind === 'legacy' && /^legacy:[0-9a-f-]{36}$/.test(s.id) && typeof s.folder === 'string' && s.folder.length <= 4096 && !/[\u0000-\u001f\u007f-\u009f]/.test(s.folder);
}
function localScannerVersion(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128 || /[^0-9A-Za-z.-]/.test(value)) return false;
  // Match grouped storage and keep every legacy spelling. Shared cases cover both boundaries.
  if (value.length <= 32 && !/[^0-9.]/.test(value)) return true;
  const separator = value.indexOf('-');
  if (separator < 0) return false;
  const numeric = (part: string) => /^(0|[1-9][0-9]*)$/.test(part);
  const core = value.slice(0, separator).split('.');
  return core.length === 3 && core.every(numeric)
    && value.slice(separator + 1).split('.').every(part => part.length > 0
      && (!/^[0-9]+$/.test(part) || numeric(part)));
}
function validCacheRate(t: Pick<LocalToolTotals, 'inputCacheHitPercent' | 'cacheHitReason'>) {
  return (!('inputCacheHitPercent' in t) || t.inputCacheHitPercent === null || (typeof t.inputCacheHitPercent === 'string' && /^(?:100(?:\.0{1,2})?|(?:0|[1-9]\d?)(?:\.\d{1,2})?)$/.test(t.inputCacheHitPercent)))
    && (!('cacheHitReason' in t) || t.cacheHitReason === null || (typeof t.cacheHitReason === 'string' && t.cacheHitReason.length > 0 && t.cacheHitReason.length <= 128));
}

const rateText = (value: unknown) => typeof value === 'string' && /^(?:<0\.1|(?:0|[1-9]\d{0,38})\.\d)$/.test(value);
const isTokenRate = (value: unknown): value is TokenRate =>
  exactKeys(value, ['tool', 'startDate', 'endDate', 'coveredDays', 'days', 'total', 'input', 'cacheRead', 'cacheWrite', 'output'])
  && (value.tool === null || localTool(value.tool))
  && isProviderDate(value.startDate) && isProviderDate(value.endDate) && value.startDate <= value.endDate
  && Number.isInteger(value.days) && Number.isInteger(value.coveredDays) && (value.coveredDays as number) >= 0
  && (value.coveredDays as number) <= (value.days as number) && (value.days as number) <= 366
  && rateText(value.total) && [value.input, value.cacheRead, value.cacheWrite, value.output].every(part => part === null || rateText(part));

function isLocalUsageView(value: unknown): value is LocalUsageView {
  const keys = ['scope', 'scopes', 'available', 'dated', 'startDate', 'endDate', 'timeZone', 'scannerVersions', 'tools', 'models', 'buckets', 'differences', 'activeDays', 'longestStreakDays', 'busiestDay', 'sessions', 'projects', 'startUtc', 'endUtc', 'hours', 'hourTools'];
  if (!hasKeysWithin(value, keys, ['logAllocations', 'cost', 'inputCacheHitPercent', 'cacheHitReason', 'tokenRates'])) return false;
  if ('tokenRates' in value && !(Array.isArray(value.tokenRates) && value.tokenRates.length <= allTools.length + 1 && value.tokenRates.every(isTokenRate))) return false;
  if ('logAllocations' in value && !validAllocations(value.logAllocations)) return false;
  if ('cost' in value && !isUsageCostSummary(value.cost)) return false;
  const v = value as LocalUsageView;
  if (!validCacheRate(v)) return false;
  if (typeof v.scope !== 'string' || typeof v.available !== 'boolean' || typeof v.dated !== 'boolean'
    || !Array.isArray(v.scopes) || v.scopes.length > 1200 || !v.scopes.every(isLocalSavedScope)
    || new Set(v.scopes.map(s => s.id)).size !== v.scopes.length || !v.scopes.some(s => s.id === v.scope)
    || (v.scope.startsWith('unplaced:') === v.dated)) return false;
  if ((!v.available || !v.dated) && ((Array.isArray(v.buckets) && v.buckets.length) || (Array.isArray(v.hours) && v.hours.length) || v.activeDays !== null || v.longestStreakDays !== null || v.busiestDay !== null)) return false;
  const wholeHour = (s: unknown) => isUtcTimestamp(s) && s.endsWith(':00:00.000Z');
  if (!(v.startUtc === null ? v.endUtc === null : isUtcTimestamp(v.startUtc) && isUtcTimestamp(v.endUtc) && v.startUtc < v.endUtc)
    || !Array.isArray(v.hourTools) || v.hourTools.length > allTools.length || !v.hourTools.every(localTool)
    || !Array.isArray(v.hours) || v.hours.length > 24 * 8 * allTools.length
    || !v.hours.every(h => exactKeys(h, ['startUtc', 'tool', 'totalTokens']) && wholeHour(h.startUtc) && v.hourTools.includes(h.tool as LocalLogTool) && localCount(h.totalTokens)
      && v.startUtc !== null && v.endUtc !== null && (h.startUtc as string) >= v.startUtc && (h.startUtc as string) < v.endUtc)) return false;
  if (!Array.isArray(v.sessions) || v.sessions.length > 100 || !v.sessions.every(isLocalSession)
    || !Array.isArray(v.projects) || v.projects.length > 200_000 || !v.projects.every(isLocalProject)) return false;
  if (v.activeDays === null ? v.longestStreakDays !== null || v.busiestDay !== null :
    !Number.isInteger(v.activeDays) || v.activeDays < 0 || v.activeDays > 366 || !Number.isInteger(v.longestStreakDays)
      || v.longestStreakDays === null || v.longestStreakDays < 0 || v.longestStreakDays > v.activeDays
      || !(v.busiestDay === null ? v.activeDays === 0 : exactKeys(v.busiestDay, ['date', 'totalTokens']) && isProviderDate(v.busiestDay.date)
        && v.busiestDay.date >= v.startDate && v.busiestDay.date <= v.endDate && localCount(v.busiestDay.totalTokens) && BigInt(v.busiestDay.totalTokens) > 0n)) return false;
  if (!isProviderDate(v.startDate) || !isProviderDate(v.endDate) || v.startDate > v.endDate || typeof v.timeZone !== 'string' || !/^[A-Za-z0-9_+./-]{1,128}$/.test(v.timeZone)
    || !Array.isArray(v.scannerVersions) || v.scannerVersions.length > 16 || !v.scannerVersions.every(localScannerVersion)
    || !Array.isArray(v.tools) || !Array.isArray(v.models) || !Array.isArray(v.buckets) || !Array.isArray(v.differences)
    || v.tools.length > allTools.length || v.models.length > 10_000 || v.buckets.length > 2 * 366 * allTools.length || v.differences.length > 100_000) return false;
  const tools = new Set<string>();
  const toolKeys = ['tool', 'inputTokens', 'outputTokens', 'cacheWriteTokens', 'cacheReadTokens', 'reasoningTokens', 'totalTokens', 'estimatedValueUsdMicros', 'estimateComplete', 'logsGone'];
  const toolsValid = v.tools.every(t => hasKeysWithin(t, toolKeys, ['inputCacheHitPercent', 'cacheHitReason'])
    && localTool(t.tool) && !tools.has(t.tool) && tools.add(t.tool) !== undefined
    && validCacheRate(t)
    && localCount(t.totalTokens) && [t.inputTokens, t.outputTokens, t.cacheWriteTokens, t.cacheReadTokens, t.reasoningTokens].every(nullableLocalCount)
    && [t.inputTokens, t.outputTokens, t.cacheWriteTokens, t.cacheReadTokens].reduce<bigint>((sum, n) => sum + (n === null ? 0n : BigInt(n)), 0n) <= BigInt(t.totalTokens)
    && (t.reasoningTokens === null || BigInt(t.reasoningTokens) <= (t.outputTokens === null ? BigInt(t.totalTokens) - [t.inputTokens, t.cacheWriteTokens, t.cacheReadTokens].reduce<bigint>((sum, n) => sum + (n === null ? 0n : BigInt(n)), 0n) : BigInt(t.outputTokens)))
    && (t.estimatedValueUsdMicros === null || localCount(t.estimatedValueUsdMicros)) && typeof t.estimateComplete === 'boolean' && typeof t.logsGone === 'boolean'
    && !(t.estimateComplete && t.estimatedValueUsdMicros === null));
  return toolsValid
    && v.models.every(m => exactKeys(m, ['tool', 'model', 'totalTokens', 'estimatedValueUsdMicros']) && tools.has(m.tool) && localModel(m.model) && nullableLocalCount(m.totalTokens) && (m.estimatedValueUsdMicros === null || localCount(m.estimatedValueUsdMicros)))
    && v.buckets.every(b => exactKeys(b, ['startDate', 'tool', 'totalTokens']) && isProviderDate(b.startDate) && b.startDate <= v.endDate && tools.has(b.tool) && localCount(b.totalTokens))
    && v.differences.every(d => exactKeys(d, ['date', 'tool', 'model', 'savedTotalTokens', 'newTotalTokens', 'scanAtUtc']) && (d.date === null || isProviderDate(d.date)) && localTool(d.tool) && (d.model === null || localModel(d.model))
      && localCount(d.savedTotalTokens) && localCount(d.newTotalTokens) && BigInt(d.newTotalTokens) < BigInt(d.savedTotalTokens) && isUtcTimestamp(d.scanAtUtc));
}
export type ShareKind = 'fingerprint' | 'wrapped' | 'heatmap' | 'badge';
export type ShareRange = 'year' | '7d' | '30d' | '90d' | 'month';
export type ShareLayout = 'portrait';
export type ShareStyle = 'orbit' | 'signal' | 'grid';
export type SharePalette = 'original' | 'cool' | 'warm';
type ShareRequest = {
  kind: ShareKind; branding: boolean; scope?: string; range?: ShareRange;
  layout?: ShareLayout; style?: ShareStyle; palette?: SharePalette; showTokens?: boolean; showStreak?: boolean;
};
export type ShareComponent = 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens' | 'reasoningTokens';
export type ShareDetails = {
  range: ShareRange; startDate: string; endDate: string; timeZone: string;
  totalTokens: string | null; estimatedValueUsdMicros: string | null; estimatedValueDisplay: string | null;
  estimateComplete: boolean; activeDays: number | null; savedDays: number; missingDays: number;
  missingComponents: ShareComponent[]; logsGone: boolean;
  pricingBasis: 'Stored scanner estimates at public API prices';
  sourceScope: 'Accepted local history on this device' | 'Selected accepted local history';
};
export type ShareImage = { svg: string; width: number; height: number; summary: string; details: ShareDetails | null; previewFingerprint?: string };
export type ShareReceipt = { fileName: string; directory: string; format: 'svg' | 'png'; byteCount: string };
export const shareSizes: Record<Exclude<ShareKind, 'badge'>, [number, number]> = { fingerprint: [960, 960], wrapped: [1200, 630], heatmap: [1000, 230] };
function isShareDetails(value: unknown, range: ShareRange): value is ShareDetails {
  if (!exactKeys(value, ['range', 'startDate', 'endDate', 'timeZone', 'totalTokens', 'estimatedValueUsdMicros', 'estimatedValueDisplay', 'estimateComplete', 'activeDays', 'savedDays', 'missingDays', 'missingComponents', 'logsGone', 'pricingBasis', 'sourceScope'])) return false;
  const v = value as ShareDetails;
  const components: ShareComponent[] = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens'];
  return v.range === range && isProviderDate(v.startDate) && isProviderDate(v.endDate) && v.startDate <= v.endDate
    && typeof v.timeZone === 'string' && /^[A-Za-z0-9_+./-]{1,128}$/.test(v.timeZone)
    && nullableLocalCount(v.totalTokens) && nullableLocalCount(v.estimatedValueUsdMicros)
    && (v.estimatedValueUsdMicros === null ? v.estimatedValueDisplay === null && !v.estimateComplete : typeof v.estimatedValueDisplay === 'string' && /^\$[\d,]+\.\d{2}$/.test(v.estimatedValueDisplay) && v.estimatedValueDisplay.length <= 64)
    && typeof v.estimateComplete === 'boolean' && Number.isInteger(v.savedDays) && v.savedDays >= 0 && Number.isInteger(v.missingDays) && v.missingDays >= 0
    && (range === 'month' ? v.savedDays + v.missingDays > 0 && v.savedDays + v.missingDays <= 31 : v.savedDays + v.missingDays === (range === 'year' ? 365 : range === '7d' ? 7 : range === '90d' ? 90 : 30))
    && (v.savedDays === 0 ? v.activeDays === null : Number.isInteger(v.activeDays) && v.activeDays !== null && v.activeDays >= 0 && v.activeDays <= v.savedDays)
    && (v.totalTokens !== null || v.estimatedValueUsdMicros === null && v.activeDays === null && v.savedDays === 0)
    && Array.isArray(v.missingComponents) && v.missingComponents.length <= components.length && new Set(v.missingComponents).size === v.missingComponents.length && v.missingComponents.every(c => components.includes(c))
    && typeof v.logsGone === 'boolean' && v.pricingBasis === 'Stored scanner estimates at public API prices'
    && ['Accepted local history on this device', 'Selected accepted local history'].includes(v.sourceScope);
}
function isShareImage(value: unknown, kind: ShareKind | undefined, range: ShareRange = 'year', layout?: ShareLayout): value is ShareImage {
  if (!kind || layout && kind !== 'wrapped') return false;
  const v = value as ShareImage | null | undefined;
  const fields = ['svg', 'width', 'height', 'summary', 'details'];
  if (v && Object.hasOwn(v, 'previewFingerprint')) fields.push('previewFingerprint');
  if (!exactKeys(value, fields) || !v) return false;
  const fingerprint = v.previewFingerprint;
  if (fingerprint !== undefined && (kind !== 'wrapped' || typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint))) return false;
  if (layout === 'portrait' && !fingerprint) return false;
  // Rust builds the SVG. The renderer shows it only as an image, which runs no script.
  return typeof v.svg === 'string' && v.svg.length <= 2_000_000 && v.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"') && v.svg.endsWith('</svg>')
    && !/<script|<foreignObject|href=|url\(/i.test(v.svg)
    // A badge sets its width from its text.
    && (kind === 'badge' ? Number.isInteger(v.width) && v.width >= 60 && v.width <= 800 && v.height === 20 : layout === 'portrait' ? v.width === 540 && v.height === 960 : v.width === shareSizes[kind][0] && v.height === shareSizes[kind][1])
    && typeof v.summary === 'string' && v.summary.length > 0 && v.summary.length <= 500
    && (kind === 'wrapped' ? isShareDetails(v.details, range) : v.details === null);
}
function isShareReceipt(value: unknown, format: unknown, kind: unknown): value is ShareReceipt {
  if (!exactKeys(value, ['fileName', 'directory', 'format', 'byteCount'])) return false;
  const v = value as ShareReceipt;
  return v.format === format && typeof v.fileName === 'string' && new RegExp(`^openusage-${kind}-[A-Za-z0-9_-]{16,64}\\.${format}$`).test(v.fileName)
    && typeof v.directory === 'string' && v.directory.length > 0 && v.directory.length <= 4096 && localCount(v.byteCount);
}
function isSubscriptionDeletion(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 3 && v.deleted === true && isUuid(v.subscriptionId) && isUuid(v.profileId);
}

export type AgentState = 'working' | 'awaiting_approval' | 'idle' | 'finished' | 'unknown';
export type AgentSession = { id: string; state: AgentState; requests: number; toolCalls: number; failures: number; agents: { id: string; state: AgentState; toolCalls: number; failures: number }[] };
export type AgentActivity = { enabled: boolean; sessions: AgentSession[] };
export type AgentSettingsChange = { file: string; command: string; hooks: { event: string; matcher: string | null }[] };
const agentStates = new Set(['working', 'awaiting_approval', 'idle', 'finished', 'unknown']);
const wholeCount = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
const isAgentWork = (value: Record<string, unknown>) => typeof value.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value.id)
  && typeof value.state === 'string' && agentStates.has(value.state) && wholeCount(value.toolCalls) && wholeCount(value.failures);
const isAgentActivity = (value: unknown): value is AgentActivity => exactKeys(value, ['enabled', 'sessions'])
  && typeof value.enabled === 'boolean' && Array.isArray(value.sessions) && (value.enabled || value.sessions.length === 0)
  && value.sessions.every(s => exactKeys(s, ['id', 'state', 'requests', 'toolCalls', 'failures', 'agents']) && isAgentWork(s) && wholeCount(s.requests)
    && Array.isArray(s.agents) && s.agents.every(a => exactKeys(a, ['id', 'state', 'toolCalls', 'failures']) && isAgentWork(a)));
const isAgentSettingsChange = (value: unknown): value is AgentSettingsChange => exactKeys(value, ['file', 'command', 'hooks'])
  && typeof value.file === 'string' && value.file.length > 0 && typeof value.command === 'string' && value.command.length > 0
  && Array.isArray(value.hooks) && value.hooks.length > 0
  && value.hooks.every(h => exactKeys(h, ['event', 'matcher']) && typeof h.event === 'string' && (h.matcher === null || typeof h.matcher === 'string'));

export const sharingServices = ['rank', 'public_profile', 'private_sync', 'leagues', 'weather'] as const;
export type SharingId = typeof sharingServices[number];
/** `enabled` is null when Rust could not read the state. */
export type SharingService = { id: SharingId; enabled: boolean | null; destination: string; lastSentAtMs: number | null };
export type SharingOverview = { services: SharingService[] };
export type PublicProfileDay = { date: string; totalTokens: string };
/** `days` holds the saved dates of the 30 days that end on `windowEnd`. A date without a record is absent. */
export type PublicProfilePreview = { login: string; totalTokens: string; estimatedValueMicros: string | null; activeDays: string; lastActive: string }
  & ({ windowEnd: string; days: PublicProfileDay[] } | { windowEnd?: never; days?: never });
export type PublicProfile = { joined: boolean; public: boolean; login: string | null; url: string | null; preview: PublicProfilePreview | null };
export const mcpFields = ['status', 'quota_windows', 'observation_times', 'source_states', 'budget_thresholds'] as const;
export type McpField = typeof mcpFields[number];
export type McpAccount = { profileId: string; handle: string; budgetWarnPercent: number | null };
export type McpSettings = { enabled: boolean; accounts: McpAccount[]; fields: McpField[] };
export type UsageExportFormat = 'csv' | 'json';
export type UsageExportPreview = { preview: true; fileName: string; directory: string; format: UsageExportFormat; period: { since: string | null; until: string | null }; fields: string[]; fileExists: boolean; rowCount: number;
  redactions: { projectNamesIncluded: false; pathsIncluded: false; secretsIncluded: false }; unencryptedWarning: true };
export type UsageExportReceipt = { fileName: string; directory: string; format: UsageExportFormat; rowCount: number; exportedAt: string };
type UsageExportChoice = { format: UsageExportFormat; since: string; until: string };

interface Commands {
  load_agent_activity: { args: undefined; result: AgentActivity };
  preview_agent_activity: { args: undefined; result: AgentSettingsChange };
  set_agent_activity: { args: { enabled: boolean; confirmed: true }; result: AgentActivity };
  load_provider_status: { args: { profileId: string }; result: ProviderCliStatus };
  start_provider_cli_login: { args: { profileId: string; mode?: 'browser' | 'no_browser'; confirmed: true }; result: ProviderCliLoginResult };
  submit_provider_cli_code: { args: { profileId: string; code: string }; result: ProviderCliCodeResult };
  cancel_provider_cli_login: { args: { profileId: string }; result: { cancelled: boolean } };
  refresh_provider_quota: { args: { profileId: string }; result: ProviderRefreshResult };
  install_claude_statusline_hook: { args: { profileId: string; confirmed: true; scope?: 'default' | 'isolated' }; result: ClaudeHookResult };
  uninstall_claude_statusline_hook: { args: { profileId: string }; result: ClaudeHookResult };
  load_workbench: { args: { profileId: string; from: number; to: number; minutes: number }; result: Report };
  exchange_weather: { args: undefined; result: WeatherView };
  change_workbench: { args: { profileId: string; action: Change }; result: null };
  subscription_coverage: { args: { first: string; second: string; from: number; to: number }; result: Coverage };
  load_profile_reading_evidence: { args: ReadingEvidenceTarget; result: ProfileReadingEvidence | null };
  load_leaderboard: { args: undefined; result: LeaderboardView };
  load_leaderboard_rank: { args: { period: LeaderboardPeriod; metric: LeaderboardMetric; board?: true }; result: LeaderboardRank };
  refresh_leaderboard: { args: undefined; result: LeaderboardView };
  confirm_leaderboard_sync: { args: { operationId: string; confirmed: true }; result: LeaderboardView };
  begin_leaderboard: { args: { kind: LeaderboardKind; days?: number; confirmed: true }; result: LeaderboardView };
  cancel_leaderboard: { args: { operationId: string }; result: LeaderboardView };
  open_leaderboard_login_page: { args: { operationId: string }; result: null };
  league_request: { args: LeagueArgs; result: unknown };
  load_private_sync: { args: undefined; result: PrivateSyncView };
  begin_private_sync_link: { args: undefined; result: PrivateSyncView };
  cancel_private_sync_link: { args: undefined; result: PrivateSyncView };
  open_private_sync_login_page: { args: undefined; result: null };
  open_repository_page: { args: undefined; result: null };
  sync_private_now: { args: undefined; result: PrivateSyncView };
  set_private_sync_paused: { args: { paused: boolean }; result: PrivateSyncView };
  set_private_sync_sharing: { args: { hiddenAccounts: string[]; hiddenTools: string[]; hideLeagues: boolean }; result: PrivateSyncView };
  load_private_sync_browsers: { args: undefined; result: PrivateSyncView };
  revoke_private_sync_browser: { args: { browserId: string }; result: PrivateSyncView };
  unlink_private_sync: { args: { confirmed: true }; result: PrivateSyncView };
  show_private_sync_qr: { args: undefined; result: PrivateSyncLink };
  copy_private_sync_link: { args: undefined; result: PrivateSyncLink };
  load_sharing_overview: { args: undefined; result: SharingOverview };
  stop_all_sharing: { args: { confirmed: true }; result: SharingOverview & { stopped: boolean } };
  load_public_profile: { args: undefined; result: PublicProfile };
  set_public_profile: { args: { public: boolean }; result: PublicProfile };
  load_mcp_settings: { args: undefined; result: McpSettings };
  save_mcp_settings: { args: McpSettings & { confirmed: true }; result: McpSettings };
  export_local_usage: { args: UsageExportChoice & ({ previewOnly: true; confirmed: false } | { fileName: string; overwrite?: true; confirmed: true }); result: UsageExportPreview | UsageExportReceipt };
  list_subscriptions: { args: { profileId: string; afterId: string | null }; result: SubscriptionsView };
  create_subscription: { args: { profileId: string; input: SubscriptionInput }; result: SubscriptionRecord };
  update_subscription: { args: { profileId: string; subscriptionId: string; expectedRevision: string; input: SubscriptionInput }; result: SubscriptionRecord };
  set_subscription_archived: { args: { profileId: string; subscriptionId: string; expectedRevision: string; archived: boolean }; result: SubscriptionRecord };
  delete_subscription: { args: { profileId: string; subscriptionId: string; expectedRevision: string; confirmed: true }; result: { deleted: true; subscriptionId: string; profileId: string } };
  load_combined_heatmap: { args: { profileIds: string[] }; result: CombinedHeatmapEligibility };
  load_activity_dashboard: { args: { profileIds: string[]; view: ActivityView; mode: HeatmapMode; startDate: string; endDate: string }; result: ActivityDashboard };
  load_profile_heatmap: { args: { profileId: string; mode: HeatmapMode; periodDays: 30 | 90 | 180 | 365 }; result: SavedProfileHeatmap | null };
  load_profile_activity_history: { args: { profileId: string; beforeRunId: string | null }; result: ActivityHistoryPage };
  load_profile_quota_history: { args: { profileId: string; beforeRunId: string | null }; result: QuotaHistoryPage };
  load_alert_history: { args: undefined; result: SavedAlertHistory };
  load_notification_preferences: { args: undefined; result: NotificationPreferences };
  save_notification_preferences: { args: { preferences: NotificationPreferences }; result: NotificationPreferences };
  load_reset_notification_preferences: { args: undefined; result: ResetNotificationPreferences };
  save_reset_notification_preferences: { args: { preferences: ResetNotificationPreferences }; result: ResetNotificationPreferences };
  get_display_scale: { args: undefined; result: { percent: number } };
  set_display_scale: { args: { percent: number }; result: { percent: number } };
  load_profile_plan: { args: { profileId: string; bindingId: string }; result: { profileId: string; bindingId: string; plan: string | null } };
  load_capabilities: { args: undefined; result: CapabilitiesState };
  set_adapter_enabled: { args: { adapterId: string; enabled: boolean }; result: CapabilitiesState };
  load_profile_balance: { args: { profileId: string }; result: ProfileBalanceRecord | null };
  load_adapter_changes: { args: { profileId: string }; result: AdapterChangesRecord };
  load_monitoring: { args: undefined; result: MonitoringStatus };
  start_profile_monitoring: { args: { profileId: string; approvalId?: string }; result: MonitoringStatus };
  pause_profile_monitoring: { args: { profileId: string }; result: MonitoringStatus };
  begin_profile_collection_read: { args: { profileId: string; approvalId: string }; result: ProfileQuotaRequest };
  complete_profile_collection_read: { args: { profileId: string; requestId: string }; result: ProfileCollectionOutcome };
  cancel_profile_collection_read: { args: { profileId: string; requestId: string }; result: { cancelled: boolean } };
  review_profile_collection_association: { args: { profileId: string; approvalId: string }; result: ProfileActivityAssociationReview };
  begin_profile_collection_reassociation: { args: { profileId: string; approvalId: string; reviewId: string; confirmed: true }; result: ProfileQuotaRequest };
  load_profile_refresh_status: { args: { profileId: string }; result: ProfileRefreshStatus };
  load_profile_activity: { args: { profileId: string }; result: SavedProfileActivity | null };
  begin_profile_activity_read: { args: { profileId: string; approvalId: string }; result: ProfileActivityRequest };
  review_profile_activity_association: { args: { profileId: string; approvalId: string }; result: ProfileActivityAssociationReview };
  begin_profile_activity_reassociation: { args: { profileId: string; approvalId: string; reviewId: string; confirmed: true }; result: ProfileActivityRequest };
  complete_profile_activity_read: { args: { profileId: string; requestId: string }; result: ProfileActivitySavedRead };
  cancel_profile_activity_read: { args: { profileId: string; requestId: string }; result: { cancelled: boolean } };
  begin_profile_quota_read: { args: { profileId: string; approvalId: string }; result: ProfileQuotaRequest };
  complete_profile_quota_read: { args: { profileId: string; requestId: string }; result: ProfileQuotaSavedRead };
  load_profile_quota: { args: { profileId: string }; result: SavedProfileQuota | null };
  load_account_identities: { args: undefined; result: AccountIdentitiesView };
  load_roster_layout: { args: undefined; result: RosterLayout | null };
  save_roster_layout: { args: { layout: RosterLayout | null }; result: RosterLayout | null };
  review_profile_quota_association: { args: { profileId: string; approvalId: string }; result: ProfileActivityAssociationReview };
  begin_profile_quota_reassociation: { args: { profileId: string; approvalId: string; reviewId: string; confirmed: true }; result: ProfileQuotaRequest };
  cancel_profile_quota_read: { args: { profileId: string; requestId: string }; result: { cancelled: boolean } };
  discover_provider_executables: { args: undefined; result: ProviderExecutableDiscovery };
  begin_profile_login: { args: { profileId: string; approvalId: string; flow: 'device_code' | 'browser'; confirmed: true }; result: ProviderLoginAttempt };
  await_profile_login_prompt: { args: { profileId: string; attemptId: string }; result: ProviderLoginPrompt };
  open_profile_login_page: { args: { profileId: string; attemptId: string }; result: null };
  complete_profile_login: { args: { profileId: string; attemptId: string }; result: ProviderLoginCompletion };
  cancel_profile_login: { args: { profileId: string; attemptId: string }; result: { cancelled: boolean } };
  inspect_provider_executable: { args: { path: string }; result: ProviderExecutableCandidate };
  prepare_provider_connection: { args: undefined; result: ProviderExecutableApproval };
  approve_provider_executable: { args: { candidateId: string; confirmed: true }; result: ProviderExecutableApproval };
  check_profile_connection: { args: { profileId: string }; result: ProviderConnectionDiagnostic };
  cancel_profile_check: { args: { profileId: string }; result: { cancelled: boolean } };
  list_restore_checkpoints: { args: undefined; result: RestoreCheckpointList };
  prepare_checkpoint_restore_preview: { args: { checkpointId: string }; result: CheckpointRestorePreview };
  apply_restore: { args: { previewId: string; confirmed: true }; result: RestoreReceipt };
  prepare_restore_preview: { args: { fileName: string; password: string }; result: RestorePreview };
  cancel_restore_preview: { args: { previewId: string }; result: { cancelled: boolean } };
  list_backups: { args: undefined; result: BackupList };
  inspect_backup: { args: { fileName: string; password: string }; result: BackupInspectionResult };
  list_profiles: { args: undefined; result: ProfileView };
  create_profile: { args: { label: string; provider?: ProfileProvider; authMode?: ProfileAuthMode; apiKey?: string }; result: ProfileView };
  rename_profile: { args: { id: string; label: string }; result: ProfileView };
  set_profile_archived: { args: { id: string; archived: boolean }; result: ProfileView };
  prepare_profile_removal: { args: { profileId: string; history: ProfileHistoryChoice }; result: ProfileRemovalPreview };
  apply_profile_removal: { args: { approvalId: string; profileId: string; history: ProfileHistoryChoice; confirmed: true }; result: ProfileView };
  cancel_profile_removal: { args: { approvalId: string }; result: { cancelled: boolean } };
  delete_all_local_data: { args: { confirmed: true }; result: Bootstrap };
  sign_out_profile: { args: { profileId: string; confirmed: true } & ({ approvalId: string } | { provider: ProfileProvider }); result: ProfileView };
  bootstrap: { args: undefined; result: Bootstrap };
  setup_workspace: { args: Record<string, never>; result: Bootstrap };
  load_time_zone: { args: undefined; result: { timeZone: string } };
  set_time_zone: { args: { timeZone: string }; result: { timeZone: string } };
  set_theme: { args: { theme: Theme }; result: Bootstrap };
  create_backup: { args: { password: string; includeProjectNames?: true }; result: BackupReceipt };
  export_saved_readings: { args: { profileIds: string[]; format: ReadingExportFormat; includeIdentifiers: boolean; confirmed: true }; result: ReadingExportReceipt };
  export_quota_history: { args: { profileId: string; format: ReadingExportFormat; includeIdentifiers: boolean; confirmed: true }; result: ReadingExportReceipt };
  export_activity_history: { args: { profileId: string; format: ReadingExportFormat; includeIdentifiers: boolean; confirmed: true }; result: ReadingExportReceipt };
  export_application_data: { args: { confirmed: true; includeProjectNames?: true }; result: ApplicationExportReceipt };
  scan_local_logs: { args: undefined; result: LocalLogsView };
  load_local_logs: { args: undefined; result: LocalLogsView };
  load_local_log_tool_status: { args: undefined; result: LocalLogToolStatus };
  save_local_log_consent: { args: { tools: LocalLogTool[]; withdrawn?: LocalLogTool[]; replacement?: string }; result: LocalLogsView };
  load_local_usage: { args: LocalUsageRange & { period: LocalUsagePeriod; scope?: string }; result: LocalUsageView };
  load_project_switches: { args: undefined; result: ProjectSwitch[] };
  save_project_switch: { args: { tool: LocalLogTool; on: boolean; saved?: 'keep' | 'delete' }; result: ProjectSwitch[] };
  delete_project_names: { args: { tool: LocalLogTool }; result: ProjectSwitch[] };
  load_projects: { args: ProjectRange; result: ProjectsReport };
  load_project: { args: { id: string; range: ProjectRange }; result: ProjectDetail };
  rename_project: { args: { id: string; alias: string }; result: null };
  link_projects: { args: { id: string; other: string }; result: null };
  unlink_project: { args: { id: string }; result: null };
  export_projects: { args: { format: 'csv' | 'json'; range: ProjectRange }; result: { fileName: string; directory: string } };
  load_share_image: { args: ShareRequest; result: ShareImage };
  save_share_image: { args: ShareRequest & { previewFingerprint?: string; format: 'svg' | 'png'; png: string | null }; result: ShareReceipt };
  load_tray: { args: undefined; result: TrayState };
  save_tray_preferences: { args: { preferences: TrayPreferences }; result: TrayState };
  set_start_at_login: { args: { enabled: boolean }; result: TrayState };
  tray_action: { args: { action: 'dashboard' | 'panel' } | { action: 'widget'; instance: string }; result: null };
  load_surfaces: { args: undefined; result: SurfacesState };
  save_surface_preferences: { args: { surface: Surface }; result: SurfacesState };
  remove_surface_instance: { args: { id: string }; result: SurfacesState };
  reset_surface_preferences: { args: { id: string }; result: SurfacesState };
  load_surface_preview: { args: { state: PreviewState }; result: SurfacePreview };
  set_presentation_mode: { args: { enabled: boolean }; result: SurfacesState };
  load_overview_layout: { args: undefined; result: OverviewLayout | null };
  save_overview_layout: { args: { layout: OverviewLayout | null }; result: OverviewLayout | null };
  load_notification_snooze: { args: undefined; result: NotificationSnooze };
  set_notification_snooze: { args: { duration: SnoozeDuration }; result: NotificationSnooze };
  send_test_notification: { args: undefined; result: { outcome: TestOutcome } };
}

export type SnoozeDuration = '30m' | '1h' | '2h' | '4h' | 'morning' | 'off';
export type NotificationSnooze = { snoozeUntilUtc: string | null };
const testOutcomes = ['accepted', 'unavailable', 'rejected', 'uncertain'] as const;
export type TestOutcome = typeof testOutcomes[number];
/** The order and the hidden cards of the Overview. A card that `order` does not name comes after the others (OU-UI-026). */
export type OverviewLayout = { order: string[]; hidden: string[] };
const cardList = (value: unknown) => Array.isArray(value) && value.length <= 64 && value.every(id => typeof id === 'string' && id.length <= 64);
const isOverviewLayout = (value: unknown): value is OverviewLayout => exactKeys(value, ['order', 'hidden']) && cardList(value.order) && cardList(value.hidden);

declare global {
  interface Window {
    __TAURI__?: {
      core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
      event?: { listen<T = unknown>(event: string, handler: (event: { payload: T }) => void): Promise<() => void> };
    };
  }
}

export class DesktopUnavailable extends Error {}

/** Replies wait for this, so that they do not delay the first picture. */
export const replies: { wait: Promise<void> | null } = { wait: null };

export async function invoke<K extends keyof Commands>(
  command: K,
  ...args: Commands[K]['args'] extends undefined ? [] : [Commands[K]['args']]
): Promise<Commands[K]['result']> {
  const core = window.__TAURI__?.core;
  if (!core) throw new DesktopUnavailable('Open the installed OpenUsage desktop application.');
  const requestedAt = command === 'load_profile_quota' ? Date.now() : undefined;
  const { wait } = replies, mode = modeFor(command, () => core.invoke('load_surfaces')), reply = core.invoke<unknown>(command, args[0]);
  if (wait || mode) await Promise.allSettled([reply, wait, mode]);
  const response = await reply;
  const selected = args[0] as { profileId?: string; runId?: string; method?: EvidenceMethod; subscriptionId?: string; history?: ProfileHistoryChoice; kind?: LeaderboardKind; operationId?: string; period?: LeaderboardPeriod; metric?: LeaderboardMetric } | undefined;
  const valid = command === 'load_tray' || command === 'save_tray_preferences' || command === 'set_start_at_login' ? isTrayState(response)
    : command === 'tray_action' ? response === null
    : ['load_surfaces', 'save_surface_preferences', 'remove_surface_instance', 'reset_surface_preferences', 'set_presentation_mode'].includes(command) ? isSurfacesState(response)
    : command === 'load_surface_preview' ? isSurfacePreview(response)
    : command === 'load_overview_layout' || command === 'save_overview_layout' ? response === null || isOverviewLayout(response)
    : command === 'load_notification_snooze' || command === 'set_notification_snooze' ? exactKeys(response, ['snoozeUntilUtc']) && (response.snoozeUntilUtc === null || isUtcTimestamp(response.snoozeUntilUtc))
    : command === 'send_test_notification' ? exactKeys(response, ['outcome']) && testOutcomes.includes(response.outcome as TestOutcome)
    : command === 'load_leaderboard' || command === 'refresh_leaderboard' || command === 'begin_leaderboard' || command === 'cancel_leaderboard' || command === 'confirm_leaderboard_sync' ? isLeaderboardView(response)
      && (command !== 'begin_leaderboard' || response.operation?.kind === selected?.kind)
      && (command !== 'cancel_leaderboard' && command !== 'confirm_leaderboard_sync' || response.operation?.id === selected?.operationId)
      && (command !== 'confirm_leaderboard_sync' || response.operation?.kind === 'sync')
    : command === 'load_leaderboard_rank' ? isLeaderboardRank(response) && response.period === selected?.period && response.metric === selected?.metric
    : command === 'open_leaderboard_login_page' ? response === null
    : command === 'league_request' ? isLeagueReply(response, args[0] as LeagueArgs)
    : ['load_private_sync', 'begin_private_sync_link', 'cancel_private_sync_link', 'sync_private_now', 'set_private_sync_paused', 'set_private_sync_sharing', 'load_private_sync_browsers', 'revoke_private_sync_browser', 'unlink_private_sync'].includes(command) ? isPrivateSyncView(response)
    : command === 'open_private_sync_login_page' || command === 'open_repository_page' ? response === null
    : command === 'load_sharing_overview' ? exactKeys(response, ['services']) && isSharingServices(response.services)
    : command === 'stop_all_sharing' ? exactKeys(response, ['stopped', 'services']) && typeof response.stopped === 'boolean' && isSharingServices(response.services)
    : command === 'load_public_profile' || command === 'set_public_profile' ? isPublicProfile(response)
    : command === 'load_mcp_settings' || command === 'save_mcp_settings' ? isMcpSettings(response)
    : command === 'export_local_usage' ? (args[0] as { previewOnly?: boolean }).previewOnly ? isUsageExportPreview(response) : isUsageExportReceipt(response)
    : command === 'show_private_sync_qr' || command === 'copy_private_sync_link' ? isPrivateSyncLink(response, command === 'show_private_sync_qr')
    : command === 'prepare_profile_removal' ? isProfileRemovalPreview(response) && response.profileId === selected?.profileId && response.history === selected?.history
    : command === 'apply_profile_removal' ? isProfileView(response) && (selected?.history === 'archive'
      ? response.profiles.some(profile => profile.id === selected.profileId && profile.archived)
      : selected?.history === 'delete' && response.profiles.every(profile => profile.id !== selected.profileId))
    : command === 'load_agent_activity' || command === 'set_agent_activity' ? isAgentActivity(response)
    : command === 'preview_agent_activity' ? isAgentSettingsChange(response)
    : command === 'load_provider_status' ? isProviderCliStatus(response, selected?.profileId)
    : command === 'start_provider_cli_login' ? isProviderCliLoginResult(response, selected?.profileId)
    : command === 'submit_provider_cli_code' ? isProviderCliCodeResult(response, selected?.profileId)
    : command === 'cancel_provider_cli_login' ? isPreviewCancellation(response)
    : command === 'refresh_provider_quota' ? isProviderRefreshResult(response, selected?.profileId)
    : command === 'install_claude_statusline_hook' || command === 'uninstall_claude_statusline_hook' ? isClaudeHookResult(response, selected?.profileId)
    : command === 'cancel_profile_removal' ? isPreviewCancellation(response)
    : command === 'load_workbench' ? isReport(response) && response.profileId === selected?.profileId
    : command === 'exchange_weather' ? isWeatherView(response)
    : command === 'change_workbench' ? response === null
    : command === 'subscription_coverage' ? isCoverage(response)
    : command === 'list_subscriptions' ? isSubscriptionsView(response) && response.profileId === selected?.profileId
    : command === 'create_subscription' || command === 'update_subscription' || command === 'set_subscription_archived' ? isSubscription(response) && response.profileId === selected?.profileId && (command === 'create_subscription' || response.id === selected?.subscriptionId)
    : command === 'delete_subscription' ? isSubscriptionDeletion(response) && (response as Record<string,unknown>).profileId === selected?.profileId && (response as Record<string,unknown>).subscriptionId === selected?.subscriptionId
    : command === 'load_time_zone' || command === 'set_time_zone' ? isTimeZone(response)
    : command === 'load_local_logs' || command === 'scan_local_logs' || command === 'save_local_log_consent' ? isLocalLogsView(response)
    : command === 'load_local_log_tool_status' ? isLocalLogToolStatus(response)
    : command === 'load_local_usage' ? isLocalUsageView(response)
    : command === 'load_project_switches' || command === 'save_project_switch' || command === 'delete_project_names' ? every(response, isProjectSwitch)
    : command === 'load_projects' ? isProjectsReport(response)
    : command === 'load_project' ? isProjectDetail(response)
    : command === 'rename_project' || command === 'link_projects' || command === 'unlink_project' ? response === null
    : command === 'export_projects' ? exactKeys(response, ['fileName', 'directory']) && typeof response.fileName === 'string' && typeof response.directory === 'string'
    : command === 'load_share_image' ? isShareImage(response, (args[0] as { kind?: ShareKind } | undefined)?.kind, (args[0] as { range?: ShareRange } | undefined)?.range, (args[0] as { layout?: ShareLayout } | undefined)?.layout)
    : command === 'save_share_image' ? isShareReceipt(response, (args[0] as { format?: string } | undefined)?.format, (args[0] as { kind?: string } | undefined)?.kind)
    : command === 'delete_all_local_data' ? isDeletionResult(response)
    : command === 'load_notification_preferences' || command === 'save_notification_preferences' ? isNotificationPreferences(response)
    : command === 'load_reset_notification_preferences' || command === 'save_reset_notification_preferences' ? isResetNotificationPreferences(response)
    : command === 'load_alert_history' ? isSavedAlertHistory(response)
    : command === 'load_profile_activity_history' ? isActivityHistoryPage(response) && response.profileId === selected?.profileId
    : command === 'load_profile_quota_history' ? isQuotaHistoryPage(response) && response.profileId === selected?.profileId
    : (command === 'get_display_scale' || command === 'set_display_scale') ? isDisplayScale(response)
    : command === 'load_profile_plan' ? isProfilePlan(response)
    : command === 'load_capabilities' || command === 'set_adapter_enabled' ? typeof response === 'object' && response !== null && 'record' in response && 'enabled' in response
    : command === 'load_profile_balance' ? response === null || (typeof response === 'object' && response !== null && 'entries' in response)
    : command === 'load_adapter_changes' ? typeof response === 'object' && response !== null && 'changes' in response
    : ['load_monitoring', 'start_profile_monitoring', 'pause_profile_monitoring'].includes(command) ? isMonitoringStatus(response)
    : (command === 'begin_profile_collection_read' || command === 'begin_profile_collection_reassociation') ? isProfileQuotaRequest(response)
    : command === 'complete_profile_collection_read' ? isProfileCollectionOutcome(response)
    : command === 'cancel_profile_collection_read' ? isPreviewCancellation(response)
    : command === 'review_profile_collection_association' ? isActivityAssociationReview(response)
    : (command === 'begin_profile_activity_read' || command === 'begin_profile_activity_reassociation') ? isProfileQuotaRequest(response)
    : command === 'load_profile_refresh_status' ? isProfileRefreshStatus(response)
    : command === 'review_profile_activity_association' ? isActivityAssociationReview(response)
    : command === 'complete_profile_activity_read' ? isProfileActivitySavedRead(response)
    : command === 'load_profile_activity' ? isSavedProfileActivity(response)
    : command === 'load_profile_reading_evidence' ? isProfileReadingEvidence(response)
      && (response === null || response.profileId === selected?.profileId
        && (response.availability === 'complete'
          ? response.record.runId === selected?.runId && response.record.method === selected?.method
          : response.runId === selected?.runId && response.method === selected?.method))
    : command === 'load_profile_heatmap' ? isSavedProfileHeatmap(response)
    : command === 'load_combined_heatmap' ? isCombinedHeatmapEligibility(response)
    : command === 'load_activity_dashboard' ? isActivityDashboard(response) && matchesActivitySelection(response, args[0])
    : command === 'cancel_profile_activity_read' ? isPreviewCancellation(response)
    : (command === 'begin_profile_quota_read' || command === 'begin_profile_quota_reassociation') ? isProfileQuotaRequest(response)
    : command === 'complete_profile_quota_read' ? isProfileQuotaSavedRead(response)
    : command === 'load_profile_quota' ? isSavedProfileQuota(response)
    : command === 'load_account_identities' ? isAccountIdentitiesView(response)
    : command === 'load_roster_layout' || command === 'save_roster_layout' ? isRosterLayout(response)
    : command === 'review_profile_quota_association' ? isActivityAssociationReview(response)
    : command === 'cancel_profile_quota_read' ? isPreviewCancellation(response)
    : command === 'discover_provider_executables' ? isProviderExecutableDiscovery(response)
    : command === 'begin_profile_login' ? isProviderLoginAttempt(response)
    : command === 'await_profile_login_prompt' ? isProviderLoginPrompt(response)
    : command === 'open_profile_login_page' ? response === null
    : command === 'complete_profile_login' ? isProviderLoginCompletion(response)
    : command === 'cancel_profile_login' ? isPreviewCancellation(response)
    : command === 'inspect_provider_executable' ? isProviderExecutableReview(response, 'candidateId')
    : command === 'prepare_provider_connection' ? isProviderExecutableReview(response, 'approvalId') && (response as ProviderExecutableApproval).sourceKind === 'official_artifact'
    : command === 'approve_provider_executable' ? isProviderExecutableReview(response, 'approvalId')
    : command === 'check_profile_connection' ? isProviderConnectionDiagnostic(response)
    : command === 'cancel_profile_check' ? isPreviewCancellation(response)
    : command === 'list_restore_checkpoints' ? isRestoreCheckpointList(response)
    : command === 'prepare_checkpoint_restore_preview' ? isCheckpointRestorePreview(response)
    : command === 'apply_restore' ? isRestoreReceipt(response)
    : command === 'prepare_restore_preview' ? isRestorePreview(response)
    : command === 'cancel_restore_preview' ? isPreviewCancellation(response)
    : command === 'list_backups' ? isBackupList(response)
    : command === 'inspect_backup' ? isBackupInspection(response)
    : command === 'create_backup' ? isBackupReceipt(response)
    : command === 'export_application_data' ? isApplicationExportReceipt(response)
    : command === 'export_saved_readings' || command === 'export_quota_history' || command === 'export_activity_history' ? isReadingExportReceipt(response) && (command === 'export_saved_readings' || response.profileCount === 1)
    : ['list_profiles', 'create_profile', 'rename_profile', 'set_profile_archived', 'sign_out_profile'].includes(command)
    ? isProfileView(response) : isBootstrap(response);
  if (!valid) {
    throw new Error('The desktop response is incompatible. Restart OpenUsage after updating the application.');
  }
  if (requestedAt !== undefined && response) {
    const receivedAt = Date.now();
    for (const limit of (response as SavedProfileQuota).limits) {
      for (const value of [limit.primary, limit.secondary]) {
        const evaluated = value?.pace?.evaluatedAtMs;
        // Keep absolute deadlines when the workspace and webview share a clock.
        // Otherwise translate the remaining duration once, before caching the reading.
        if (value && evaluated !== undefined && (evaluated < requestedAt || evaluated > receivedAt)) {
          resetOffsets.set(value, receivedAt - evaluated);
        }
      }
    }
  }
  return present(command, response) as Commands[K]['result'];
}

function isLeaderboardPreview(body: unknown): body is string {
  if (typeof body !== 'string' || new TextEncoder().encode(body).length > 65536) return false;
  let value: unknown;
  try { value = JSON.parse(body); } catch { return false; }
  if (!exactKeys(value, ['deviceId', 'rows']) || !isUuid(value.deviceId)
    || !Array.isArray(value.rows) || value.rows.length > 400 || JSON.stringify(value) !== body) return false;
  const count = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0 && Number(n) <= 1000000000000;
  const seen = new Set<string>();
  return value.rows.every(row => {
    // A token type that the tool does not report is absent. It is never zero (SC-037).
    const types = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'];
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    const fields = Object.keys(row);
    if (!['date', 'tool', 'model', 'totalTokens', 'estimatedValueMicros'].every(key => fields.includes(key))
      || !fields.every(key => ['date', 'tool', 'model', 'totalTokens', 'estimatedValueMicros', ...types].includes(key))) return false;
    const present = types.filter(key => fields.includes(key)).map(key => (row as Record<string, unknown>)[key]);
    const sum = present.every(count) ? present.reduce<number>((a, b) => a + (b as number), 0) : NaN;
    if (!isProviderDate(row.date) || !allTools.includes(row.tool as LocalLogTool)
      || typeof row.model !== 'string' || !/^[a-z0-9.:-]{1,64}$/.test(row.model)
      || !count(row.totalTokens) || !(present.length === 4 ? sum === row.totalTokens : sum <= (row.totalTokens as number))
      || !(row.estimatedValueMicros === null || count(row.estimatedValueMicros))) return false;
    const key = `${row.date}\0${row.tool}\0${row.model}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
function isGithubLogin(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(value);
}
function isLeaderboardRank(value: unknown): value is LeaderboardRank {
  const count = (n: unknown): n is string => isWideCount(n) && BigInt(n) <= 9007199254740991n;
  if (!exactKeys(value, ['title', 'period', 'metric', 'snapshotAt', 'totalParticipants', 'entry', 'board', 'field'])
    || value.title !== 'Self-reported' || !['7d', '30d', 'all'].includes(value.period as string)
    || !['tokens', 'value'].includes(value.metric as string)) return false;
  // The public standings have neither a snapshot time nor a count, and they have no own entry.
  const open = value.snapshotAt === null && value.totalParticipants === null;
  if (open ? value.entry !== null || value.board === null : !isUtcTimestamp(value.snapshotAt) || !count(value.totalParticipants)) return false;
  const row = (row: unknown): row is LeaderboardRow => exactKeys(row, ['rank', 'login', 'totalTokens', 'estimatedValueMicros', 'activeDays', 'lastActive'])
    && count(row.rank) && BigInt(row.rank) > 0n && isGithubLogin(row.login) && count(row.totalTokens)
    && (row.estimatedValueMicros === null || count(row.estimatedValueMicros))
    && count(row.activeDays) && BigInt(row.activeDays) > 0n && isProviderDate(row.lastActive);
  // Bins sort, touch, hold a count in every position, and start and end on a non-empty bin.
  const wide = (n: unknown): n is string => isWideCount(n) && BigInt(n) <= 18446744073709551615n;
  const bin = (bin: unknown): bin is LeaderboardFieldBin => exactKeys(bin, ['low', 'high', 'count']) && wide(bin.low) && wide(bin.high) && BigInt(bin.low) < BigInt(bin.high) && count(bin.count);
  const bins = value.field;
  const field = bins === null || Array.isArray(bins) && bins.length <= 64 && bins.every(bin)
    && (bins.length === 0 || BigInt((bins[0] as LeaderboardFieldBin).count) > 0n && BigInt((bins[bins.length - 1] as LeaderboardFieldBin).count) > 0n)
    && bins.every((entry: LeaderboardFieldBin, index) => index === 0 || (bins[index - 1] as LeaderboardFieldBin).high === entry.low);
  if (!field) return false;
  return (value.entry === null || row(value.entry) && BigInt(value.entry.rank) <= BigInt(value.totalParticipants as string))
    && (value.board === null || Array.isArray(value.board) && value.board.length <= 100 && value.board.every((entry, index) => row(entry) && entry.rank === String(index + 1)));
}
const safeMillis = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const syncId = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
function isPrivateSyncView(value: unknown): value is PrivateSyncView {
  if (!exactKeys(value, ['authorizing', 'browsers', 'configured', 'issue', 'lastRefresh', 'lastSyncAtMs', 'pending', 'retryAtMs', 'sharing', 'state'])) return false;
  const challenge = value.authorizing;
  const refresh = value.lastRefresh;
  const sharing = value.sharing;
  const linked = value.state === 'linked' || value.state === 'paused';
  return typeof value.configured === 'boolean' && typeof value.pending === 'boolean'
    && ['not_linked', 'linking', 'linked', 'paused'].includes(value.state as string)
    && (challenge === null || exactKeys(challenge, ['userCode', 'verificationUri', 'expiresInSeconds'])
      && typeof challenge.userCode === 'string' && /^[A-Z0-9-]{4,16}$/.test(challenge.userCode)
      && challenge.verificationUri === 'https://github.com/login/device'
      && Number.isInteger(challenge.expiresInSeconds) && (challenge.expiresInSeconds as number) >= 1 && (challenge.expiresInSeconds as number) <= 900)
    && (value.lastSyncAtMs === null || safeMillis(value.lastSyncAtMs))
    && (value.retryAtMs === null || safeMillis(value.retryAtMs))
    && (value.browsers === null || Array.isArray(value.browsers) && value.browsers.length <= 10 && value.browsers.every(syncId))
    && (value.issue === null || (privateSyncIssues as readonly unknown[]).includes(value.issue))
    && (refresh === null || exactKeys(refresh, ['result', 'atMs']) && ['ran', 'deferred'].includes(refresh.result as string) && safeMillis(refresh.atMs))
    && (sharing === null ? !linked : linked && exactKeys(sharing, ['reviewed', 'accounts', 'tools', 'leagues']) && typeof sharing.reviewed === 'boolean' && typeof sharing.leagues === 'boolean'
      && isSyncChoices(sharing.accounts) && isSyncChoices(sharing.tools));
}
function isSyncChoices(value: unknown): value is PrivateSyncChoice[] {
  return Array.isArray(value) && value.length <= 256 && new Set(value.map(choice => isRecord(choice) ? choice.id : null)).size === value.length
    && value.every(choice => exactKeys(choice, ['id', 'label', 'shared']) && typeof choice.id === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(choice.id)
      && typeof choice.label === 'string' && choice.label.length > 0 && choice.label.length <= 400 && typeof choice.shared === 'boolean');
}
function isPrivateSyncLink(value: unknown, qr: boolean): value is PrivateSyncLink {
  return exactKeys(value, ['expiresAtMs', 'qrSvg']) && safeMillis(value.expiresAtMs)
    && (qr ? typeof value.qrSvg === 'string' && value.qrSvg.includes('<svg') && value.qrSvg.length < 400_000 : value.qrSvg === null);
}
function isSharingServices(value: unknown): value is SharingService[] {
  return Array.isArray(value) && value.length === sharingServices.length && value.every((service, index) => exactKeys(service, ['id', 'enabled', 'destination', 'lastSentAtMs'])
    && service.id === sharingServices[index] && (service.enabled === null || typeof service.enabled === 'boolean')
    && typeof service.destination === 'string' && service.destination.length <= 2048 && (service.lastSentAtMs === null || safeMillis(service.lastSentAtMs)));
}
function isPublicProfile(value: unknown): value is PublicProfile {
  if (!exactKeys(value, ['joined', 'public', 'login', 'url', 'preview']) || typeof value.joined !== 'boolean' || typeof value.public !== 'boolean') return false;
  const { preview } = value;
  if (!value.joined) return !value.public && value.login === null && value.url === null && preview === null;
  return isGithubLogin(value.login) && typeof value.url === 'string' && /^https?:\/\/[^\s]+$/.test(value.url) && value.url.length <= 2048
    && (preview === null || isPublicProfilePreview(preview) && preview.login === value.login);
}
function isPublicProfilePreview(value: unknown): value is PublicProfilePreview {
  const summary = ['login', 'totalTokens', 'estimatedValueMicros', 'activeDays', 'lastActive'], daily = exactKeys(value, [...summary, 'windowEnd', 'days']);
  return (daily || exactKeys(value, summary))
    && isWideCount(value.totalTokens) && (value.estimatedValueMicros === null || isWideCount(value.estimatedValueMicros)) && isWideCount(value.activeDays) && isProviderDate(value.lastActive)
    && (!daily || isProfileDays(value));
}
/** The days must explain the totals beside them: same sum, positive-token day count, and last date. */
function isProfileDays({ windowEnd, days, totalTokens, activeDays, lastActive }: Record<string, unknown>) {
  if (!isProviderDate(windowEnd) || !Array.isArray(days) || days.length > 30
    || !days.every((day): day is PublicProfileDay => exactKeys(day, ['date', 'totalTokens']) && isProviderDate(day.date) && isWideCount(day.totalTokens))) return false;
  const start = new Date(Date.parse(windowEnd) - 29 * 86_400_000).toISOString().slice(0, 10);
  return days.every((day, i) => day.date >= (i ? days[i - 1]!.date : start) && day.date !== days[i - 1]?.date && day.date <= windowEnd)
    && String(days.filter(day => BigInt(day.totalTokens) > 0n).length) === activeDays && days.at(-1)?.date === lastActive
    && String(days.reduce((sum, day) => sum + BigInt(day.totalTokens), 0n)) === totalTokens;
}
function isMcpSettings(value: unknown): value is McpSettings {
  return exactKeys(value, ['enabled', 'accounts', 'fields']) && typeof value.enabled === 'boolean'
    && Array.isArray(value.accounts) && value.accounts.every(account => exactKeys(account, ['profileId', 'handle', 'budgetWarnPercent']) && isUuid(account.profileId) && typeof account.handle === 'string'
      && (account.budgetWarnPercent === null || Number.isInteger(account.budgetWarnPercent) && Number(account.budgetWarnPercent) >= 1 && Number(account.budgetWarnPercent) <= 100))
    && Array.isArray(value.fields) && new Set(value.fields).size === value.fields.length && value.fields.every(field => (mcpFields as readonly unknown[]).includes(field));
}
const isUsageExportFile = (value: Record<string, unknown>) => (value.format === 'csv' || value.format === 'json')
  && typeof value.fileName === 'string' && value.fileName.length <= 255 && value.fileName.endsWith(`.${value.format}`) && !/[/\\\u0000-\u001f\u007f]/.test(value.fileName)
  && typeof value.directory === 'string' && value.directory.length > 0 && value.directory.length <= 32768 && !/[\u0000-\u001f\u007f]/.test(value.directory)
  && Number.isSafeInteger(value.rowCount) && Number(value.rowCount) >= 0;
function isUsageExportPreview(value: unknown): value is UsageExportPreview {
  return exactKeys(value, ['preview', 'fileName', 'directory', 'format', 'period', 'fields', 'fileExists', 'rowCount', 'redactions', 'unencryptedWarning']) && isUsageExportFile(value)
    && value.preview === true && value.unencryptedWarning === true && typeof value.fileExists === 'boolean'
    && exactKeys(value.period, ['since', 'until']) && [value.period.since, value.period.until].every(day => day === null || isProviderDate(day))
    && Array.isArray(value.fields) && value.fields.length > 0 && value.fields.every(field => typeof field === 'string' && /^[a-z0-9_]{1,64}$/.test(field))
    && exactKeys(value.redactions, ['projectNamesIncluded', 'pathsIncluded', 'secretsIncluded']) && Object.values(value.redactions).every(included => included === false);
}
function isUsageExportReceipt(value: unknown): value is UsageExportReceipt {
  return exactKeys(value, ['fileName', 'directory', 'format', 'rowCount', 'exportedAt']) && isUsageExportFile(value) && isUtcTimestamp(value.exportedAt);
}
function isLeaderboardView(value: unknown): value is LeaderboardView {
  const commonKeys = ['configured', 'enrollment', 'login', 'busy', 'operation'];
  if (!exactKeys(value, commonKeys) && !(exactKeys(value, [...commonKeys, 'statusIssue']) && (leaderboardIssues as readonly unknown[]).includes(value.statusIssue))) return false;
  if (typeof value.configured !== 'boolean' || typeof value.busy !== 'boolean'
    || !['not_checked', 'not_joined', 'pending', 'joined', 'invalid', 'unavailable'].includes(value.enrollment as string)) return false;
  const login = isGithubLogin;
  if (value.enrollment === 'joined' ? !value.configured || !login(value.login) : value.login !== null) return false;
  if (!value.configured && !['not_checked', 'not_joined', 'unavailable'].includes(value.enrollment as string)) return false;
  if (value.operation === null) return !value.busy;
  const op = value.operation;
  if (!op || typeof op !== 'object' || Array.isArray(op)) return false;
  const operation = op as Record<string, unknown>;
  if (!isUuid(operation.id) || !['join','join_private','reconnect','sync','leave','recover_leave','forget'].includes(operation.kind as string)) return false;
  const common = ['id', 'kind', 'phase'];
  if (['preparing', 'dispatching', 'settling', 'cancelling'].includes(operation.phase as string)) return exactKeys(op, common) && value.busy;
  if (operation.phase === 'authorizing') return value.busy && value.configured
    && ['join','join_private','reconnect','recover_leave'].includes(operation.kind as string)
    && exactKeys(op, [...common, 'userCode', 'verificationUri', 'expiresInSeconds'])
    && typeof operation.userCode === 'string' && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(operation.userCode)
    && operation.verificationUri === 'https://github.com/login/device'
    && Number.isInteger(operation.expiresInSeconds) && Number(operation.expiresInSeconds) >= 1 && Number(operation.expiresInSeconds) <= 900;
  if (operation.phase === 'preview') return value.busy && operation.kind === 'sync'
    && exactKeys(op, [...common, 'body']) && isLeaderboardPreview(operation.body);
  if (operation.phase !== 'finished' || value.busy || !exactKeys(op, [...common, 'outcome'])) return false;
  const outcome = operation.outcome;
  if (!outcome || typeof outcome !== 'object' || Array.isArray(outcome)) return false;
  const result = outcome as Record<string, unknown>;
  if (result.state === 'cancelled') return exactKeys(result, ['state']);
  if (result.state === 'joined') return ['join','join_private','reconnect'].includes(operation.kind as string) && exactKeys(result, ['state', 'login']) && login(result.login);
  if (result.state === 'synced') return operation.kind === 'sync' && exactKeys(result, ['state','accepted'])
    && typeof result.accepted === 'string' && /^(0|[1-9]\d{0,2})$/.test(result.accepted) && (result.accepted.length < 3 || result.accepted <= '400');
  if (result.state === 'forgotten') return operation.kind === 'forget' && exactKeys(result, ['state']);
  if (result.state === 'left') return ['leave','recover_leave'].includes(operation.kind as string)
    && exactKeys(result, ['state','login','credentials']) && (result.login === null || login(result.login))
    && ['removed','not_present','retained','unavailable'].includes(result.credentials as string);
  return exactKeys(result, ['state', 'issue', 'remoteEffect']) && result.state === 'failed'
    && ['none', 'confirmed', 'unknown'].includes(result.remoteEffect as string)
    && (operation.kind !== 'forget' || result.remoteEffect === 'none')
    && (leaderboardIssues as readonly unknown[]).includes(result.issue);
}

function isResetNotificationPreferences(value: unknown): value is ResetNotificationPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prefs = value as Record<string, unknown>;
  if (Object.keys(prefs).length !== 6 || typeof prefs.enabled !== 'boolean' || typeof prefs.quietEnabled !== 'boolean'
    || typeof prefs.timeZone !== 'string' || !/^[A-Za-z0-9_+./-]{1,128}$/.test(prefs.timeZone)
    || typeof prefs.quietStart !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(prefs.quietStart)
    || typeof prefs.quietEnd !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(prefs.quietEnd) || prefs.quietStart === prefs.quietEnd
    || !Array.isArray(prefs.profileOverrides) || prefs.profileOverrides.length > 100) return false;
  const ids = new Set<string>();
  for (const value of prefs.profileOverrides) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const item = value as Record<string, unknown>;
    if (Object.keys(item).length !== 2 || !isUuid(item.profileId) || ids.has(item.profileId) || typeof item.enabled !== 'boolean') return false;
    ids.add(item.profileId);
  }
  return true;
}

function isNotificationPreferences(value: unknown): value is NotificationPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prefs = value as Record<string, unknown>;
  if (Object.keys(prefs).length !== 4 || !isResetNotificationPreferences(prefs.reset)) return false;
  return ['usage', 'authentication', 'collectionFailure'].every(key => {
    const value = prefs[key];
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const preference = value as Record<string, unknown>;
    return Object.keys(preference).length === 2 && typeof preference.enabled === 'boolean'
      && isResetNotificationPreferences({ ...(prefs.reset as ResetNotificationPreferences), enabled: preference.enabled, profileOverrides: preference.profileOverrides });
  });
}

function isSavedAlertHistory(value: unknown): value is SavedAlertHistory {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const history = value as Record<string, unknown>;
  if (Object.keys(history).length !== 2 || !Array.isArray(history.events) || history.events.length > 100 || typeof history.truncated !== 'boolean'
    || (history.truncated && history.events.length !== 100)) return false;
  const ids = new Set<string>();
  for (const item of history.events) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const event = item as Record<string, unknown>;
    if (!isUuid(event.id) || ids.has(event.id) || !isUuid(event.profileId)
      || typeof event.profileLabel !== 'string' || Array.from(event.profileLabel).length < 1 || Array.from(event.profileLabel).length > 100
      || /[\u0000-\u001f\u007f-\u009f]/u.test(event.profileLabel)
      || !isUtcTimestamp(event.evidenceAtUtc) || (event.sourceKind !== 'official_artifact' && event.sourceKind !== 'test_fixture')
      || typeof event.deliveryState !== 'string' || !['recorded', 'queued', 'submitted', 'failed', 'suppressed', 'uncertain', 'covered'].includes(event.deliveryState)) return false;
    if (event.kind === 'authentication_required' || event.kind === 'collection_failure') {
      if (Object.keys(event).length !== 7 || event.deliveryState === 'covered') return false;
    } else if (event.kind === 'quota_reset' || event.kind === 'quota_threshold') {
      if (Object.keys(event).length !== 12 || !isUuid(event.evidenceRunId)
        || (event.kind === 'quota_reset' ? event.thresholdPercent !== null || event.deliveryState === 'covered' : ![80, 90, 100].includes(event.thresholdPercent as number) || (event.thresholdPercent === 100 && event.deliveryState === 'covered'))
        || !quotaText(event.limitId, 128) || (event.windowRole !== 'primary' && event.windowRole !== 'secondary')
        || !Number.isSafeInteger(event.windowDurationMins) || (event.windowDurationMins as number) < 1) return false;
    } else return false;
    ids.add(event.id);
  }
  return true;
}

function isActivityHistoryPage(value: unknown): value is ActivityHistoryPage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const page = value as Record<string, unknown>;
  if (Object.keys(page).length !== 3 || !isUuid(page.profileId) || !Array.isArray(page.entries) || page.entries.length > 20
    || !(page.nextBeforeRunId === null || isUuid(page.nextBeforeRunId))) return false;
  const ids = new Set<string>();
  let previous: { observedAtUtc: string; collectionRunId: string } | null = null;
  for (const value of page.entries) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const row = value as Record<string, unknown>;
    if (Object.keys(row).length !== 11 || row.profileId !== page.profileId || !isUuid(row.bindingId) || !isUuid(row.collectionRunId)
      || ids.has(row.collectionRunId) || !isUtcTimestamp(row.observedAtUtc) || !quotaText(row.providerVersion, 80)
      || !isReadingAudit(row.audit, row.providerVersion, row.observedAtUtc)
      || (row.sourceKind !== 'official_artifact' && row.sourceKind !== 'test_fixture')
      || row.sourceScope !== 'account_activity_with_unknown_application_scope' || row.coverage !== 'unknown'
      || !isActivitySummary(row.summary) || !['unavailable', 'empty', 'returned'].includes(row.dailyBucketsState as string)) return false;
    if (previous && (previous.observedAtUtc < row.observedAtUtc
      || previous.observedAtUtc === row.observedAtUtc && previous.collectionRunId <= row.collectionRunId)) return false;
    previous = { observedAtUtc: row.observedAtUtc as string, collectionRunId: row.collectionRunId as string };
    ids.add(row.collectionRunId);
  }
  return page.nextBeforeRunId === null || page.entries.length === 20 && page.nextBeforeRunId === (page.entries.at(-1) as ActivityHistoryEntry).collectionRunId;
}

function isQuotaHistoryPage(value: unknown): value is QuotaHistoryPage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const page = value as Record<string, unknown>;
  if (Object.keys(page).length !== 3 || !isUuid(page.profileId) || !Array.isArray(page.entries) || page.entries.length > 20
    || !(page.nextBeforeRunId === null || isUuid(page.nextBeforeRunId))) return false;
  const ids = new Set<string>();
  let previous: { observedAtUtc: string; collectionRunId: string } | null = null;
  for (const entry of page.entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    const row = entry as Record<string, unknown>;
    if (Object.keys(row).length !== 8 || row.profileId !== page.profileId || !isUuid(row.bindingId) || !isUuid(row.collectionRunId)
      || ids.has(row.collectionRunId) || !isUtcTimestamp(row.observedAtUtc) || !quotaText(row.providerVersion, 80)
      || !isReadingAudit(row.audit, row.providerVersion, row.observedAtUtc)
      || (row.sourceKind !== 'official_artifact' && row.sourceKind !== 'test_fixture') || !Array.isArray(row.limits) || row.limits.length > 64) return false;
    if (previous && (row.observedAtUtc > previous.observedAtUtc || (row.observedAtUtc === previous.observedAtUtc && row.collectionRunId >= previous.collectionRunId))) return false;
    previous = { observedAtUtc: row.observedAtUtc, collectionRunId: row.collectionRunId };
    ids.add(row.collectionRunId);
    const limits = new Set<string>();
    for (const limit of row.limits) {
      if (!limit || typeof limit !== 'object' || Array.isArray(limit)) return false;
      const item = limit as Record<string, unknown>;
      if (Object.keys(item).length !== 4 || !quotaText(item.limitId, 128) || limits.has(item.limitId)
        || !(item.limitName === null || quotaText(item.limitName, 256)) || !isQuotaWindow(item.primary) || !isQuotaWindow(item.secondary)) return false;
      limits.add(item.limitId);
    }
  }
  return page.nextBeforeRunId === null || (page.entries.length === 20 && page.nextBeforeRunId === page.entries.at(-1)?.collectionRunId);
}

function isDisplayScale(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length === 1 && [90, 100, 110, 125, 150, 175, 200].includes(record.percent as number);
}
function isProfilePlan(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length === 3 && isUuid(record.profileId) && isUuid(record.bindingId)
    && (record.plan === null || (typeof record.plan === 'string' && record.plan.length > 0 && record.plan.length <= 64 && !/\p{Cc}/u.test(record.plan)));
}

function isMonitoringState(value: unknown): value is MonitoringState {
  return value === 'stopped' || value === 'running' || value === 'paused';
}
export function isMonitoringStatus(value: unknown): value is MonitoringStatus {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 3 || !isMonitoringState(v.state) || !isUuid(v.readingRevision) || !Array.isArray(v.profiles)) return false;
  const ids = new Set<string>();
  return v.profiles.every(value => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const p = value as Record<string, unknown>;
    if ((Object.keys(p).length !== 6 && !(Object.keys(p).length === 8 && (p.queue === null || p.queue === 'queued' || p.queue === 'delayed')
      && Number.isSafeInteger(p.intervalSeconds) && Number(p.intervalSeconds) >= 60)) || !isUuid(p.profileId) || ids.has(p.profileId) || !isMonitoringState(p.state)
      || typeof p.eligible !== 'boolean' || typeof p.readingActive !== 'boolean'
      || !(p.issue === null || ['sign_in_required', 'account_changed', 'source_changed', 'profile_unavailable', 'unsupported', 'storage_unavailable', 'provider_error'].includes(p.issue as string))
      || !(p.nextReadInSeconds === null || (Number.isInteger(p.nextReadInSeconds) && Number(p.nextReadInSeconds) >= 0 && Number(p.nextReadInSeconds) <= 4320))) return false;
    ids.add(p.profileId); return true;
  });
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
}

function isWideCount(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,19})$/.test(value);
}

function isUtcTimestamp(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

const ADAPTER_VERSIONS: Record<string, { adapter: ReadingEvidenceRecord['adapterId']; level: 'official' | 'unofficial' }> = {
  statusLine: { adapter: 'claude_status_line', level: 'official' },
  'agy-cli': { adapter: 'antigravity_cli', level: 'unofficial' },
  'key-api': { adapter: 'key_api', level: 'official' },
  'copilot-api': { adapter: 'github_copilot_device', level: 'unofficial' },
  'kiro-cli': { adapter: 'kiro_cli', level: 'unofficial' },
  'openrouter-api': { adapter: 'openrouter_credits', level: 'official' },
  'glm-api': { adapter: 'glm_quota', level: 'unofficial' },
  'deepseek-api': { adapter: 'deepseek_balance', level: 'official' },
  'kimi-api': { adapter: 'kimi_balance', level: 'official' },
  'minimax-api': { adapter: 'minimax_token_plan', level: 'unofficial' },
  'cline-api': { adapter: 'cline_pass', level: 'unofficial' },
};

function isEvidenceObservation(version: unknown, observedAt: unknown): boolean {
  if (typeof version !== 'string' || version.length > 32
    || !isUtcTimestamp(observedAt) || observedAt.startsWith('0000-')) return false;
  if (Object.hasOwn(ADAPTER_VERSIONS, version)) return true;
  const parts = version.split('.');
  return parts.length === 3 && parts.every(part => /^[0-9]+$/.test(part) && Number(part) <= 4294967295);
}

function isReadingEvidenceRecord(value: unknown): value is ReadingEvidenceRecord {
  const v = value as ReadingEvidenceRecord;
  if (!exactKeys(value, ['runId', 'method', 'adapterId', 'adapterRevision', 'sourceLevel', 'readingStatus', 'sourceKind', 'providerVersion', 'observedAtUtc', 'projectionVersion', 'redactedResponseHash', 'formatFingerprint', 'checkResults', 'comparisonResult', 'unusedFields'])) return false;
  const mapped = Object.hasOwn(ADAPTER_VERSIONS, v.providerVersion) ? ADAPTER_VERSIONS[v.providerVersion] : undefined;
  const adapter = mapped?.adapter ?? 'codex_app_server';
  const expectedChecks = adapter === 'codex_app_server' ? evidenceChecks : ['response_fields'];
  const level = mapped?.level ?? 'official';
  if (!isUuid(v.runId) || !['activity', 'quota'].includes(v.method) || v.adapterId !== adapter
    || (adapter !== 'codex_app_server' && v.method !== 'quota')
    || !Number.isInteger(v.adapterRevision) || v.adapterRevision < 1 || v.adapterRevision > 65535
    || v.sourceLevel !== level || v.readingStatus !== level || !['official_artifact', 'test_fixture'].includes(v.sourceKind)
    || !isEvidenceObservation(v.providerVersion, v.observedAtUtc) || v.projectionVersion !== 1 || v.comparisonResult !== 'not_performed'
    || typeof v.redactedResponseHash !== 'string' || !/^[0-9a-f]{64}$/.test(v.redactedResponseHash)
    || typeof v.formatFingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(v.formatFingerprint)
    || !Array.isArray(v.checkResults) || v.checkResults.length !== expectedChecks.length
    || !v.checkResults.every((check, index) => exactKeys(check, ['id', 'result']) && check.id === expectedChecks[index] && check.result === 'passed')
    || !Array.isArray(v.unusedFields) || v.unusedFields.length > evidenceLocations.length) return false;
  const allowed = v.method === 'activity' ? evidenceLocations.slice(0, 3) : evidenceLocations.slice(3);
  let previous = -1, count = 0;
  for (const field of v.unusedFields) {
    if (!exactKeys(field, ['location', 'fieldCount']) || !allowed.includes(field.location)
      || !Number.isInteger(field.fieldCount) || field.fieldCount < 1 || field.fieldCount > 1048576) return false;
    const position = evidenceLocations.indexOf(field.location);
    if (position <= previous) return false;
    previous = position; count += field.fieldCount;
  }
  return count <= 1048576;
}

function isProfileReadingEvidence(value: unknown): value is ProfileReadingEvidence | null {
  if (value === null) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as ProfileReadingEvidence;
  if (v.availability === 'complete') return exactKeys(v, ['profileId', 'availability', 'record']) && isUuid(v.profileId) && isReadingEvidenceRecord(v.record);
  return v.availability === 'legacy_gap' && exactKeys(v, ['profileId', 'availability', 'runId', 'method']) && isUuid(v.profileId) && isUuid(v.runId) && ['activity', 'quota'].includes(v.method);
}

function isActivityAssociationReview(value: unknown): value is ProfileActivityAssociationReview {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const descriptor = (value: unknown): boolean => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const d = value as Record<string, unknown>;
    const text = (value: unknown, maximum: number) => quotaText(value, maximum) && new TextEncoder().encode(value as string).length <= maximum;
    return Object.keys(d).length === 2 && text(d.email, 254) && (d.plan === null || text(d.plan, 64));
  };
  return Object.keys(v).length === 8 && isUuid(v.reviewId) && isUuid(v.profileId) && isUuid(v.approvalId)
    && isUtcTimestamp(v.observedAtUtc) && descriptor(v.previous) && descriptor(v.current)
    && typeof v.homeChanged === 'boolean' && v.identityConfidence === 'provisional';
}
function isProfileRefreshStatus(value: unknown): value is ProfileRefreshStatus {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 2 && isUuid(v.profileId)
    && Number.isInteger(v.retryAfterSeconds) && Number(v.retryAfterSeconds) >= 0 && Number(v.retryAfterSeconds) <= 4320;
}

function isProfileCollectionOutcome(value: unknown): value is ProfileCollectionOutcome {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const reading = (value: unknown): value is CollectionReading | null => {
    if (value === null) return true;
    if (typeof value !== 'object' || Array.isArray(value)) return false;
    const r = value as Record<string, unknown>;
    return Object.keys(r).length === 3 && isUuid(r.bindingId) && isUuid(r.collectionRunId) && isUtcTimestamp(r.observedAtUtc);
  };
  if (Object.keys(v).length !== 11 || !isQuotaBinding(v, v.accepted === true)
    || !quotaText(v.providerVersion, 80) || v.identityConfidence !== 'provisional' || v.verifiedIdentityKey !== null
    || !reading(v.quota) || !reading(v.activity) || v.accepted !== (v.quota !== null || v.activity !== null)) return false;
  return !(v.quota && v.activity) || (v.quota.bindingId === v.activity.bindingId && v.quota.collectionRunId !== v.activity.collectionRunId);
}

function isProfileQuotaRequest(value: unknown): value is ProfileQuotaRequest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 6 && isQuotaBinding(v);
}
function isQuotaBinding(v: Record<string, unknown>, accepted: false | true = false): boolean {
  return isUuid(v.profileId) && isUuid(v.requestId) && isUuid(v.approvalId)
    && (v.sourceKind === 'official_artifact' || v.sourceKind === 'test_fixture')
    && isMonitoringState(v.monitoring) && v.accepted === accepted;
}
function quotaText(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.length <= maximum && value.trim().length > 0 && !/\p{Cc}/u.test(value);
}
const resetOffsets = new WeakMap<SavedQuotaWindow, number>();
export function resetDeadlineMs(value: SavedQuotaWindow) {
  return value.resetsAtUnix === null ? null : value.resetsAtUnix * 1000 + (resetOffsets.get(value) ?? 0);
}

function isWindowPace(value: unknown): value is WindowPace {
  const keys = ['state', 'evenPaceBp', 'rateBpPerHour', 'projectedUsedBp'];
  if (!exactKeys(value, keys) && !(exactKeys(value, [...keys, 'evaluatedAtMs']) && Number.isSafeInteger(value.evaluatedAtMs))) return false;
  const nullableBp = (n: unknown) => n === null || Number.isSafeInteger(n);
  return ['idle', 'on_pace', 'fast_burn', 'not_available'].includes(value.state as string)
    && nullableBp(value.evenPaceBp)
    && nullableBp(value.rateBpPerHour)
    && nullableBp(value.projectedUsedBp);
}
function isRosterLayout(value: unknown): value is RosterLayout | null {
  if (value === null) return true;
  if (!exactKeys(value, ['hidden', 'order', 'direction'])) return false;
  const idList = (list: unknown) => Array.isArray(list) && list.length <= 2048 && list.every(isUuid);
  return idList(value.hidden) && idList(value.order) && (value.direction === 'left' || value.direction === 'used');
}
function isQuotaWindow(value: unknown, saved = false): value is QuotaWindow | null {
  if (value === null) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  const validCount = saved ? keys.length === 6 || (keys.length === 7 && Object.hasOwn(v, 'pace')) : keys.length === 5;
  return validCount
    && (!saved || v.resetState === 'expected' || v.resetState === 'due' || v.resetState === 'unconfirmed' || v.resetState === 'confirmed')
    && (!saved || !Object.hasOwn(v, 'pace') || isWindowPace(v.pace))
    && Number.isInteger(v.usedPercent) && Number(v.usedPercent) >= 0 && Number(v.usedPercent) <= 100
    && Number.isInteger(v.derivedRemainingPercent) && Number(v.derivedRemainingPercent) >= 0 && Number(v.derivedRemainingPercent) <= 100
    && (v.windowDurationMins === null || (Number.isSafeInteger(v.windowDurationMins) && Number(v.windowDurationMins) > 0))
    && (v.resetsAtUnix === null || (Number.isSafeInteger(v.resetsAtUnix) && Number(v.resetsAtUnix) >= -62135596800 && Number(v.resetsAtUnix) <= 253402300799))
    && quotaText(v.label, 128);
}
function isResetCreditCount(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value.trim() === value && /^(0|[1-9][0-9]{0,18})$/.test(value)
    && (value.length < 19 || value <= '9223372036854775807'));
}
function isResetCreditDetails(value: unknown): value is ResetCreditDetail[] | null {
  if (value === null) return true;
  if (!Array.isArray(value) || value.length > 32) return false;
  return value.every(row => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return false;
    const v = row as Record<string, unknown>;
    return Object.keys(v).length === 4
      && (v.title === null || (quotaText(v.title, 256) && new TextEncoder().encode(v.title).length <= 256))
      && typeof v.status === 'string' && ['available', 'redeeming', 'redeemed', 'unknown'].includes(v.status)
      && Number.isSafeInteger(v.grantedAtUnix) && Number(v.grantedAtUnix) >= -62135596800 && Number(v.grantedAtUnix) <= 253402300799
      && (v.expiresAtUnix === null || (Number.isSafeInteger(v.expiresAtUnix) && Number(v.expiresAtUnix) >= -62135596800 && Number(v.expiresAtUnix) <= 253402300799));
  });
}
function isProfileQuotaSavedRead(value: unknown): value is ProfileQuotaSavedRead {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 15 && isQuotaBinding(v, true) && isUuid(v.bindingId) && isUuid(v.collectionRunId) && isQuotaValues(v);
}
export function isSavedProfileQuota(value: unknown): value is SavedProfileQuota | null {
  if (value === null) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 17 && isUuid(v.profileId) && isUuid(v.bindingId) && isUuid(v.collectionRunId)
    && isReadingAudit(v.audit, v.providerVersion, v.observedAtUtc)
    && (v.sourceKind === 'official_artifact' || v.sourceKind === 'test_fixture') && v.accepted === true && isMonitoringState(v.monitoring)
    && v.coverage === 'unknown' && v.scope === 'account_quota_with_unknown_application_scope' && isActivityFreshness(v.freshness) && isQuotaValues(v, true);
}
function isQuotaValues(v: Record<string, unknown>, saved = false): boolean {
  if (!quotaText(v.providerVersion, 80) || !isUtcTimestamp(v.observedAtUtc)
    || v.identityConfidence !== 'provisional' || v.verifiedIdentityKey !== null || !isResetCreditCount(v.availableResetCredits) || !isResetCreditDetails(v.resetCreditDetails) || !Array.isArray(v.limits) || v.limits.length > 64) return false;
  const ids = new Set<string>();
  return v.limits.every(value => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const limit = value as Record<string, unknown>;
    if (Object.keys(limit).length !== 7 || !quotaText(limit.limitId, 128) || ids.has(limit.limitId)
      || !(limit.limitName === null || quotaText(limit.limitName, 256))
      || !(limit.reachedType === null || quotaText(limit.reachedType, 128))
      || !(limit.monthlyCreditLimit === null || (quotaText(limit.monthlyCreditLimit, 256) && new TextEncoder().encode(limit.monthlyCreditLimit).length <= 256))
      || !(limit.spendControlReached === null || typeof limit.spendControlReached === 'boolean')
      || !isQuotaWindow(limit.primary, saved) || !isQuotaWindow(limit.secondary, saved)) return false;
    ids.add(limit.limitId); return true;
  });
}


function isActivitySummary(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const summary = value as Record<string, unknown>;
  return Object.keys(summary).length === 5 && ['lifetimeTokens', 'peakDailyTokens', 'longestRunningTurnSec', 'currentStreakDays', 'longestStreakDays'].every(key => isResetCreditCount(summary[key]));
}
function isActivitySource(v: Record<string, unknown>): boolean {
  return quotaText(v.providerVersion, 80) && isUtcTimestamp(v.observedAtUtc) && v.identityConfidence === 'provisional'
    && v.verifiedIdentityKey === null && v.coverage === 'unknown' && v.scope === 'account_activity_with_unknown_application_scope'
    && isActivitySummary(v.summary);
}
function isProviderDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function isActivityFreshness(value: unknown): value is ActivityFreshness { return value === 'unknown' || value === 'fresh' || value === 'stale'; }
function isProfileActivitySavedRead(value: unknown): value is ProfileActivitySavedRead {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 16 || !isQuotaBinding(v, true) || !isActivitySource(v) || !isUuid(v.collectionRunId) || !isUuid(v.bindingId)) return false;
  if (v.dailyUsageBuckets === null) return true;
  if (!Array.isArray(v.dailyUsageBuckets) || v.dailyUsageBuckets.length > 4096) return false;
  const dates = new Set<string>();
  return v.dailyUsageBuckets.every(row => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return false;
    const bucket = row as Record<string, unknown>;
    if (Object.keys(bucket).length !== 2 || !isProviderDate(bucket.startDate) || dates.has(bucket.startDate)
      || !isResetCreditCount(bucket.tokens) || bucket.tokens === null) return false;
    dates.add(bucket.startDate); return true;
  });
}
function isCombinedHeatmapEligibility(value: unknown): value is CombinedHeatmapEligibility {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 3 || v.status !== 'unavailable' || !Array.isArray(v.includedProfileIds) || v.includedProfileIds.length !== 0 || !Array.isArray(v.exclusions)) return false;
  const seen = new Set();
  return v.exclusions.every(value => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const e = value as Record<string, unknown>;
    if (Object.keys(e).length !== 2 || !isUuid(e.profileId) || seen.has(e.profileId) || !['not_connected','activity_unavailable','identity_unverified'].includes(String(e.reason))) return false;
    seen.add(e.profileId); return true;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function matchesActivitySelection(value: ActivityDashboard, args: unknown): boolean {
  if (!isRecord(args) || !Array.isArray(args.profileIds) || !args.profileIds.length
    || value.view !== args.view || value.mode !== args.mode || value.periodStart !== args.startDate || value.periodEnd !== args.endDate) return false;
  const ids = [...value.members,...value.exclusions].map(m => m.profileId);
  return ids.length === args.profileIds.length && args.profileIds.every(id => isUuid(id) && ids.includes(id));
}
function isActivityDashboard(value: unknown): value is ActivityDashboard {
  if (!isRecord(value)) return false;
  const v = value;
  const count = (n: unknown): n is string | null => n === null || typeof n === 'string' && /^(0|[1-9][0-9]{0,38})$/.test(n) && BigInt(n) <= 340282366920938463463374607431768211455n;
  const integer = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
  if (Object.keys(v).length !== 15 || !['individual','verified','profile_sum'].includes(String(v.view))
    || !['available','unavailable'].includes(String(v.status)) || !['daily','weekly','cumulative'].includes(String(v.mode))
    || !isProviderDate(v.periodStart) || !isProviderDate(v.periodEnd) || v.periodStart > v.periodEnd
    || (Date.parse(v.periodEnd) - Date.parse(v.periodStart)) / 86400000 >= 365
    || !['official_artifact','test_fixture','unverified'].includes(String(v.sourceKind))
    || !(v.observedAtUtc === null || isUtcTimestamp(v.observedAtUtc)) || typeof v.scopeVerified !== 'boolean'
    || !count(v.totalTokens) || !count(v.scaleMaximum) || !integer(v.knownContributions,Number.MAX_SAFE_INTEGER) || !integer(v.expectedContributions,Number.MAX_SAFE_INTEGER)
    || v.knownContributions > v.expectedContributions || !Array.isArray(v.members)
    || !Array.isArray(v.exclusions) || !Array.isArray(v.cells) || v.cells.length > 365
    || (v.view === 'verified' && v.status === 'available' && !v.scopeVerified)
    || (v.status === 'available' ? v.members.length === 0 || v.observedAtUtc === null : v.members.length !== 0 || v.cells.length !== 0 || v.totalTokens !== null)) return false;
  const ids = new Set<string>();
  if (!v.members.every(m => {
    if (!isRecord(m) || Object.keys(m).length !== 10 || !isUuid(m.profileId) || ids.has(m.profileId)
      || typeof m.label !== 'string' || !m.label.trim() || m.label.length > 256 || !count(m.tokens)
      || !(m.shareBasisPoints === null || integer(m.shareBasisPoints,10000)) || !integer(m.knownDays,365)
      || !['official_artifact','test_fixture'].includes(String(m.sourceKind)) || typeof m.scope !== 'string' || m.scope.length > 256
      || !isUtcTimestamp(m.observedAtUtc) || !isUuid(m.bindingId) || !isUuid(m.collectionRunId)
      || (m.tokens === null ? m.knownDays !== 0 || m.shareBasisPoints !== null : m.knownDays === 0)) return false;
    ids.add(m.profileId); return true;
  }) || !v.exclusions.every(e => {
    if (!isRecord(e) || Object.keys(e).length !== 2 || !isUuid(e.profileId) || ids.has(e.profileId)
      || !['archived','not_connected','activity_unavailable','truncated_history','identity_unverified','scope_unverified','incompatible_scope','duplicate_identity'].includes(String(e.reason))) return false;
    ids.add(e.profileId); return true;
  })) return false;
  if (v.view === 'individual' && ids.size !== 1) return false;
  const members = v.members as ActivityDashboard['members'];
  const reported = members.filter(m => m.tokens !== null);
  const sum = reported.reduce((n,m) => n + BigInt(m.tokens!),0n);
  if ((reported.length === 0 ? v.totalTokens !== null : v.totalTokens !== sum.toString())
    || v.knownContributions !== members.reduce((n,m) => n + m.knownDays,0)
    || v.expectedContributions !== ((Date.parse(v.periodEnd) - Date.parse(v.periodStart)) / 86400000 + 1) * members.length
    || (sum > 0n ? reported.some(m => m.shareBasisPoints === null) || reported.reduce((n,m) => n + m.shareBasisPoints!,0) !== 10000 : members.some(m => m.shareBasisPoints !== null))) return false;
  let last = '';
  return v.cells.every(c => {
    if (!isRecord(c) || Object.keys(c).length !== 10 || !isProviderDate(c.startDate) || !isProviderDate(c.endDate) || c.startDate > c.endDate || c.startDate <= last
      || !count(c.tokens) || !integer(c.level,4) || !integer(c.knownDays,365) || !integer(c.expectedDays,365) || c.expectedDays < 1 || c.knownDays > c.expectedDays
      || !integer(c.knownContributions,Number.MAX_SAFE_INTEGER) || !integer(c.expectedContributions,Number.MAX_SAFE_INTEGER) || c.expectedContributions < 1 || c.knownContributions > c.expectedContributions
      || c.expectedContributions !== c.expectedDays * members.length
      || !(c.observedAtUtc === null || isUtcTimestamp(c.observedAtUtc)) || !isActivityFreshness(c.freshness)
      || (c.tokens === null ? c.level !== 0 || c.knownDays !== 0 || c.knownContributions !== 0 : c.knownDays === 0 || c.observedAtUtc === null)
      || (c.tokens === '0' && c.level !== 0) || (c.tokens !== null && c.tokens !== '0' && c.level === 0)) return false;
    last = c.startDate; return true;
  });
}

function isSavedProfileHeatmap(value: unknown): value is SavedProfileHeatmap | null {
  if (value === null) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const count = (value: unknown): value is string | null => value === null || typeof value === 'string' && /^(0|[1-9][0-9]{0,38})$/.test(value) && (value.length < 39 || value <= '340282366920938463463374607431768211455');
  if (Object.keys(v).length !== 12 || !isUuid(v.profileId) || !isUuid(v.bindingId) || !isUuid(v.collectionRunId)
    || !['official_artifact', 'test_fixture'].includes(String(v.sourceKind)) || v.coverage !== 'unknown'
    || v.scope !== 'account_activity_with_unknown_application_scope' || !isUtcTimestamp(v.observedAtUtc)
    || !['daily', 'weekly', 'cumulative'].includes(String(v.mode)) || !isProviderDate(v.periodStart) || !isProviderDate(v.periodEnd)
    || v.periodStart > v.periodEnd || !count(v.scaleMaximum) || !Array.isArray(v.cells) || v.cells.length > 365) return false;
  let last = '';
  return v.cells.every(value => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const c = value as Record<string, unknown>;
    if (Object.keys(c).length !== 8 || !isProviderDate(c.startDate) || !isProviderDate(c.endDate) || c.startDate > c.endDate || c.startDate <= last
      || !count(c.tokens) || !Number.isInteger(c.level) || Number(c.level) < 0 || Number(c.level) > 4
      || !Number.isInteger(c.knownDays) || !Number.isInteger(c.expectedDays) || Number(c.knownDays) < 0 || Number(c.expectedDays) < 1
      || Number(c.expectedDays) > 365 || Number(c.knownDays) > Number(c.expectedDays)
      || !(c.observedAtUtc === null || isUtcTimestamp(c.observedAtUtc)) || !isActivityFreshness(c.freshness)
      || (c.tokens === null ? c.level !== 0 || c.knownDays !== 0 : c.knownDays === 0 || c.observedAtUtc === null)
      || (c.tokens === '0' && c.level !== 0) || (c.tokens !== null && c.tokens !== '0' && c.level === 0)) return false;
    last = c.startDate;
    return true;
  });
}

function isReadingAudit(value: unknown, version: unknown, observedAt: unknown): value is ReadingAudit {
  if (exactKeys(value, ['availability'])) return value.availability === 'legacy_gap';
  const expectedLevel = typeof version === 'string' && Object.hasOwn(ADAPTER_VERSIONS, version) ? ADAPTER_VERSIONS[version]!.level : 'official';
  return exactKeys(value, ['availability', 'readingStatus', 'sourceLevel'])
    && value.availability === 'complete' && value.readingStatus === expectedLevel && value.sourceLevel === value.readingStatus
    && isEvidenceObservation(version, observedAt);
}

function isSavedProfileActivity(value: unknown): value is SavedProfileActivity | null {
  if (value === null) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 19 || !isUuid(v.profileId) || !isUuid(v.bindingId) || !isUuid(v.collectionRunId)
    || !isReadingAudit(v.audit, v.providerVersion, v.observedAtUtc)
    || !(v.sourceKind === 'official_artifact' || v.sourceKind === 'test_fixture') || !isMonitoringState(v.monitoring) || v.accepted !== true
    || !isActivitySource(v) || !isActivityFreshness(v.freshness) || !(v.dailyState === 'unavailable' || v.dailyState === 'empty' || v.dailyState === 'returned')
    || typeof v.dailyTruncated !== 'boolean' || !Array.isArray(v.dailyUsageBuckets) || v.dailyUsageBuckets.length > 4096) return false;
  const dates = new Set<string>();
  type Observation = Pick<SavedProfileActivity, 'bindingId' | 'providerVersion' | 'sourceKind' | 'observedAtUtc' | 'audit'>;
  const observations = new Map<string, Observation>([[v.collectionRunId, value as SavedProfileActivity]]);
  if (!v.dailyUsageBuckets.every(row => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return false;
    const bucket = row as Record<string, unknown>;
    if (Object.keys(bucket).length !== 9 || !isProviderDate(bucket.date) || dates.has(bucket.date) || !isResetCreditCount(bucket.tokens)
      || bucket.tokens === null || !isUtcTimestamp(bucket.observedAtUtc) || !isActivityFreshness(bucket.freshness)
      || !isUuid(bucket.bindingId) || !isUuid(bucket.collectionRunId) || !quotaText(bucket.providerVersion, 80)
      || (bucket.sourceKind !== 'official_artifact' && bucket.sourceKind !== 'test_fixture')
      || !isReadingAudit(bucket.audit, bucket.providerVersion, bucket.observedAtUtc)) return false;
    const observation = observations.get(bucket.collectionRunId);
    if (observation && (observation.bindingId !== bucket.bindingId || observation.providerVersion !== bucket.providerVersion
      || observation.sourceKind !== bucket.sourceKind || observation.observedAtUtc !== bucket.observedAtUtc
      || observation.audit.availability !== bucket.audit.availability)) return false;
    if (!observation) observations.set(bucket.collectionRunId, {
      bindingId: bucket.bindingId, providerVersion: bucket.providerVersion,
      sourceKind: bucket.sourceKind, observedAtUtc: bucket.observedAtUtc, audit: bucket.audit,
    });
    dates.add(bucket.date); return true;
  })) return false;
  if (typeof v.dailyChart !== 'object' || v.dailyChart === null || Array.isArray(v.dailyChart)) return false;
  const chart = v.dailyChart as Record<string, unknown>;
  if (Object.keys(chart).length !== 2 || !isResetCreditCount(chart.maxTokens) || !Array.isArray(chart.bars)
    || chart.bars.length !== v.dailyUsageBuckets.length) return false;
  const buckets = v.dailyUsageBuckets as SavedProfileActivity['dailyUsageBuckets'];
  const maximum = chart.maxTokens;
  if (buckets.length === 0) return maximum === null;
  if (maximum === null || !buckets.some(bucket => bucket.tokens === maximum)) return false;
  return chart.bars.every((value, index) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const bar = value as Record<string, unknown>, bucket = buckets[index]!;
    if (Object.keys(bar).length !== 2 || !isProviderDate(bar.date) || bar.date !== bucket.date
      || !Number.isInteger(bar.heightBasisPoints) || Number(bar.heightBasisPoints) < 0 || Number(bar.heightBasisPoints) > 10000
      || bucket.tokens.length > maximum.length || (bucket.tokens.length === maximum.length && bucket.tokens > maximum)) return false;
    if (bucket.tokens === '0') return bar.heightBasisPoints === 0;
    return bucket.tokens !== maximum || bar.heightBasisPoints === 10000;
  });
}

function isProviderExecutableDiscovery(value: unknown): value is ProviderExecutableDiscovery {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 2 || typeof v.truncated !== 'boolean'
    || !Array.isArray(v.candidates) || v.candidates.length > 16) return false;
  const paths = new Set<string>();
  return v.candidates.every(item => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return false;
    const c = item as Record<string, unknown>;
    if (Object.keys(c).length !== 2 || typeof c.path !== 'string' || !c.path.startsWith('/')
      || c.path.length > 4096 || /\p{Cc}/u.test(c.path) || paths.has(c.path)
      || typeof c.location !== 'string' || !['path', 'standard', 'npm_package'].includes(c.location)) return false;
    paths.add(c.path);
    return true;
  });
}

function isProviderExecutableReview(value: unknown, id: 'candidateId' | 'approvalId'): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return !Object.keys(v).some(key => ![id, 'path', 'fileBytes', 'sha256', 'testedVersion', 'versionChecked', 'sourceVerified', 'sourceKind', 'sourceUrl'].includes(key))
    && isUuid(v[id]) && typeof v.path === 'string' && v.path.length > 0 && v.path.length <= 4096
    && !/\p{Cc}/u.test(v.path) && isWideCount(v.fileBytes) && v.fileBytes !== '0'
    && typeof v.sha256 === 'string' && /^[a-f0-9]{64}$/.test(v.sha256)
    && typeof v.testedVersion === 'string' && v.testedVersion.length <= 80 && /^\d+\.\d+\.\d+$/.test(v.testedVersion)
    && v.versionChecked === false && isProviderSource(v)
    && (id !== 'approvalId' || v.sourceVerified === true);
}

function isProviderSource(v: Record<string, unknown>): boolean {
  if (v.sourceKind === 'unverified') return v.sourceVerified === false && v.sourceUrl === null;
  if (v.sourceKind === 'test_fixture') return v.sourceVerified === true && v.sourceUrl === null;
  if (v.sourceKind !== 'official_artifact' || v.sourceVerified !== true || typeof v.sourceUrl !== 'string') return false;
  try {
    const url = new URL(v.sourceUrl);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
      && ((url.hostname === 'github.com' && url.pathname.startsWith('/openai/codex/releases/'))
        || (url.hostname === 'registry.npmjs.org' && url.pathname.startsWith('/@openai/')));
  } catch { return false; }
}

function isProviderConnectionDiagnostic(value: unknown): value is ProviderConnectionDiagnostic {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return !Object.keys(v).some(key => !['profileId', 'approvalId', 'providerVersion', 'authentication', 'identityConfidence', 'requiresOpenaiAuth', 'checkedAt', 'monitoring', 'persisted', 'sourceKind'].includes(key))
    && isUuid(v.profileId) && isUuid(v.approvalId)
    && typeof v.providerVersion === 'string' && v.providerVersion.length > 0 && v.providerVersion.length <= 80
    && !/\p{Cc}/u.test(v.providerVersion)
    && typeof v.authentication === 'string' && ['authentication_required', 'chatgpt', 'unsupported'].includes(v.authentication)
    && (v.identityConfidence === 'unknown' || (v.authentication === 'chatgpt' && v.identityConfidence === 'provisional'))
    && typeof v.requiresOpenaiAuth === 'boolean' && (v.checkedAt === null || isUtcTimestamp(v.checkedAt))
    && isMonitoringState(v.monitoring) && v.persisted === false
    && (v.sourceKind === 'official_artifact' || v.sourceKind === 'test_fixture');
}

function isProviderLoginAttempt(value: unknown): value is ProviderLoginAttempt {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return !Object.keys(v).some(key => !['profileId', 'attemptId', 'approvalId', 'sourceKind', 'monitoring', 'applicationWaitLimitSeconds'].includes(key))
    && isUuid(v.profileId) && isUuid(v.attemptId) && isUuid(v.approvalId)
    && (v.sourceKind === 'official_artifact' || v.sourceKind === 'test_fixture')
    && isMonitoringState(v.monitoring) && v.applicationWaitLimitSeconds === 900;
}

function isApprovedBrowserLoginUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length > 8192) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:'
      && (parsed.hostname === 'auth.openai.com' || parsed.hostname === 'chatgpt.com')
      && parsed.username === '' && parsed.password === '' && parsed.port === '';
  } catch { return false; }
}

function isProviderLoginPrompt(value: unknown): value is ProviderLoginPrompt {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => !['profileId', 'attemptId', 'verificationUrl', 'userCode', 'sourceKind', 'applicationWaitLimitSeconds'].includes(key))
    || !isUuid(v.profileId) || !isUuid(v.attemptId)
    || (v.sourceKind !== 'official_artifact' && v.sourceKind !== 'test_fixture')
    || v.applicationWaitLimitSeconds !== 900
    || typeof v.userCode !== 'string') return false;
  if (v.userCode === '') return isApprovedBrowserLoginUrl(v.verificationUrl);
  return v.verificationUrl === 'https://auth.openai.com/codex/device'
    && v.userCode.length > 0 && v.userCode.length <= 64
    && /^[\x20-\x7e]+$/.test(v.userCode) && v.userCode.trim().length > 0;
}

function isProviderLoginDiagnostic(value: unknown): value is ProviderLoginDiagnostic {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return isProviderConnectionDiagnostic({ ...v, persisted: false }) && v.persisted === true
    && v.authentication === 'chatgpt' && isUtcTimestamp(v.checkedAt);
}

function isProviderLoginCompletion(value: unknown): value is ProviderLoginCompletion {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 2 && isUuid(v.attemptId)
    && isProviderLoginDiagnostic(v.diagnostic);
}

function isRestoreCheckpointList(value: unknown): value is RestoreCheckpointList {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => !['checkpoints', 'truncated'].includes(key))
    || typeof v.truncated !== 'boolean' || !Array.isArray(v.checkpoints) || v.checkpoints.length > 100) return false;
  const ids = new Set<string>();
  return v.checkpoints.every(item => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return false;
    const c = item as Record<string, unknown>;
    if (Object.keys(c).some(key => !['id', 'fileBytes', 'modifiedAt'].includes(key))
      || !isUuid(c.id) || ids.has(c.id) || !isWideCount(c.fileBytes) || c.fileBytes === '0') return false;
    if (c.modifiedAt !== null && !isUtcTimestamp(c.modifiedAt)) return false;
    ids.add(c.id);
    return true;
  });
}

function isCheckpointRestorePreview(value: unknown): value is CheckpointRestorePreview {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => !['checkpointId', 'previewId', 'current', 'incoming', 'checkpoint', 'restoreAvailable', 'projectNames'].includes(key))
    || !isUuid(v.checkpointId)) return false;
  return isRestoreComparison(v);
}

function isRestoreSummary(value: unknown): value is RestoreSummary {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return !Object.keys(v).some(key => !['activeProfiles', 'archivedProfiles', 'accounts'].includes(key))
    && Number.isSafeInteger(v.activeProfiles) && Number(v.activeProfiles) >= 0
    && isWideCount(v.archivedProfiles) && isWideCount(v.accounts);
}

function isRestorePreview(value: unknown): value is RestorePreview {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return !Object.keys(v).some(key => !['previewId', 'fileName', 'current', 'incoming', 'checkpoint', 'restoreAvailable', 'projectNames'].includes(key))
    && isArchiveFileName(v.fileName) && isRestoreComparison(v);
}

function isRestoreComparison(v: Record<string, unknown>): boolean {
  if (!isUuid(v.previewId) || v.restoreAvailable !== true || 'projectNames' in v && typeof v.projectNames !== 'boolean'
    || !isRestoreSummary(v.current) || !isRestoreSummary(v.incoming)
    || typeof v.checkpoint !== 'object' || v.checkpoint === null || Array.isArray(v.checkpoint)) return false;
  const checkpoint = v.checkpoint as Record<string, unknown>;
  return !Object.keys(checkpoint).some(key => !['id', 'fileBytes'].includes(key))
    && isUuid(checkpoint.id) && isWideCount(checkpoint.fileBytes) && checkpoint.fileBytes !== '0';
}

function isRestoreReceipt(value: unknown): value is RestoreReceipt {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => !['applied', 'restored', 'checkpoint', 'monitoring', 'authenticationRequired'].includes(key))
    || v.applied !== true || v.monitoring !== 'stopped' || v.authenticationRequired !== true
    || !isRestoreSummary(v.restored) || typeof v.checkpoint !== 'object'
    || v.checkpoint === null || Array.isArray(v.checkpoint)) return false;
  const checkpoint = v.checkpoint as Record<string, unknown>;
  return !Object.keys(checkpoint).some(key => !['id', 'fileBytes'].includes(key))
    && isUuid(checkpoint.id) && isWideCount(checkpoint.fileBytes) && checkpoint.fileBytes !== '0';
}

function isPreviewCancellation(value: unknown): value is { cancelled: boolean } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 1 && typeof v.cancelled === 'boolean';
}

function isReadingExportReceipt(value: unknown): value is ReadingExportReceipt {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 7
    && Object.keys(v).every(key => ['fileName', 'directory', 'format', 'profileCount', 'rowCount', 'identifiersIncluded', 'exportedAt'].includes(key))
    && (v.format === 'csv' || v.format === 'json')
    && typeof v.fileName === 'string' && !/[\u0000-\u001f\u007f]/.test(v.fileName)
    && new RegExp(`^openusage-readings-[A-Za-z0-9_-]{16,64}\\.${v.format}$`).test(v.fileName)
    && typeof v.directory === 'string' && v.directory.length > 0 && v.directory.length <= 32768 && !/[\u0000-\u001f\u007f]/.test(v.directory)
    && Number.isSafeInteger(v.profileCount) && Number(v.profileCount) >= 1 && Number(v.profileCount) <= 4294967295
    && Number.isInteger(v.rowCount) && Number(v.rowCount) >= 0 && Number(v.rowCount) <= 50000
    && typeof v.identifiersIncluded === 'boolean' && isUtcTimestamp(v.exportedAt);
}

function isApplicationExportReceipt(value: unknown): value is ApplicationExportReceipt {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 8
    && Object.keys(v).every(key => ['fileName', 'directory', 'format', 'schemaVersion', 'tableCount', 'recordCount', 'byteCount', 'exportedAt'].includes(key))
    && v.format === 'json'
    && typeof v.fileName === 'string' && /^openusage-application-[A-Za-z0-9]{16}\.json$/.test(v.fileName)
    && typeof v.directory === 'string' && v.directory.length > 0 && v.directory.length <= 32768 && !/[\u0000-\u001f\u007f]/.test(v.directory)
    && Number.isSafeInteger(v.schemaVersion) && Number(v.schemaVersion) > 0
    && Number.isSafeInteger(v.tableCount) && Number(v.tableCount) > 0 && Number(v.tableCount) <= 1000
    && isWideCount(v.recordCount) && BigInt(v.recordCount) <= 18446744073709551615n
    && isByteCount(v.byteCount) && BigInt(v.byteCount) > 0n && BigInt(v.byteCount) <= 5368709120n
    && isUtcTimestamp(v.exportedAt);
}

function isBackupReceipt(value: unknown): value is BackupReceipt {
  if (typeof value !== 'object' || value === null) return false;
  const receipt = value as Record<string, unknown>;
  return typeof receipt.fileName === 'string' && receipt.fileName.length > 0
    && receipt.fileName.length <= 160 && !/[\\/\0]/.test(receipt.fileName)
    && typeof receipt.directory === 'string' && receipt.directory.length > 0
    && receipt.directory.length <= 32768 && !receipt.directory.includes('\0');
}

function isDeletionResult(value: unknown): value is Bootstrap {
  return isBootstrap(value) && Object.keys(value).length === 8
    && value.storage === 'setup_required' && value.schemaVersion === null && value.activeProfiles === null
    && value.monitoring === 'stopped' && value.theme === 'system'
    && (value.storageIssue === null || value.storageIssue === 'key_store_unavailable');
}

function isBootstrap(value: unknown): value is Bootstrap {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.storage === 'string' && ['setup_required', 'locked', 'ready', 'recovery_required'].includes(v.storage)
    && typeof v.theme === 'string' && ['system', 'light', 'dark'].includes(v.theme)
    && (v.schemaVersion === null || (Number.isSafeInteger(v.schemaVersion) && Number(v.schemaVersion) > 0))
    && (v.activeProfiles === null || (Number.isSafeInteger(v.activeProfiles) && Number(v.activeProfiles) >= 0))
    && isMonitoringState(v.monitoring) && v.provider === 'not_configured'
    && typeof v.keyProtection === 'string'
    && ['os_store', 'key_file', 'unavailable'].includes(v.keyProtection)
    && (v.storageIssue === null || (typeof v.storageIssue === 'string'
      && ['key_store_unavailable', 'missing_key', 'missing_database', 'invalid_key', 'storage_unavailable', 'workspace_in_use', 'local_deletion_incomplete'].includes(v.storageIssue)))
    && (v.storage !== 'ready' || (v.activeProfiles !== null && v.schemaVersion !== null));
}

function isProfileRemovalPreview(value: unknown): value is ProfileRemovalPreview {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const preview = value as Record<string, unknown>;
  return Object.keys(preview).length === 4
    && isUuid(preview.approvalId) && isUuid(preview.profileId)
    && typeof preview.label === 'string' && preview.label.length <= 400
    && Array.from(preview.label).length >= 1 && Array.from(preview.label).length <= 100
    && !/[\u0000-\u001f\u007f-\u009f]/u.test(preview.label)
    && (preview.history === 'archive' || preview.history === 'delete');
}

function isAccountIdentitiesView(value: unknown): value is AccountIdentitiesView {
  if (!exactKeys(value, ['verifiedActivityTokens', 'combinedAccounts', 'logAllocations'])) return false;
  const v = value as Record<string, unknown>;
  const dec = (x: unknown) => typeof x === 'string' && /^(?:0|[1-9][0-9]{0,38})$/.test(x);
  if (!(v.verifiedActivityTokens === null || dec(v.verifiedActivityTokens))) return false;
  if (!Array.isArray(v.combinedAccounts) || !Array.isArray(v.logAllocations)) return false;
  const accountsOk = v.combinedAccounts.every(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const a = item as Record<string, unknown>;
    return Object.keys(a).every(k => ['provider', 'verifiedAccountId', 'sources', 'profileIds', 'activityTokens'].includes(k))
      && typeof a.provider === 'string' && a.provider.length >= 1 && a.provider.length <= 64
      && (a.verifiedAccountId === undefined || (typeof a.verifiedAccountId === 'string' && a.verifiedAccountId.length >= 1 && a.verifiedAccountId.length <= 128))
      && Array.isArray(a.sources) && a.sources.every(s => typeof s === 'string' && s.length >= 1 && s.length <= 128)
      && Array.isArray(a.profileIds) && a.profileIds.every(id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id))
      && (a.activityTokens === undefined || dec(a.activityTokens));
  });
  return accountsOk && validAllocations(v.logAllocations);
}

function validAllocations(value: unknown): boolean {
  return Array.isArray(value) && value.every(item => {
    if (!exactKeys(item, ['tool', 'profileId', 'totalTokens'])) return false;
    const a = item as Record<string, unknown>;
    return typeof a.tool === 'string' && a.tool.length >= 1 && a.tool.length <= 64
      && (a.profileId === null || (typeof a.profileId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(a.profileId)))
      && localCount(a.totalTokens);
  });
}

export function isProfileView(value: unknown): value is ProfileView {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 2 || !Array.isArray(v.profiles)
    || !Number.isSafeInteger(v.activeProfiles) || Number(v.activeProfiles) < 0) return false;
  const ids = new Set<string>();
  for (const value of v.profiles) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const p = value as Record<string, unknown>;
    if (Object.keys(p).some(key => !['id', 'label', 'environment', 'connectionState', 'archived', 'provider', 'authMode', 'possibleDuplicate', 'returnedEmail'].includes(key)) || typeof p.id !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.id)
      || ids.has(p.id) || typeof p.label !== 'string' || p.label.length > 400
      || Array.from(p.label).length < 1 || Array.from(p.label).length > 100 || /[\u0000-\u001f\u007f-\u009f]/u.test(p.label)
      || typeof p.environment !== 'string' || !['native', 'wsl'].includes(p.environment)
      || typeof p.connectionState !== 'string'
      || !['connected', 'authentication_required', 'unauthorized', 'offline', 'unsupported', 'error'].includes(p.connectionState)
      || typeof p.archived !== 'boolean'
      || (p.provider !== undefined && (typeof p.provider !== 'string' || !isProfileProvider(p.provider)))
      || (p.authMode !== undefined && (typeof p.authMode !== 'string' || !['device_code', 'browser', 'status_line', 'cli', 'local_only', 'api_key'].includes(p.authMode)))
      || (p.possibleDuplicate !== undefined && typeof p.possibleDuplicate !== 'boolean')
      || (p.returnedEmail !== undefined && (typeof p.returnedEmail !== 'string' || !p.returnedEmail || p.returnedEmail.length > 254 || /\p{Cc}/u.test(p.returnedEmail)))) return false;
    ids.add(p.id);
  }
  return v.profiles.filter(p => !(p as ProfileRecord).archived).length === v.activeProfiles;
}

function isProfileProvider(value: unknown): value is ProfileProvider {
  return value === 'codex'
    || value === 'claude'
    || value === 'gemini'
    || value === 'antigravity'
    || value === 'fixture_api'
    || value === 'fixture_device'
    || value === 'github-copilot'
    || value === 'kiro'
    || value === 'openrouter'
    || value === 'glm'
    || value === 'deepseek'
    || value === 'kimi'
    || value === 'minimax'
    || value === 'cline';
}

function isProviderCliStatus(value: unknown, profileId: string | undefined): value is ProviderCliStatus {
  if (!exactKeys(value, ['profileId', 'provider', 'installed', 'executablePath', 'cliVersion', 'hookInstalled', 'hookChained', 'hookBlockedReason', 'quotaSupported', 'signInMode', 'signInCommand', 'lastCaptureAtUtc'])) return false;
  const v = value as Record<string, unknown>;
  return v.profileId === profileId && isProfileProvider(v.provider) && typeof v.installed === 'boolean'
    && (v.executablePath === null || typeof v.executablePath === 'string')
    && (v.cliVersion === null || typeof v.cliVersion === 'string')
    && typeof v.hookInstalled === 'boolean' && typeof v.hookChained === 'boolean'
    && (v.hookBlockedReason === null || typeof v.hookBlockedReason === 'string')
    && typeof v.quotaSupported === 'boolean'
    && (v.signInMode === 'codex' || v.signInMode === 'command' || v.signInMode === 'interactive_terminal' || v.signInMode === 'in_app')
    && typeof v.signInCommand === 'string'
    && (v.lastCaptureAtUtc === null || typeof v.lastCaptureAtUtc === 'string');
}

function isProviderCliLoginResult(value: unknown, profileId: string | undefined): value is ProviderCliLoginResult {
  if (!exactKeys(value, ['profileId', 'provider', 'started', 'launchedInTerminal', 'authUrl', 'message'])) return false;
  const v = value as Record<string, unknown>;
  return v.profileId === profileId && isProfileProvider(v.provider) && typeof v.started === 'boolean'
    && typeof v.launchedInTerminal === 'boolean'
    && (v.authUrl === null || typeof v.authUrl === 'string' && v.authUrl.startsWith('https://'))
    && typeof v.message === 'string';
}

function isProviderCliCodeResult(value: unknown, profileId: string | undefined): value is ProviderCliCodeResult {
  if (!exactKeys(value, ['profileId', 'accepted', 'message'])) return false;
  const v = value as Record<string, unknown>;
  return v.profileId === profileId && typeof v.accepted === 'boolean' && typeof v.message === 'string';
}

function isClaudeHookResult(value: unknown, profileId: string | undefined): value is ClaudeHookResult {
  if (!exactKeys(value, ['profileId', 'hookInstalled', 'hookChained', 'hookBlockedReason'])) return false;
  const v = value as Record<string, unknown>;
  return v.profileId === profileId && typeof v.hookInstalled === 'boolean' && typeof v.hookChained === 'boolean'
    && (v.hookBlockedReason === null || typeof v.hookBlockedReason === 'string');
}

function isProviderRefreshResult(value: unknown, profileId: string | undefined): value is ProviderRefreshResult {
  if (!exactKeys(value, ['profileId', 'provider', 'status', 'message', 'quota'])) return false;
  const v = value as Record<string, unknown>;
  return v.profileId === profileId && isProfileProvider(v.provider)
    && (v.status === 'saved' || v.status === 'not_available' || v.status === 'no_capture' || v.status === 'auth_required')
    && typeof v.message === 'string'
    && (v.quota === null || isSavedProfileQuota(v.quota));
}

function isArchiveFileName(value: unknown): value is string {
  return typeof value === 'string' && /^openusage-backup-[A-Za-z0-9]{16}\.oubackup$/.test(value);
}

function isByteCount(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,9})$/.test(value);
}

function isBackupList(value: unknown): value is BackupList {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => !['backups', 'truncated'].includes(key))
    || !Array.isArray(v.backups) || v.backups.length > 100 || typeof v.truncated !== 'boolean') return false;
  const names = new Set<string>();
  for (const value of v.backups) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const b = value as Record<string, unknown>;
    if (Object.keys(b).some(key => !['fileName', 'fileBytes'].includes(key))
      || !isArchiveFileName(b.fileName) || !isByteCount(b.fileBytes) || names.has(b.fileName)) return false;
    names.add(b.fileName);
  }
  return true;
}

function isBackupInspection(value: unknown): value is BackupInspectionResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => !['fileName', 'archiveVersion', 'manifestSchemaVersion', 'entryCount', 'totalBytes', 'entries', 'databaseValidation', 'contentSummary', 'restoreAvailable'].includes(key))
    || !isArchiveFileName(v.fileName) || v.archiveVersion !== 1
    || !Number.isSafeInteger(v.manifestSchemaVersion) || Number(v.manifestSchemaVersion) < 1 || Number(v.manifestSchemaVersion) > 4294967295
    || !Number.isSafeInteger(v.entryCount) || Number(v.entryCount) < 1 || Number(v.entryCount) > 10000
    || !isByteCount(v.totalBytes) || !Array.isArray(v.entries) || v.entries.length !== v.entryCount
    || !['valid', 'invalid', 'unsupported'].some(state => state === v.databaseValidation)
    || v.restoreAvailable !== false) return false;
  if (v.databaseValidation === 'valid') {
    if (!isRestoreSummary(v.contentSummary)) return false;
  } else if (v.contentSummary !== null) return false;
  const names = new Set<string>();
  for (const value of v.entries) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const e = value as Record<string, unknown>;
    if (Object.keys(e).some(key => !['name', 'bytes'].includes(key))
      || typeof e.name !== 'string' || e.name.length < 1 || e.name.length > 240
      || !/^[a-z0-9._/-]+$/.test(e.name) || !isByteCount(e.bytes) || names.has(e.name)) return false;
    names.add(e.name);
  }
  return true;
}

function isTimeZone(value: unknown): value is { timeZone: string } {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 1) return false;
  const zone = (value as { timeZone?: unknown }).timeZone;
  if (typeof zone !== 'string' || zone.length > 128 || !/^[A-Za-z0-9_+\/-]+$/.test(zone)) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return true; } catch { return false; }
}

// Friends and Leagues (WB-28). Members appear only by a group alias. Counts arrive as decimal text.
export type LeagueId = string;
export type LeagueReason = 'implausible' | 'alias' | 'spam' | 'other';
export type LeagueArgs =
  | { action: 'list' } | { action: 'listing' } | { action: 'setListing'; listed: boolean }
  | { action: 'standings'; league: LeagueId; week?: string }
  | { action: 'create'; name: string; alias: string }
  | { action: 'invite'; league: LeagueId } | { action: 'leave'; league: LeagueId }
  | { action: 'preview'; code: string } | { action: 'decline'; code: string } | { action: 'accept'; code: string; alias: string }
  | { action: 'remove' | 'block'; league: LeagueId; alias: string }
  | { action: 'report'; league: LeagueId; alias: string; reason: LeagueReason };
export type LeagueSummary = { id: LeagueId; name: string; alias: string; organizer: boolean; members: string };
export type LeagueMember = { rank: string | null; alias: string; organizer: boolean; you: boolean; totalTokens: string | null; estimatedValueMicros: string | null; activeDays: string; tiles: string[] };
export type LeagueStandings = { title: 'Self-reported'; league: { id: LeagueId; name: string }; week: { start: string; end: string }; snapshotAt: string; members: LeagueMember[] };
export type LeagueInvitation = { code: string; expiresAt: string };
export type LeaguePreview = { league: { id: LeagueId; name: string }; members: string; roster: string[]; expiresAt: string; week: { start: string; end: string }; shared: string[]; full: boolean };
const leagueId = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{24}$/.test(value);
const leagueText = (value: unknown, max: number) => typeof value === 'string' && value.length > 0 && [...value].length <= max;
const decimalText = (value: unknown) => typeof value === 'string' && /^(0|[1-9]\d{0,15})$/.test(value);
const isoDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const leagueName = (value: unknown) => record(value) && exactKeys(value, ['id', 'name']) && leagueId(value.id) && leagueText(value.name, 40);
const week = (value: unknown) => record(value) && exactKeys(value, ['start', 'end']) && isoDate(value.start) && isoDate(value.end);
function isLeagueMember(value: unknown) {
  return record(value) && exactKeys(value, ['rank', 'alias', 'organizer', 'you', 'totalTokens', 'estimatedValueMicros', 'activeDays', 'tiles'])
    && (value.rank === null || decimalText(value.rank)) && leagueText(value.alias, 24) && typeof value.organizer === 'boolean' && typeof value.you === 'boolean'
    && (value.totalTokens === null || decimalText(value.totalTokens)) && (value.estimatedValueMicros === null || decimalText(value.estimatedValueMicros))
    && decimalText(value.activeDays) && Array.isArray(value.tiles) && value.tiles.length <= 7 && value.tiles.every(isoDate);
}
export function isLeagueReply(value: unknown, args: LeagueArgs | undefined): boolean {
  if (!record(value) || !args) return false;
  switch (args.action) {
    case 'list': return exactKeys(value, ['leagues']) && Array.isArray(value.leagues) && value.leagues.length <= 10 && value.leagues.every(l => record(l)
      && exactKeys(l, ['id', 'name', 'alias', 'organizer', 'members']) && leagueId(l.id) && leagueText(l.name, 40) && leagueText(l.alias, 24) && typeof l.organizer === 'boolean' && decimalText(l.members));
    case 'standings': return exactKeys(value, ['title', 'league', 'week', 'snapshotAt', 'members']) && value.title === 'Self-reported' && leagueName(value.league)
      && (value.league as { id: string }).id === args.league && week(value.week) && typeof value.snapshotAt === 'string'
      && Array.isArray(value.members) && value.members.length <= 32 && value.members.every(isLeagueMember);
    case 'create': case 'accept': return exactKeys(value, ['league']) && leagueName(value.league);
    case 'invite': return exactKeys(value, ['code', 'expiresAt']) && typeof value.code === 'string' && /^[0-9a-f]{32}$/.test(value.code) && typeof value.expiresAt === 'string';
    case 'preview': return exactKeys(value, ['league', 'members', 'roster', 'expiresAt', 'week', 'shared', 'full']) && leagueName(value.league) && decimalText(value.members)
      && Array.isArray(value.roster) && value.roster.every(a => leagueText(a, 24)) && typeof value.expiresAt === 'string' && week(value.week)
      && Array.isArray(value.shared) && typeof value.full === 'boolean';
    case 'decline': return exactKeys(value, ['declined']) && value.declined === true;
    case 'leave': return exactKeys(value, ['left']) && value.left === true;
    case 'remove': return exactKeys(value, ['removed']) && value.removed === true;
    case 'block': return exactKeys(value, ['blocked']) && value.blocked === true;
    case 'report': return exactKeys(value, ['reported']) && value.reported === true;
    case 'listing': case 'setListing': return exactKeys(value, ['listed']) && typeof value.listed === 'boolean' && (args.action !== 'setListing' || value.listed === args.listed);
  }
}
