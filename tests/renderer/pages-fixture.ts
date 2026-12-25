// Synthetic replies for the Accounts, Rank and Settings pages, in the shapes that the Rust commands return. It wraps the IPC that is already on the page.
export const services = ['rank', 'public_profile', 'private_sync', 'leagues', 'weather'] as const;
export type Service = typeof services[number];
export const board = 'https://board.example.test', site = 'https://openusage.example.test', profileUrl = `${board}/u/synthetic-user`;
export const lastSent = Date.UTC(2026, 11, 19, 16);
export const exportColumns = ['tool', 'scope_id', 'scope_kind', 'local_date', 'time_zone', 'metric', 'value', 'unit', 'observed_at_utc', 'source', 'source_level', 'coverage', 'status', 'inclusion_rule'];
export const downloads = '/synthetic/Downloads/OpenUsage';
export type PagesScenario = {
  /** The service that is on, off or unknown (null). Rank, the website and Weather are on by default. */
  sharing?: Partial<Record<Service, boolean | null>>;
  /** Services that a stop leaves on, or a stop that fails as a whole. */
  stop?: { left: Service[] } | 'fails';
  /** GitHub membership of Rank. */
  member?: 'joined' | 'not_joined' | 'no_service';
  profile?: { public?: boolean; empty?: boolean; withoutValue?: boolean; fails?: boolean };
  mcp?: { on?: boolean; fails?: boolean };
  /** The file of an export exists before the preview, or appears after it. */
  exportFile?: 'exists' | 'appears';
  exportFails?: string;
  /** The error of one command each time it runs. */
  errors?: Record<string, string>;
  /** One more account that the person archived. */
  archived?: boolean;
  /** The estimated value of the largest model in millionths of a dollar. Null has no price. */
  price?: string | null;
  /** A reset time that passed. Rust marks it as due, or the page is the first to notice. */
  reset?: 'due' | 'passed';
  /** Reset credits of each Codex account. */
  credits?: boolean;
  /** A device sign-in that waits for the person or runs out of time. */
  signIn?: 'waits' | 'expires';
};
type Call = { command: string; args: Record<string, unknown> };

export function pagesIpc({ pages, services, board, site, profileUrl, lastSent, exportColumns, downloads }: { pages: PagesScenario; services: readonly Service[]; board: string; site: string; profileUrl: string; lastSent: number; exportColumns: string[]; downloads: string }) {
  type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  const core = (window as unknown as { __TAURI__: { core: { invoke: Invoke } } }).__TAURI__.core, inner = core.invoke;
  const calls = (window as unknown as { machine: { calls: Call[] } }).machine.calls;
  const { member = 'joined', profile = {}, mcp = {}, errors = {} } = pages;
  const on: Record<Service, boolean | null> = { rank: member === 'joined', public_profile: profile.public ?? false, private_sync: true, leagues: false, weather: true, ...pages.sharing };
  let grants: Record<string, unknown> = mcp.on
    ? { enabled: true, accounts: [{ profileId: '22222222-2222-4222-8222-222222222222', handle: 'work', budgetWarnPercent: 80 }], fields: ['status', 'quota_windows'] }
    : { enabled: false, accounts: [], fields: [] };
  let fileThere = pages.exportFile === 'exists', previews = 0, attempts = 0, endLogin: (() => void) | null = null;
  const backupName = 'openusage-backup-Synthetic1234567.oubackup', uuid = (n: number) => `${String(n).padStart(8, '0')}-7777-4777-8777-777777777777`;
  const archivedId = '99999999-9999-4999-8999-999999999999';
  let archived = pages.archived ?? false, restored = false;
  const overview = () => ({ services: services.map(id => ({ id, enabled: on[id], destination: id === 'private_sync' ? site : id === 'public_profile' ? profileUrl : board, lastSentAtMs: on[id] === true && id !== 'public_profile' ? lastSent : null })) });
  const publicProfile = () => member !== 'joined' ? { joined: false, public: false, login: null, url: null, preview: null } : { joined: true, public: on.public_profile === true, login: 'synthetic-user', url: profileUrl,
    preview: profile.empty ? null : { login: 'synthetic-user', totalTokens: '46200000', estimatedValueMicros: profile.withoutValue ? null : '12340000', activeDays: '12', lastActive: '2026-12-19' } };
  const counts = (active: number, stored: string, accounts: string) => ({ activeProfiles: active, archivedProfiles: stored, accounts });
  const handled: Record<string, (args: Record<string, unknown>) => unknown> = {
    load_sharing_overview: overview,
    stop_all_sharing: args => {
      if (args.confirmed !== true) throw 'invalid_arguments';
      if (pages.stop === 'fails') throw 'storage_unavailable';
      const left = pages.stop?.left ?? [];
      for (const id of services) if (!left.includes(id)) on[id] = false;
      return { stopped: left.length === 0, ...overview() };
    },
    load_public_profile: publicProfile,
    set_public_profile: args => {
      if (member !== 'joined') throw 'not_joined';
      if (profile.fails) throw 'remote_unavailable';
      on.public_profile = args.public === true;
      return publicProfile();
    },
    load_mcp_settings: () => grants,
    save_mcp_settings: args => {
      if (args.confirmed !== true) throw 'invalid_arguments';
      if (mcp.fails) throw 'storage_unavailable';
      return grants = { enabled: args.enabled, accounts: args.accounts, fields: args.fields };
    },
    export_local_usage: args => {
      const known = ['format', 'since', 'until', 'fileName', 'previewOnly', 'overwrite', 'confirmed'];
      if (Object.keys(args).some(key => !known.includes(key))) throw 'invalid_arguments';
      if (args.previewOnly ? args.confirmed !== false || args.overwrite === true : args.confirmed !== true) throw 'invalid_arguments';
      const fileName = String(args.fileName ?? `openusage-local-usage-2026-12-20.${args.format}`);
      if (args.previewOnly) {
        const reply = { preview: true, fileName, directory: downloads, format: args.format, period: { since: args.since ?? null, until: args.until ?? null }, fields: exportColumns, fileExists: fileThere, rowCount: 384, redactions: { projectNamesIncluded: false, pathsIncluded: false, secretsIncluded: false }, unencryptedWarning: true };
        if (pages.exportFile === 'appears' && previews++ === 0) setTimeout(() => { fileThere = true; });
        return reply;
      }
      if (pages.exportFails) throw pages.exportFails;
      if (fileThere && args.overwrite !== true) throw 'export_file_exists';
      return { fileName, directory: downloads, format: args.format, rowCount: 384, exportedAt: '2026-12-20T06:30:00.000Z' };
    },
    ...(pages.signIn && {
      prepare_provider_connection: () => ({ approvalId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', path: '/synthetic/codex', fileBytes: '1', sha256: 'a'.repeat(64), testedVersion: '0.163.0', versionChecked: false, sourceVerified: true, sourceKind: 'official_artifact', sourceUrl: 'https://github.com/openai/codex/releases/tag/rust-v0.163.0' }),
      begin_profile_login: args => ({ profileId: args.profileId, approvalId: args.approvalId, attemptId: uuid(++attempts), sourceKind: 'official_artifact', monitoring: 'stopped', applicationWaitLimitSeconds: 900 }),
      await_profile_login_prompt: args => ({ profileId: args.profileId, attemptId: args.attemptId, sourceKind: 'official_artifact', verificationUrl: 'https://auth.openai.com/codex/device', userCode: `SYNT-${attempts}`, applicationWaitLimitSeconds: 900 }),
      complete_profile_login: () => new Promise((_, reject) => { if (pages.signIn === 'expires') setTimeout(() => reject('provider_login_timed_out'), 500); else endLogin = () => reject('provider_login_cancelled'); }),
      cancel_profile_login: () => { endLogin?.(); return { cancelled: true }; },
      open_profile_login_page: () => null,
    }),
    create_backup: () => ({ fileName: backupName, directory: downloads }),
    list_backups: () => ({ backups: [{ fileName: backupName, fileBytes: '4096' }], truncated: false }),
    inspect_backup: args => ({ fileName: args.fileName, archiveVersion: 1, manifestSchemaVersion: 1, entryCount: 1, totalBytes: '4096', entries: [{ name: 'workspace.sqlite', bytes: '4096' }], databaseValidation: 'valid', contentSummary: counts(3, '1', '2'), restoreAvailable: false }),
    prepare_restore_preview: args => ({ previewId: uuid(++previews), fileName: args.fileName, current: counts(2, '0', '2'), incoming: counts(3, '1', '2'), checkpoint: { id: uuid(90), fileBytes: '4096' }, restoreAvailable: true }),
    cancel_restore_preview: () => ({ cancelled: true }),
    apply_restore: () => ({ applied: true, restored: counts(3, '1', '2'), checkpoint: { id: uuid(90), fileBytes: '4096' }, monitoring: 'stopped', authenticationRequired: true }),
  };
  core.invoke = async (command, args = {}) => {
    const reply = handled[command];
    if (reply || errors[command]) {
      calls.push({ command, args: structuredClone(args) });
      if (errors[command]) throw errors[command];
      return structuredClone(await reply!(args));
    }
    if (command === 'change_workbench' && (args.action as { kind: string }).kind === 'weather') on.weather = (args.action as { enabled: boolean }).enabled;
    if (command === 'set_profile_archived' && args.id === archivedId) { calls.push({ command, args }); archived = args.archived === true; restored = !archived; return core.invoke('list_profiles'); }
    const value = await inner(command, args);
    if (command === 'list_profiles' && (archived || restored)) {
      const view = value as { profiles: Record<string, unknown>[] };
      return { activeProfiles: view.profiles.length + (restored ? 1 : 0), profiles: [...view.profiles, { id: archivedId, label: 'Old laptop', environment: 'native', archived, connectionState: 'authentication_required' }] };
    }
    if (command === 'load_leaderboard' && member !== 'joined') return { configured: member === 'not_joined', enrollment: member === 'not_joined' ? 'not_joined' : 'not_checked', login: null, busy: false, operation: null };
    if (command === 'load_leaderboard_rank' && member !== 'joined') return { ...value as object, entry: null, totalParticipants: '0', board: [], field: [] };
    if (command === 'load_local_usage' && pages.price !== undefined) {
      const view = value as { models: object[] }, [first, ...rest] = view.models;
      return { ...view, models: [{ ...first, estimatedValueUsdMicros: pages.price }, ...rest] };
    }
    if (command === 'load_profile_quota' && value && (pages.reset || pages.credits)) {
      const quota = value as { limits: { primary: object }[] }, past = Math.floor(Date.now() / 1000) - 600;
      return { ...quota, ...(pages.credits && { availableResetCredits: '2', resetCreditDetails: [{ title: 'Weekly reset', status: 'available', grantedAtUnix: past - 86400, expiresAtUnix: past + 30 * 86400 }, { title: null, status: 'unknown', grantedAtUnix: past - 86400, expiresAtUnix: null }] }),
        ...(pages.reset && { limits: quota.limits.map(limit => ({ ...limit, primary: { ...limit.primary, resetsAtUnix: past, resetState: pages.reset === 'due' ? 'due' : 'expected' } })) }) };
    }
    return value;
  };
}
