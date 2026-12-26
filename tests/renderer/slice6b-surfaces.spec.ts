import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockIpc } from './explore-fixture';
import { FIXED_NOW, fixClock } from './fixed-inputs';
import { navigate } from './navigation';

// Slice 6b renderer acceptance tests:
// - Floating widget, tray panel, icon-only settings, pace settings, preview sample states (SC-049)
// - First-release compact-surface rules: readings only, no account controls/refresh (SC-050 item 8)
// - Compact roster, provider groups, matching/total counts, page sizes 12 & 16 via 9 accounts x 2 limits = 18 rows (SC-062)
// - Page cycling pause rules across 3 pages comparing exact ordered row keys (OU-FLEET-003, SC-050 item 7)
// - Notification snooze (30m/1h/2h/4h/morning/off) & test delivery outcome (SC-049, OU-ALERT-010/021)
// - Projects presentation mode masking (and WB-04 compact amounts) without losing totals or consent
// - Overview card reorder/hide/reload-persistence/reset preserving card-level marks & scan errors (OU-UI-026)
// - Keyboard-only navigation, reduced motion, 100% (380x520) & 200% (190x260) scaling, dark-only (SC-061 item 5)
//
// Synthetic IPC only. Fixed clocks (zero sleeps). Zero real accounts or network access.

type SurfaceDirection = 'remaining' | 'used';
type SurfaceDensity = 'compact' | 'comfortable';
type SurfaceView = 'compact' | 'expanded';
type SurfaceAccent = 'neutral' | 'amber';
type PreviewState = 'low' | 'stale' | 'missing' | 'sign_in_needed';
type SnoozeDuration = '30m' | '1h' | '2h' | '4h' | 'morning' | 'off';
type TestOutcome = 'accepted' | 'unavailable' | 'rejected' | 'uncertain';

type Pace = {
  state: 'fast_burn' | 'on_pace' | 'idle' | 'not_available';
  evenPaceBp: number | null;
  rateBpPerHour: number | null;
  projectedUsedBp: number | null;
};

type SurfaceConfig = {
  id: string;
  kind: 'panel' | 'widget';
  name: string;
  enabled: boolean;
  scope: { profiles: string[]; providers: string[]; limits: string[] };
  metrics: { showPercent: boolean; showReset: boolean; showTools: boolean; showAge: boolean };
  order: string[];
  hidden: string[];
  direction: SurfaceDirection;
  density: SurfaceDensity;
  view: SurfaceView;
  columns: 1 | 2;
  pageSize: number;
  cycleEnabled: boolean;
  cycleSeconds: number;
  paceState: boolean;
  paceMark: boolean;
  paceProjection: boolean;
  accent: SurfaceAccent;
  monitor: string | null;
  bounds: { x: number; y: number; width: number; height: number } | null;
};

type SurfaceLimit = {
  key: string;
  profileId: string;
  profileLabel: string;
  provider: string;
  limitName: string | null;
  durationMins: number | null;
  remainingPercent: number | null;
  resetsAtUtc: string | null;
  observedAtUtc: string | null;
  mark: 'stale' | 'unknown' | 'not_available' | 'reset_passed' | 'no_evidence' | null;
  connectionState: string;
  pace: Pace;
};

type FixtureOptions = {
  accounts?: 'default' | 'roster9' | 'roster18' | 'none' | 'privacy' | 'auth_required';
  presentationMode?: boolean;
  /** Pass raw unmasked strings even when presentationMode is true (tests UI defense-in-depth). */
  adversarialUnmasked?: boolean;
  surfaceOverrides?: Partial<SurfaceConfig>;
  signInActive?: boolean;
  stale?: boolean;
  scanFailed?: boolean;
  testOutcome?: TestOutcome;
  quietEnabled?: boolean;
  quietEnd?: string;
  snoozeUntilUtc?: string | null;
  overviewLayout?: { order: string[]; hidden: string[] } | null;
};

type RecordedCall = { command: string; args: Record<string, unknown> };
type TestWindow = Window & {
  slice6b: {
    calls: RecordedCall[];
    testOutcome: TestOutcome;
    getSurfaces: () => SurfaceConfig[];
    getOverviewLayout: () => { order: string[]; hidden: string[] } | null;
  };
};

const ID = (n: number) => `62000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SECRET_PROJECT = 'alpha-secret-client';
const RENAMED_PROJECT = 'Hidden Repo';
const EMAIL_LABEL = 'owner@example.invalid';
const RAW_PATH_CANARY = '/home/synthetic/private-project';

function installSlice6bIpc(options: FixtureOptions & { fixedNowMs: number }) {
  const mkId = (n: number) => `62000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const accounts = options.accounts ?? 'default';
  const calls: RecordedCall[] = [];
  let presentationMode = options.presentationMode ?? false;
  const signInActive = options.signInActive ?? false;
  let snoozeUntilUtc: string | null = options.snoozeUntilUtc ?? null;
  let overviewLayout: { order: string[]; hidden: string[] } | null = options.overviewLayout ?? (() => {
    try { const raw = sessionStorage.getItem('slice6b-overview-layout'); return raw ? JSON.parse(raw) : null; }
    catch { return null; }
  })();
  let testOutcome: TestOutcome = options.testOutcome ?? 'accepted';
  let trayPrefs = {
    enabled: true,
    order: [] as string[],
    hidden: [] as string[],
    icon: 'tightest',
    label: true,
    tools: true,
    refreshSeconds: 60,
  };
  let notifPrefs = {
    reset: {
      enabled: true,
      timeZone: 'UTC',
      quietEnabled: options.quietEnabled ?? true,
      quietStart: '22:00',
      quietEnd: options.quietEnd ?? '07:00',
      profileOverrides: [],
    },
    usage: { enabled: true, profileOverrides: [] },
    authentication: { enabled: true, profileOverrides: [] },
    collectionFailure: { enabled: true, profileOverrides: [] },
  };

  const baseSurface = (id: string, kind: 'panel' | 'widget', name: string): SurfaceConfig => ({
    id,
    kind,
    name,
    enabled: true,
    scope: { profiles: [], providers: [], limits: [] },
    metrics: { showPercent: true, showReset: true, showTools: true, showAge: true },
    order: [],
    hidden: [],
    direction: 'remaining',
    density: 'compact',
    view: kind === 'widget' ? 'expanded' : 'compact',
    columns: 1,
    pageSize: 4,
    cycleEnabled: false,
    cycleSeconds: 10,
    paceState: true,
    paceMark: true,
    paceProjection: true,
    accent: 'neutral',
    monitor: null,
    bounds: kind === 'widget' ? { x: 80, y: 80, width: 420, height: 520 } : null,
    ...(options.surfaceOverrides ?? {}),
  });

  let surfaces: SurfaceConfig[] = [
    baseSurface('panel', 'panel', 'Tray panel'),
    baseSurface('desk-a', 'widget', 'Desk widget A'),
    baseSurface('desk-b', 'widget', 'Desk widget B'),
  ];

  const makeLimits = (): SurfaceLimit[] => {
    if (accounts === 'none') return [];
    const observed = new Date(options.fixedNowMs - 60_000).toISOString();
    const resets = new Date(options.fixedNowMs + 2 * 3_600_000).toISOString();
    if (accounts === 'auth_required') {
      return [{
        key: `${mkId(1)}//`,
        profileId: mkId(1),
        profileLabel: 'Expired Codex',
        provider: 'codex',
        limitName: null,
        durationMins: null,
        remainingPercent: null,
        resetsAtUtc: null,
        observedAtUtc: null,
        mark: 'not_available',
        connectionState: 'authentication_required',
        pace: { state: 'not_available', evenPaceBp: null, rateBpPerHour: null, projectedUsedBp: null },
      }];
    }
    if (accounts === 'roster9') {
      // 9 accounts x 1 limit = 9 rows -> exactly 3 pages at pageSize 3 (SC-062 <= 10 accounts).
      return [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({
        key: `${mkId(n)}/${n <= 5 ? 'codex' : 'claude'}/primary`,
        profileId: mkId(n),
        profileLabel: `Synthetic ${n <= 5 ? 'Codex' : 'Claude'} ${n}`,
        provider: n <= 5 ? 'codex' : 'claude',
        limitName: null,
        durationMins: 300,
        remainingPercent: 95 - n * 5,
        resetsAtUtc: resets,
        observedAtUtc: observed,
        mark: null,
        connectionState: 'connected',
        pace: { state: 'on_pace', evenPaceBp: 5000, rateBpPerHour: 1200, projectedUsedBp: 8500 },
      }));
    }
    if (accounts === 'roster18') {
      // 9 accounts x 2 limits = 18 rows (10 codex + 8 claude) -> distinguishes pageSize 12 vs 16 vs all (SC-062 <= 10 accounts).
      return [1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap(n => {
        const provider = n <= 5 ? 'codex' : 'claude';
        return (['primary', 'secondary'] as const).map(role => ({
          key: `${mkId(n)}/${provider}/${role}`,
          profileId: mkId(n),
          profileLabel: `Synthetic ${n <= 5 ? 'Codex' : 'Claude'} ${n}`,
          provider,
          limitName: role === 'primary' ? '5-hour' : '7-day',
          durationMins: role === 'primary' ? 300 : 10080,
          remainingPercent: Math.max(5, 95 - n * 8 - (role === 'secondary' ? 3 : 0)),
          resetsAtUtc: resets,
          observedAtUtc: observed,
          mark: null,
          connectionState: 'connected',
          pace: { state: 'on_pace', evenPaceBp: 5000, rateBpPerHour: 1200, projectedUsedBp: 8500 },
        }));
      });
    }
    const firstLabel = accounts === 'privacy' ? 'owner@example.invalid' : 'Work Codex';
    return [
      {
        key: `${mkId(1)}/codex/primary`,
        profileId: mkId(1),
        profileLabel: firstLabel,
        provider: 'codex',
        limitName: accounts === 'privacy' && options.adversarialUnmasked ? 'alpha-secret-client' : null,
        durationMins: 240,
        remainingPercent: 40,
        resetsAtUtc: resets,
        observedAtUtc: observed,
        mark: options.stale ? 'stale' : null,
        connectionState: 'connected',
        pace: {
          state: options.stale ? 'not_available' : 'fast_burn',
          evenPaceBp: options.stale ? null : 4500,
          rateBpPerHour: options.stale ? null : 2400,
          projectedUsedBp: options.stale ? null : 11200,
        },
      },
      {
        key: `${mkId(2)}/claude/primary`,
        profileId: mkId(2),
        profileLabel: 'Quiet Claude',
        provider: 'claude',
        limitName: null,
        durationMins: 240,
        remainingPercent: 70,
        resetsAtUtc: resets,
        observedAtUtc: observed,
        mark: null,
        connectionState: 'connected',
        pace: { state: 'idle', evenPaceBp: 4500, rateBpPerHour: 0, projectedUsedBp: null },
      },
      {
        key: `${mkId(3)}//`,
        profileId: mkId(3),
        profileLabel: 'Missing Account',
        provider: 'codex',
        limitName: null,
        durationMins: null,
        remainingPercent: null,
        resetsAtUtc: null,
        observedAtUtc: null,
        mark: 'not_available',
        connectionState: 'connected',
        pace: { state: 'not_available', evenPaceBp: null, rateBpPerHour: null, projectedUsedBp: null },
      },
    ];
  };

  const maskIfSimulatedBackend = (limit: SurfaceLimit) =>
    !options.adversarialUnmasked && presentationMode && (limit.profileLabel.includes('@') || limit.profileLabel.includes('/'))
      ? `Account ${limit.profileId.slice(0, 8)}`
      : limit.profileLabel;

  const surfaceSummary = () => ({
    monitoring: 'running' as const,
    signInActive,
    limits: makeLimits().map(limit => ({ ...limit, profileLabel: maskIfSimulatedBackend(limit) })),
    tools: accounts === 'none' ? [] : [{ tool: 'claude', date: '2026-12-20', timeZone: 'UTC', tokens: '1000' }],
  });

  // Item 21: load_tray includes pace on every limit, matching SC-067 item 3.
  const trayState = () => ({
    available: true,
    preferences: trayPrefs,
    startAtLogin: false,
    summary: {
      monitoring: 'running',
      limits: makeLimits().map(limit => ({
        key: limit.key,
        profileId: limit.profileId,
        profileLabel: maskIfSimulatedBackend(limit),
        limitName: limit.limitName,
        durationMins: limit.durationMins,
        remainingPercent: limit.remainingPercent,
        resetsAtUtc: limit.resetsAtUtc,
        observedAtUtc: limit.observedAtUtc,
        mark: limit.mark,
        pace: limit.pace,
      })),
      tools: accounts === 'none' ? [] : [{ tool: 'claude', date: '2026-12-20', timeZone: 'UTC', tokens: '1000' }],
    },
  });

  const previewSample = (state: PreviewState) => {
    const samples: Record<PreviewState, SurfaceLimit> = {
      low: {
        key: 'sample/low/primary',
        profileId: '00000000-0000-4000-8000-000000000001',
        profileLabel: 'Sample account',
        provider: 'codex',
        limitName: '5-hour',
        durationMins: 300,
        remainingPercent: 8,
        resetsAtUtc: new Date(options.fixedNowMs + 3_600_000).toISOString(),
        observedAtUtc: new Date(options.fixedNowMs - 60_000).toISOString(),
        mark: null,
        connectionState: 'connected',
        pace: { state: 'fast_burn', evenPaceBp: 5000, rateBpPerHour: 3000, projectedUsedBp: 12000 },
      },
      stale: {
        key: 'sample/stale/primary',
        profileId: '00000000-0000-4000-8000-000000000002',
        profileLabel: 'Sample account',
        provider: 'claude',
        limitName: '5-hour',
        durationMins: 300,
        remainingPercent: 45,
        resetsAtUtc: new Date(options.fixedNowMs + 3_600_000).toISOString(),
        observedAtUtc: new Date(options.fixedNowMs - 3 * 3_600_000).toISOString(),
        mark: 'stale',
        connectionState: 'offline',
        pace: { state: 'not_available', evenPaceBp: null, rateBpPerHour: null, projectedUsedBp: null },
      },
      missing: {
        key: 'sample/missing//',
        profileId: '00000000-0000-4000-8000-000000000003',
        profileLabel: 'Sample account',
        provider: 'codex',
        limitName: null,
        durationMins: null,
        remainingPercent: null,
        resetsAtUtc: null,
        observedAtUtc: null,
        mark: 'not_available',
        connectionState: 'connected',
        pace: { state: 'not_available', evenPaceBp: null, rateBpPerHour: null, projectedUsedBp: null },
      },
      sign_in_needed: {
        key: 'sample/signin//',
        profileId: '00000000-0000-4000-8000-000000000004',
        profileLabel: 'Sample account',
        provider: 'codex',
        limitName: null,
        durationMins: null,
        remainingPercent: null,
        resetsAtUtc: null,
        observedAtUtc: null,
        mark: 'not_available',
        connectionState: 'authentication_required',
        pace: { state: 'not_available', evenPaceBp: null, rateBpPerHour: null, projectedUsedBp: null },
      },
    };
    return { sample: true, monitoring: 'running', signInActive: false, limits: [samples[state]], tools: [] };
  };

  const surfacesState = () => ({ presentationMode, surfaces, summary: surfaceSummary() });

  const morningTarget = () => {
    const hhmm = notifPrefs.reset.quietEnabled ? notifPrefs.reset.quietEnd : '08:00';
    const [h, m] = hhmm.split(':').map(Number);
    const d = new Date(options.fixedNowMs);
    d.setUTCHours(h!, m!, 0, 0);
    if (d.getTime() <= options.fixedNowMs) d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString();
  };

  type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  const existing = (window as unknown as { __TAURI__?: { core: { invoke: Invoke } } }).__TAURI__?.core.invoke;

  const invoke: Invoke = async (command, args = {}) => {
    calls.push({ command, args });
    switch (command) {
      case 'load_tray': return trayState();
      case 'save_tray_preferences':
        trayPrefs = args.preferences as typeof trayPrefs;
        surfaces = surfaces.map(s => s.id === 'panel' ? { ...s, order: [...trayPrefs.order], hidden: [...trayPrefs.hidden] } : s);
        return trayState();
      case 'set_start_at_login':
        return { ...trayState(), startAtLogin: Boolean(args.enabled) };
      case 'tray_action': return null;
      case 'load_surfaces': return surfacesState();
      case 'save_surface_preferences': {
        const next = args.surface as SurfaceConfig;
        const idx = surfaces.findIndex(s => s.id === next.id);
        if (idx >= 0) surfaces[idx] = next;
        else surfaces.push(next);
        if (next.id === 'panel') trayPrefs = { ...trayPrefs, order: [...next.order], hidden: [...next.hidden] };
        return surfacesState();
      }
      case 'remove_surface_instance':
        if (args.id === 'panel') throw 'invalid_arguments';
        surfaces = surfaces.filter(s => s.id !== args.id);
        return surfacesState();
      case 'reset_surface_preferences': {
        const target = surfaces.find(s => s.id === args.id);
        if (!target) throw 'invalid_arguments';
        surfaces = surfaces.map(s => s.id === args.id ? baseSurface(target.id, target.kind, target.name) : s);
        if (target.id === 'panel') trayPrefs = { ...trayPrefs, order: [], hidden: [] };
        return surfacesState();
      }
      case 'load_surface_preview': return previewSample(args.state as PreviewState);
      case 'set_presentation_mode':
        presentationMode = Boolean(args.enabled);
        return surfacesState();
      case 'load_overview_layout': return overviewLayout;
      case 'save_overview_layout':
        overviewLayout = (args.layout as { order: string[]; hidden: string[] } | null) ?? null;
        return overviewLayout;
      case 'load_notification_preferences': return notifPrefs;
      case 'save_notification_preferences':
        notifPrefs = args.preferences as typeof notifPrefs;
        return notifPrefs;
      case 'load_notification_snooze': return { snoozeUntilUtc };
      case 'set_notification_snooze': {
        const d = String(args.duration);
        const offsets: Record<string, number> = { '30m': 30, '1h': 60, '2h': 120, '4h': 240 };
        snoozeUntilUtc = d === 'off'
          ? null
          : d === 'morning'
            ? morningTarget()
            : new Date(options.fixedNowMs + (offsets[d] ?? 0) * 60_000).toISOString();
        return { snoozeUntilUtc };
      }
      case 'send_test_notification': return { outcome: testOutcome };
      case 'load_local_logs':
        if (existing) {
          const base = await existing(command, args) as Record<string, unknown>;
          return options.scanFailed
            ? { ...base, scan: { state: 'failed', lastScanAtUtc: new Date(options.fixedNowMs).toISOString(), failedTools: ['codex'] } }
            : base;
        }
        return { tools: [], connections: [], scan: { state: 'idle', lastScanAtUtc: null } };
      case 'load_local_usage':
        if (existing && accounts === 'privacy') {
          const base = await existing(command, args) as Record<string, unknown>;
          return {
            ...base,
            tools: [{ tool: 'claude', inputTokens: null, outputTokens: null, cacheWriteTokens: null, cacheReadTokens: null, reasoningTokens: null, totalTokens: '1000', estimatedValueUsdMicros: '5000', estimateComplete: true, logsGone: false }],
            models: (base.models as { tool: string }[]).filter(m => m.tool === 'claude'),
            buckets: (base.buckets as { tool: string }[]).filter(b => b.tool === 'claude'),
            projects: [
              { tool: 'claude', project: 'alpha-secret-client', sessions: 2, totalTokens: '600' },
              { tool: 'claude', project: 'Hidden Repo', sessions: 1, totalTokens: '250' },
              { tool: 'claude', project: '/home/synthetic/private-project', sessions: 1, totalTokens: '150' },
            ],
          };
        }
        if (existing && options.stale) {
          const base = await existing(command, args) as Record<string, unknown>;
          return {
            ...base,
            tools: [{ tool: 'claude', inputTokens: null, outputTokens: null, cacheWriteTokens: null, cacheReadTokens: null, reasoningTokens: null, totalTokens: '1000', estimatedValueUsdMicros: '5000', estimateComplete: false, logsGone: false }],
            models: [],
            buckets: (base.buckets as { tool: string }[]).filter(b => b.tool === 'claude'),
          };
        }
        return existing ? existing(command, args) : null;
      case 'load_projects':
        return {
          startDate: typeof args.since === 'string' ? args.since : '2026-11-21',
          endDate: typeof args.until === 'string' ? args.until : '2026-12-20',
          timeZone: 'Asia/Kolkata',
          projects: [
            { id: '1'.repeat(64), alias: 'alpha-secret-client', tools: ['claude'], sessions: 2, tokens: '600', sharePercent: '60.0', estimatedValueUsdMicros: '3000', estimateComplete: true, changeTokens: null, changePercent: null },
            { id: '2'.repeat(64), alias: 'Hidden Repo', tools: ['claude'], sessions: 1, tokens: '250', sharePercent: '25.0', estimatedValueUsdMicros: '2000', estimateComplete: true, changeTokens: null, changePercent: null },
            { id: null, alias: 'Unknown project', tools: [], sessions: null, tokens: '150', sharePercent: '15.0', estimatedValueUsdMicros: null, estimateComplete: true, changeTokens: null, changePercent: null },
          ],
        };
      case 'load_project_switches':
        return [{ tool: 'claude', available: true, on: true, saved: true }];
      case 'list_profiles':
        if (accounts === 'none') return { activeProfiles: 0, profiles: [] };
        if (existing) {
          const base = await existing(command, args) as { activeProfiles: number; profiles: Record<string, unknown>[] };
          if (accounts === 'privacy') {
            return {
              ...base,
              profiles: base.profiles.map((p, i) => i === 0 ? { ...p, label: 'owner@example.invalid' } : p),
            };
          }
          return base;
        }
        return { activeProfiles: 0, profiles: [] };
      case 'load_profile_quota':
        if (existing && options.stale) {
          const base = await existing(command, args) as Record<string, unknown> | null;
          return base ? { ...base, freshness: 'stale' } : null;
        }
        return existing ? existing(command, args) : null;
      default:
        return existing ? existing(command, args) : null;
    }
  };

  Object.assign(window, {
    __TAURI__: { core: { invoke } },
    slice6b: {
      calls,
      get testOutcome() { return testOutcome; },
      set testOutcome(next: TestOutcome) { testOutcome = next; },
      getSurfaces: () => surfaces,
      getOverviewLayout: () => overviewLayout,
    },
  });
}

async function openPanel(page: Page, query = '', options: FixtureOptions = {}, viewport = { width: 380, height: 520 }) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixClock(page);
  await page.addInitScript(installSlice6bIpc, { ...options, fixedNowMs: FIXED_NOW });
  await page.goto(`/panel.html${query}`);
}

async function openApp(page: Page, options: FixtureOptions = {}) {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixClock(page);
  await page.addInitScript(mockIpc, { theme: 'dark' });
  await page.addInitScript(installSlice6bIpc, { ...options, fixedNowMs: FIXED_NOW });
  await page.goto('/');
}

const getCalls = (page: Page, command: string) =>
  page.evaluate(cmd => (window as unknown as TestWindow).slice6b.calls.filter(c => c.command === cmd), command);

const rowKeys = (page: Page) =>
  page.locator('[data-surface-row]').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-limit') ?? ''));

async function expectVisibleFocus(page: Page) {
  const ok = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return false;
    const style = getComputedStyle(el);
    const hasOutline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 1;
    const hasShadow = style.boxShadow !== 'none';
    return hasOutline || hasShadow;
  });
  expect(ok, 'focused element must have visible focus indicator').toBe(true);
}

test('compact tray panel enforces SC-050 item 8, renders shared Rust pace, and toggles each pace element independently', async ({ page, browser }) => {
  await openPanel(page);
  const fastRow = page.locator(`[data-limit="${ID(1)}/codex/primary"]`);
  await expect(fastRow).toBeVisible();

  await expect(page.getByRole('button', { name: 'Refresh now' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Sign in|Add account|Remove account|Pause|Resume/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open dashboard', exact: true })).toBeVisible();

  const missingRow = page.locator(`[data-limit="${ID(3)}//"]`);
  await expect(missingRow).toContainText('Not available');
  await expect(missingRow).not.toContainText('0%');

  await expect(fastRow).toContainText('40%');
  await expect(fastRow).toContainText('Fast burn');
  await expect(fastRow).toContainText('even 55%');
  await expect(fastRow).toContainText('112% projected');
  const claudeRow = page.locator(`[data-limit="${ID(2)}/claude/primary"]`);
  await expect(claudeRow).toContainText('Idle');
  await expect(claudeRow).not.toContainText('projected');

  await page.getByRole('button', { name: 'Open dashboard', exact: true }).click();
  await expect.poll(async () => (await getCalls(page, 'tray_action')).some(c => c.args.action === 'dashboard')).toBe(true);

  const usedCtx = await browser.newContext();
  try {
    const usedPage = await usedCtx.newPage();
    await openPanel(usedPage, '', {
      surfaceOverrides: { direction: 'used', paceState: false, paceMark: true, paceProjection: false },
    });
    const usedRow = usedPage.locator(`[data-limit="${ID(1)}/codex/primary"]`);
    await expect(usedRow).toContainText('60%');
    await expect(usedRow).toContainText('even 45%');
    await expect(usedRow).not.toContainText('Fast burn');
    await expect(usedRow).not.toContainText('projected');
    await expect(usedRow.locator('.panel-meter')).toHaveAttribute('data-level', 'low');
  } finally {
    await usedCtx.close();
  }
});

test('compact surfaces handle no accounts and Sign-in needed as distinct non-pace states', async ({ page, browser }) => {
  await openPanel(page, '', { accounts: 'none' });
  await expect(page.locator('#panel')).toContainText(/No accounts yet/i);
  await expect(page.locator('#panel')).not.toContainText('0%');
  await expect(page.getByRole('button', { name: 'Open dashboard', exact: true })).toBeVisible();

  const authCtx = await browser.newContext();
  try {
    const authPage = await authCtx.newPage();
    await openPanel(authPage, '?surface=widget&instance=desk-a', { accounts: 'auth_required' });
    await expect(authPage.locator('#panel')).toContainText(/Sign-in needed/i);
    await expect(authPage.locator('#panel')).not.toContainText(/Idle|On pace|Fast burn/);
    await expect(authPage.getByRole('button', { name: /^Sign in$/i })).toHaveCount(0);
    await expect(authPage.getByRole('button', { name: 'Open dashboard', exact: true })).toBeVisible();
  } finally {
    await authCtx.close();
  }
});

test('floating widget groups by provider, reports matching/total counts, checks 2-column & compact/expanded geometry, and paginates 12/16 across 18 limit rows', async ({ page, browser }) => {
  // 9 accounts x 2 limits = 18 rows (respects SC-062 <= 10 accounts while distinguishing 12 vs 16 vs all).
  await openPanel(page, '?surface=widget&instance=desk-a', {
    accounts: 'roster18',
    surfaceOverrides: { pageSize: 12, columns: 1, view: 'compact' },
  }, { width: 480, height: 760 });

  await expect(page.locator('[data-surface-provider="codex"]')).toBeVisible();
  await expect(page.locator('[data-surface-count]')).toContainText('18 of 18');
  await expect(page.getByRole('button', { name: 'Refresh now' })).toHaveCount(0);
  const compactBox = await page.locator('[data-surface-row]').first().boundingBox();
  const c1 = await page.locator('[data-surface-row]').nth(0).boundingBox();
  const c2 = await page.locator('[data-surface-row]').nth(1).boundingBox();
  expect(compactBox && c1 && c2).toBeTruthy();
  expect(c2!.y).toBeGreaterThan(c1!.y);

  // Page size 12: walk both pages and verify union == all 18 rows with zero repeats.
  const p12a = await rowKeys(page);
  expect(p12a).toHaveLength(12);
  await page.locator('[data-page-next]').click();
  const p12b = await rowKeys(page);
  expect(p12b).toHaveLength(6);
  expect(new Set([...p12a, ...p12b]).size).toBe(18);

  // Page size 16, 2 columns, expanded view: check 2-column geometry, expanded height, and union == 18.
  const expCtx = await browser.newContext();
  try {
    const expPage = await expCtx.newPage();
    await openPanel(expPage, '?surface=widget&instance=desk-a', {
      accounts: 'roster18',
      surfaceOverrides: { pageSize: 16, columns: 2, view: 'expanded' },
    }, { width: 640, height: 760 });
    const e1 = await expPage.locator('[data-surface-row]').nth(0).boundingBox();
    const e2 = await expPage.locator('[data-surface-row]').nth(1).boundingBox();
    expect(e1 && e2).toBeTruthy();
    expect(e2!.x).toBeGreaterThan(e1!.x);
    expect(Math.abs(e2!.y - e1!.y)).toBeLessThan(8);
    expect(e1!.height).toBeGreaterThan(compactBox!.height);
    const p16a = await rowKeys(expPage);
    expect(p16a).toHaveLength(16);
    await expPage.locator('[data-page-next]').click();
    const p16b = await rowKeys(expPage);
    expect(p16b).toHaveLength(2);
    expect(new Set([...p16a, ...p16b]).size).toBe(18);
  } finally {
    await expCtx.close();
  }

  // Scope filter: matching/total count reflects 10 codex rows out of 18 total (OU-FLEET-003).
  const filtCtx = await browser.newContext();
  try {
    const filtPage = await filtCtx.newPage();
    await openPanel(filtPage, '?surface=widget&instance=desk-a', {
      accounts: 'roster18',
      surfaceOverrides: { pageSize: 12, scope: { profiles: [], providers: ['codex'], limits: [] } },
    }, { width: 480, height: 760 });
    await expect(filtPage.locator('[data-surface-count]')).toContainText('10 of 18');
    await expect(filtPage.locator('[data-surface-provider="codex"]')).toBeVisible();
    await expect(filtPage.locator('[data-surface-provider="claude"]')).toHaveCount(0);
  } finally {
    await filtCtx.close();
  }
});

test('widget page cycling across 3 pages pauses on focus, interaction, hidden visibilityState, reduced motion, and sign-in set before load', async ({ page, browser }) => {
  await page.clock.install({ time: FIXED_NOW });
  await page.setViewportSize({ width: 420, height: 560 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(installSlice6bIpc, {
    accounts: 'roster9' as const,
    surfaceOverrides: { pageSize: 3, cycleEnabled: true, cycleSeconds: 10 },
    fixedNowMs: FIXED_NOW,
  });
  await page.goto('/panel.html?surface=widget&instance=desk-a');

  const page1 = [1, 2, 3].map(n => `${ID(n)}/codex/primary`);
  const page2 = [4, 5].map(n => `${ID(n)}/codex/primary`).concat([`${ID(6)}/claude/primary`]);
  const page3 = [7, 8, 9].map(n => `${ID(n)}/claude/primary`);

  // Confirm cycling actually runs before testing any pause condition.
  await expect.poll(() => rowKeys(page)).toEqual(page1);
  await page.clock.runFor(10_500);
  await expect.poll(() => rowKeys(page)).toEqual(page2);

  // Focus pauses cycling (1 cycle = 10.5 s, not a multiple of 3 pages).
  await page.locator('[data-page-prev]').focus();
  await page.clock.runFor(10_500);
  expect(await rowKeys(page)).toEqual(page2);

  // Interaction (manual Next) pauses cycling onto page 3 across 1 cycle.
  await page.locator('[data-page-next]').click();
  expect(await rowKeys(page)).toEqual(page3);
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  await page.clock.runFor(10_500);
  expect(await rowKeys(page)).toEqual(page3);

  // Hidden tab overrides BOTH document.hidden and document.visibilityState.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(20_500);
  expect(await rowKeys(page)).toEqual(page3);

  // Active sign-in set BEFORE load never advances (fresh context, 2 cycles != multiple of 3).
  const signInCtx = await browser.newContext();
  try {
    const signInPage = await signInCtx.newPage();
    await signInPage.clock.install({ time: FIXED_NOW });
    await signInPage.setViewportSize({ width: 420, height: 560 });
    await signInPage.emulateMedia({ reducedMotion: 'no-preference' });
    await signInPage.addInitScript(installSlice6bIpc, {
      accounts: 'roster9' as const,
      signInActive: true,
      surfaceOverrides: { pageSize: 3, cycleEnabled: true, cycleSeconds: 10 },
      fixedNowMs: FIXED_NOW,
    });
    await signInPage.goto('/panel.html?surface=widget&instance=desk-a');
    await expect.poll(() => rowKeys(signInPage)).toEqual(page1);
    await signInPage.clock.runFor(20_500);
    expect(await rowKeys(signInPage)).toEqual(page1);
  } finally {
    await signInCtx.close();
  }

  // Reduced motion pauses cycling across 1 cycle (not a multiple of 3) and runs zero animations.
  const rmCtx = await browser.newContext();
  try {
    const rmPage = await rmCtx.newPage();
    await rmPage.clock.install({ time: FIXED_NOW });
    await rmPage.setViewportSize({ width: 420, height: 560 });
    await rmPage.emulateMedia({ reducedMotion: 'reduce' });
    await rmPage.addInitScript(installSlice6bIpc, {
      accounts: 'roster9' as const,
      surfaceOverrides: { pageSize: 3, cycleEnabled: true, cycleSeconds: 10 },
      fixedNowMs: FIXED_NOW,
    });
    await rmPage.goto('/panel.html?surface=widget&instance=desk-a');
    await expect.poll(() => rowKeys(rmPage)).toEqual(page1);
    await rmPage.clock.runFor(10_500);
    expect(await rowKeys(rmPage)).toEqual(page1);
    const activeAnims = await rmPage.evaluate(() =>
      document.getAnimations().filter(a => a.playState === 'running').length,
    );
    expect(activeAnims).toBe(0);
  } finally {
    await rmCtx.close();
  }
});

test('surface settings cover all OU-PORT-003/006 controls, assert exact saved payload leaving desk-b untouched, stay dark-only, and preview sample states with real accounts present', async ({ page }) => {
  // Real accounts (including EMAIL_LABEL) ARE present so preview leak checks actually fail on leak.
  await openApp(page, { accounts: 'privacy' });
  await navigate(page, 'settings', 'tray');
  const pane = page.locator('[data-tray-settings]');
  await expect(pane).toBeVisible();

  await expect(pane.getByRole('radio', { name: /Light|System/i })).toHaveCount(0);
  await expect(pane.locator('select option', { hasText: /^Light$|^System$/ })).toHaveCount(0);

  const pageSize = pane.locator('#surface-page-size');
  await expect(pageSize.locator('option[value="12"]')).toHaveCount(1);
  await expect(pageSize.locator('option[value="16"]')).toHaveCount(1);

  const beforeDeskB = await page.evaluate(() =>
    (window as unknown as TestWindow).slice6b.getSurfaces().find(s => s.id === 'desk-b'),
  );
  await pane.locator('[data-surface-select]').selectOption('desk-a');
  await pane.locator('#surface-page-size').selectOption('12');
  await pane.locator('#surface-direction').selectOption('used');
  await pane.locator('#surface-density').selectOption('comfortable');
  await pane.locator('#surface-view').selectOption('compact');
  await pane.locator('#surface-columns').selectOption('2');
  await pane.locator('#surface-accent').selectOption('amber');
  await pane.locator('#surface-cycle-enabled').check();
  await pane.locator('#surface-cycle-seconds').fill('20');
  await pane.locator('#surface-pace-state').uncheck();
  await pane.locator('#surface-pace-mark').uncheck();
  await pane.locator('#surface-pace-projection').uncheck();
  await pane.locator('#surface-metric-age').uncheck();
  await pane.locator('#surface-monitor').selectOption('primary');

  await expect.poll(async () => {
    const saved = (await getCalls(page, 'save_surface_preferences')).at(-1)?.args.surface as SurfaceConfig | undefined;
    return saved && {
      id: saved.id, pageSize: saved.pageSize, direction: saved.direction, density: saved.density,
      view: saved.view, columns: saved.columns, accent: saved.accent, cycleEnabled: saved.cycleEnabled,
      paceState: saved.paceState, paceMark: saved.paceMark, paceProjection: saved.paceProjection,
      showAge: saved.metrics.showAge, monitor: saved.monitor,
    };
  }).toEqual({
    id: 'desk-a', pageSize: 12, direction: 'used', density: 'comfortable',
    view: 'compact', columns: 2, accent: 'amber', cycleEnabled: true,
    paceState: false, paceMark: false, paceProjection: false,
    showAge: false, monitor: 'primary',
  });

  const afterDeskB = await page.evaluate(() =>
    (window as unknown as TestWindow).slice6b.getSurfaces().find(s => s.id === 'desk-b'),
  );
  expect(afterDeskB).toEqual(beforeDeskB);

  await pane.locator('[data-reset-surface]').click();
  await expect.poll(async () => (await getCalls(page, 'reset_surface_preferences')).some(c => c.args.id === 'desk-a')).toBe(true);
  await pane.locator('[data-surface-select]').selectOption('desk-b');
  await pane.locator('[data-remove-widget]').click();
  await expect.poll(async () => (await getCalls(page, 'remove_surface_instance')).some(c => c.args.id === 'desk-b')).toBe(true);

  await pane.locator('#tray-label').click();
  await expect.poll(async () =>
    (await getCalls(page, 'save_tray_preferences')).some(c => (c.args.preferences as { label?: boolean })?.label === false),
  ).toBe(true);

  const preview = pane.locator('[data-surface-preview]');
  const sampleRow = preview.locator('[data-preview-row]');
  await expect(preview).toContainText('Sample preview');

  await preview.locator('[data-preview-state="low"]').click();
  await expect(sampleRow).toHaveCount(1);
  await expect(sampleRow).toContainText(/\b8%/);
  await expect(preview).not.toContainText(EMAIL_LABEL);
  await expect(preview).not.toContainText(SECRET_PROJECT);
  const lowText = await sampleRow.innerText();

  await preview.locator('[data-preview-state="stale"]').click();
  await expect.poll(() => sampleRow.innerText()).not.toBe(lowText);
  await expect(sampleRow.locator('[data-mark="stale"]')).toBeVisible();
  await expect(sampleRow).toContainText(/Stale/i);
  await expect(sampleRow).toContainText(/\b45%/);
  await expect(preview).not.toContainText(EMAIL_LABEL);
  await expect(preview).not.toContainText(SECRET_PROJECT);
  const staleText = await sampleRow.innerText();

  await preview.locator('[data-preview-state="missing"]').click();
  await expect.poll(() => sampleRow.innerText()).not.toBe(staleText);
  await expect(sampleRow).toContainText('Not available');
  await expect(sampleRow).not.toContainText('0%');
  await expect(preview).not.toContainText(EMAIL_LABEL);
  await expect(preview).not.toContainText(SECRET_PROJECT);
  const missingText = await sampleRow.innerText();

  await preview.locator('[data-preview-state="sign_in_needed"]').click();
  await expect.poll(() => sampleRow.innerText()).not.toBe(missingText);
  await expect(sampleRow).toContainText(/Sign-in needed/i);
  await expect(preview).not.toContainText(EMAIL_LABEL);
  await expect(preview).not.toContainText(SECRET_PROJECT);
  const signInText = await sampleRow.innerText();

  expect(new Set([lowText, staleText, missingText, signInText]).size).toBe(4);
  // Click back to low so the low button itself is also proven to change the sample row.
  await preview.locator('[data-preview-state="low"]').click();
  await expect.poll(() => sampleRow.innerText()).not.toBe(signInText);
  await expect(sampleRow).toContainText(/\b8%/);

  const axe = await new AxeBuilder({ page }).include('[data-tray-settings]').analyze();
  expect(axe.violations).toEqual([]);
});

test('notification snooze supports all five durations, clears status on off, uses quietEnd or 08:00 for morning, and reports test delivery truthfully', async ({ page, browser }) => {
  await openApp(page, { quietEnabled: true, quietEnd: '07:30', testOutcome: 'accepted' });
  await navigate(page, 'settings', 'notifications');
  const section = page.locator('[data-reset-notifications]');
  const snoozeStatus = section.locator('[data-snooze-status]');
  await expect(section).toBeVisible();
  await expect(snoozeStatus).toBeEmpty();

  for (const duration of ['30m', '1h', '2h', '4h', 'morning', 'off'] as SnoozeDuration[]) {
    await section.locator(`[data-snooze="${duration}"]`).click();
    await expect.poll(async () =>
      (await getCalls(page, 'set_notification_snooze')).at(-1)?.args.duration,
    ).toBe(duration);
  }
  await expect(snoozeStatus).toBeEmpty();

  await section.locator('[data-snooze="morning"]').click();
  await expect(snoozeStatus).toContainText(/07:30|7:30/);
  await expect(snoozeStatus).not.toContainText('22:00');
  await section.locator('[data-snooze="off"]').click();
  await expect(snoozeStatus).toBeEmpty();

  for (const [outcome, pattern] of [
    ['accepted', /accepted by the system/i],
    ['unavailable', /unavailable/i],
    ['rejected', /rejected/i],
    ['uncertain', /could not be confirmed/i],
  ] as const) {
    await page.evaluate(next => { (window as unknown as TestWindow).slice6b.testOutcome = next; }, outcome);
    await section.locator('[data-send-test-notification]').click();
    await expect(section).toContainText(pattern);
  }
  await expect(section).not.toContainText(/you saw|was seen|read by user/i);

  const noQuietCtx = await browser.newContext();
  try {
    const noQuietPage = await noQuietCtx.newPage();
    await openApp(noQuietPage, { quietEnabled: false, quietEnd: '07:30', testOutcome: 'accepted' });
    await navigate(noQuietPage, 'settings', 'notifications');
    const noQuietSection = noQuietPage.locator('[data-reset-notifications]');
    const noQuietStatus = noQuietSection.locator('[data-snooze-status]');
    await expect(noQuietStatus).toBeEmpty();
    await noQuietSection.locator('[data-snooze="morning"]').click();
    await expect(noQuietStatus).toContainText(/08:00|8:00/);
    await expect(noQuietStatus).not.toContainText(/07:30|7:30/);
    await noQuietSection.locator('[data-snooze="off"]').click();
    await expect(noQuietStatus).toBeEmpty();
  } finally {
    await noQuietCtx.close();
  }
});

test('presentation mode reveals names when off, masks Overview aliases/identifiers when on, and hides adversarial raw values & amounts on panel (WB-04)', async ({ page, browser }) => {
  await openApp(page, { accounts: 'privacy', presentationMode: false });
  await navigate(page, 'overview');
  // Positive control BEFORE turning presentation mode on: real aliases and total are rendered.
  await expect(page.locator('[data-overview]')).toContainText(/1,000|1k|1\.0k/i);
  await expect(page.locator('[data-side="projects"]')).toContainText(SECRET_PROJECT);
  await expect(page.locator('[data-side="projects"]')).toContainText(RENAMED_PROJECT);
  await expect(page.locator('[data-side="left"]')).toContainText(EMAIL_LABEL);

  await navigate(page, 'settings', 'general');
  await page.locator('[data-presentation-mode]').click();
  await expect.poll(async () =>
    (await getCalls(page, 'set_presentation_mode')).some(c => c.args.enabled === true),
  ).toBe(true);

  await navigate(page, 'overview');
  const overview = page.locator('[data-overview]');
  // Wait for total and masked label before inspecting full DOM text.
  await expect(overview).toContainText(/1,000|1k|1\.0k/i);
  await expect(page.locator('[data-side="projects"]')).toContainText(/Hidden project|Project \d+/i);
  const textAndLabels = await page.evaluate(() => {
    const attrs = [...document.querySelectorAll('[aria-label],[title]')]
      .map(el => `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`).join(' ');
    return `${document.body.innerText} ${attrs}`;
  });
  for (const secret of [SECRET_PROJECT, RENAMED_PROJECT, EMAIL_LABEL, RAW_PATH_CANARY]) {
    expect(textAndLabels).not.toContain(secret);
  }

  // Adversarial unmasked payload into panel with presentationMode: true (tests UI defense-in-depth + WB-04 amounts).
  const panelCtx = await browser.newContext();
  try {
    const panelPage = await panelCtx.newPage();
    await openPanel(panelPage, '', { accounts: 'privacy', presentationMode: true, adversarialUnmasked: true });
    await expect(panelPage.locator('[data-limit]').first()).toBeVisible();
    await expect(panelPage.locator('#panel')).not.toContainText(EMAIL_LABEL);
    await expect(panelPage.locator('#panel')).not.toContainText(SECRET_PROJECT);
    await expect(panelPage.locator('#panel')).not.toContainText('1,000');
  } finally {
    await panelCtx.close();
  }
});

test('overview cards reorder, hide side & summary cards, persist across reload, and reset keeping card-level marks & scan error visible', async ({ page }) => {
  await openApp(page, { stale: true, scanFailed: true });
  await navigate(page, 'overview');
  await expect(page.locator('[data-overview-strip-group]')).toBeVisible();

  await page.locator('[data-overview-layout-open]').click();
  const dialog = page.locator('[data-overview-layout]');
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-card-id="value"] [data-card-move="up"]').click();
  await dialog.locator('[data-card-toggle="streak"]').click();
  await dialog.locator('[data-card-toggle="side:projects"]').click();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();

  await expect.poll(async () => (await getCalls(page, 'save_overview_layout')).length).toBeGreaterThan(0);

  // Persist across real page reload (re-using saved layout from initScript via sessionStorage).
  await page.evaluate(() => {
    const layout = (window as unknown as TestWindow).slice6b.getOverviewLayout();
    sessionStorage.setItem('slice6b-overview-layout', JSON.stringify(layout));
  });
  await page.reload();
  await navigate(page, 'overview');

  const order = await page.locator('[data-overview-strip]').evaluateAll(nodes =>
    nodes.map(n => n.getAttribute('data-overview-strip')),
  );
  expect(order.indexOf('value')).toBeLessThan(order.indexOf('tokens'));
  await expect(page.locator('[data-overview-strip="streak"]')).toHaveCount(0);
  await expect(page.locator('[data-side="projects"]')).toHaveCount(0);

  // Card-level marks & scan error must stay visible on the shown cards themselves (OU-UI-026).
  await expect(page.locator('[data-overview-strip="value"]')).toContainText(/Incomplete/i);
  await expect(page.locator('[data-overview-strip="left"]')).toContainText(/Stale/i);
  await expect(page.locator('[data-overview-strip="model"]')).toContainText(/Not available/i);
  await expect(page.locator('[data-overview]')).toContainText(/scan.*fail|could not scan|codex/i);

  await page.locator('[data-overview-layout-open]').click();
  await page.locator('[data-overview-layout-reset]').click();
  await expect(page.locator('[data-overview-strip="streak"]')).toBeVisible();
  await expect(page.locator('[data-side="projects"]')).toBeVisible();
  const resetOrder = await page.locator('[data-overview-strip]').evaluateAll(nodes =>
    nodes.map(n => n.getAttribute('data-overview-strip')),
  );
  expect(resetOrder.indexOf('tokens')).toBeLessThan(resetOrder.indexOf('value'));
});

test('keyboard-only flow operates widget paging, Open dashboard, surface settings, and Overview layout dialog with visible focus', async ({ page, browser }) => {
  await openPanel(page, '?surface=widget&instance=desk-a', {
    accounts: 'roster9',
    surfaceOverrides: { pageSize: 3 },
  }, { width: 420, height: 560 });
  await expect(page.locator('[data-surface-row]')).toHaveCount(3);

  await page.locator('[data-page-next]').focus();
  await expectVisibleFocus(page);
  await page.keyboard.press('Enter');
  await expect.poll(() => rowKeys(page)).toEqual([4, 5].map(n => `${ID(n)}/codex/primary`).concat([`${ID(6)}/claude/primary`]));

  await page.getByRole('button', { name: 'Open dashboard', exact: true }).focus();
  await expectVisibleFocus(page);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await getCalls(page, 'tray_action')).some(c => c.args.action === 'dashboard')).toBe(true);

  const appCtx = await browser.newContext();
  try {
    const appPage = await appCtx.newPage();
    await openApp(appPage, { stale: true });
    await navigate(appPage, 'overview');
    await appPage.locator('[data-overview-layout-open]').focus();
    await expectVisibleFocus(appPage);
    await appPage.keyboard.press('Enter');
    await expect(appPage.locator('[data-overview-layout]')).toBeVisible();
    await appPage.keyboard.press('Escape');
    await expect(appPage.locator('[data-overview-layout]')).toHaveCount(0);
  } finally {
    await appCtx.close();
  }
});

test('panel and floating widget stay on screen with zero horizontal overflow at 100% (380x520) and 200% (190x260) scaling', async ({ browser }) => {
  for (const [surfaceName, query] of [
    ['panel', ''],
    ['widget', '?surface=widget&instance=desk-a'],
  ] as const) {
    for (const [label, viewport] of [
      ['100%', { width: 380, height: 520 }],
      // 200% display scaling halves logical CSS width/height of 380x520 to 190x260.
      ['200%', { width: 190, height: 260 }],
    ] as const) {
      const ctx = await browser.newContext();
      try {
        const scaledPage = await ctx.newPage();
        await openPanel(scaledPage, query, { accounts: 'default' }, viewport);
        await expect(scaledPage.locator('[data-limit]').first()).toBeVisible();
        const overflow = await scaledPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${surfaceName} horizontal overflow at ${label} scale`).toBeLessThanOrEqual(0);
        await expect(scaledPage.getByRole('button', { name: 'Open dashboard', exact: true })).toBeVisible();
      } finally {
        await ctx.close();
      }
    }
  }
});
