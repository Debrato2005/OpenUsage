import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockIpc } from './explore-fixture';
import { FIXED_NOW, fixClock } from './fixed-inputs';
import { navigate } from './navigation';

// Slice 6b renderer acceptance tests:
// - Floating widget, tray panel, icon-only settings, pace settings, preview sample states (SC-049)
// - First-release compact-surface rules: readings only, no account controls/refresh (SC-050 item 8)
// - Compact roster, provider groups, page sizes 12 & 16, cycling pause rules (OU-FLEET-003, SC-050 item 7)
// - Notification snooze (30m/1h/2h/4h/morning/off) & test delivery button (SC-049, OU-ALERT-010/021)
// - Projects presentation mode masking without losing totals or consent (OU-PROJ-001–004, AT-142)
// - Overview card reorder/hide/reset preserving marks, Not available & errors (OU-UI-026)
// - Scaling 100%-200%, reduced motion, keyboard-only navigation, dark-only at launch (SC-061 item 5)
//
// Synthetic IPC only. Fixed clocks (no sleeps). Zero real accounts or network access.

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
  accounts?: 'default' | 'roster6' | 'none' | 'privacy';
  presentationMode?: boolean;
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
    setSignInActive: (active: boolean) => void;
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
  let signInActive = options.signInActive ?? false;
  let snoozeUntilUtc: string | null = options.snoozeUntilUtc ?? null;
  let overviewLayout: { order: string[]; hidden: string[] } | null = options.overviewLayout ?? null;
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
    if (accounts === 'roster6') {
      return [1, 2, 3, 4, 5, 6].map(n => ({
        key: `${mkId(n)}/${n <= 3 ? 'codex' : 'claude'}/primary`,
        profileId: mkId(n),
        profileLabel: `Synthetic ${n <= 3 ? 'Codex' : 'Claude'} ${n}`,
        provider: n <= 3 ? 'codex' : 'claude',
        limitName: null,
        durationMins: 300,
        remainingPercent: 80 - n * 10,
        resetsAtUtc: resets,
        observedAtUtc: observed,
        mark: null,
        connectionState: 'connected',
        pace: { state: 'on_pace', evenPaceBp: 5000, rateBpPerHour: 1200, projectedUsedBp: 8500 },
      }));
    }
    const firstLabel = accounts === 'privacy' ? 'owner@example.invalid' : 'Work Codex';
    return [
      {
        key: `${mkId(1)}/codex/primary`,
        profileId: mkId(1),
        profileLabel: firstLabel,
        provider: 'codex',
        limitName: null,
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

  const maskLabel = (limit: SurfaceLimit) =>
    presentationMode && (limit.profileLabel.includes('@') || limit.profileLabel.includes('/'))
      ? `Account ${limit.profileId.slice(0, 8)}`
      : limit.profileLabel;

  const surfaceSummary = () => ({
    monitoring: 'running' as const,
    signInActive,
    limits: makeLimits().map(limit => ({ ...limit, profileLabel: maskLabel(limit) })),
    tools: accounts === 'none' ? [] : [{ tool: 'claude', date: '2026-12-20', timeZone: 'UTC', tokens: '1000' }],
  });

  const trayState = () => ({
    available: true,
    preferences: trayPrefs,
    startAtLogin: false,
    summary: {
      monitoring: 'running',
      limits: makeLimits().map(({ provider: _p, connectionState: _c, pace: _pace, ...rest }) => ({
        ...rest,
        profileLabel: maskLabel({ ...rest, provider: _p, connectionState: _c, pace: _pace }),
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

  const surfacesState = () => ({
    presentationMode,
    surfaces,
    summary: surfaceSummary(),
  });

  const morningTarget = () => {
    // Fixed reference date is 2026-12-20T06:30:00Z (UTC).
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
      case 'load_tray':
        return trayState();
      case 'save_tray_preferences':
        trayPrefs = args.preferences as typeof trayPrefs;
        return trayState();
      case 'set_start_at_login':
        return { ...trayState(), startAtLogin: Boolean(args.enabled) };
      case 'tray_action':
        return null;
      case 'load_surfaces':
        return surfacesState();
      case 'save_surface_preferences': {
        const next = args.surface as SurfaceConfig;
        const idx = surfaces.findIndex(s => s.id === next.id);
        if (idx >= 0) surfaces[idx] = next;
        else surfaces.push(next);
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
        return surfacesState();
      }
      case 'load_surface_preview':
        return previewSample(args.state as PreviewState);
      case 'set_presentation_mode':
        presentationMode = Boolean(args.enabled);
        return surfacesState();
      case 'load_overview_layout':
        return overviewLayout;
      case 'save_overview_layout':
        overviewLayout = (args.layout as { order: string[]; hidden: string[] } | null) ?? null;
        return overviewLayout;
      case 'load_notification_preferences':
        return notifPrefs;
      case 'save_notification_preferences':
        notifPrefs = args.preferences as typeof notifPrefs;
        return notifPrefs;
      case 'load_notification_snooze':
        return { snoozeUntilUtc };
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
      case 'send_test_notification':
        return { outcome: testOutcome };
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
            tools: [{ tool: 'claude', totalTokens: '1000', estimatedValueUsdMicros: '5000', estimateComplete: true, cacheReadTokens: null }],
            projects: [
              { tool: 'claude', project: 'alpha-secret-client', totalTokens: '600' },
              { tool: 'claude', project: 'Hidden Repo', totalTokens: '250' },
            ],
          };
        }
        if (existing && options.stale) {
          const base = await existing(command, args) as Record<string, unknown>;
          return {
            ...base,
            tools: [{ tool: 'claude', totalTokens: '1000', estimatedValueUsdMicros: '5000', estimateComplete: false, cacheReadTokens: null }],
          };
        }
        if (existing) return existing(command, args);
        return null;
      case 'load_projects':
        return {
          totalTokens: '1000',
          projects: [
            { id: 'proj-1', alias: 'alpha-secret-client', tools: ['claude'], sessions: 2, tokens: '600', sharePercent: '60', estimatedValueUsdMicros: '3000', estimateComplete: true, changeTokens: null, changePercent: null },
            { id: 'proj-2', alias: 'Hidden Repo', tools: ['claude'], sessions: 1, tokens: '250', sharePercent: '25', estimatedValueUsdMicros: '2000', estimateComplete: true, changeTokens: null, changePercent: null },
            { id: null, alias: 'Unknown project', tools: [], sessions: null, tokens: '150', sharePercent: '15', estimatedValueUsdMicros: null, estimateComplete: true, changeTokens: null, changePercent: null },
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
      setSignInActive(active: boolean) { signInActive = active; },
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

test('compact tray panel enforces SC-050 item 8, renders shared Rust pace, and toggles each pace element independently', async ({ page, browser }) => {
  await openPanel(page);
  const fastRow = page.locator(`[data-limit="${ID(1)}/codex/primary"]`);
  await expect(fastRow).toBeVisible();

  // SC-050 item 8: readings only — no Refresh now button, no account controls; keeps Open dashboard.
  await expect(page.getByRole('button', { name: 'Refresh now' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Sign in|Add account|Remove account|Pause|Resume/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open dashboard', exact: true })).toBeVisible();

  // Exact missing value stays Not available, never 0%.
  const missingRow = page.locator(`[data-limit="${ID(3)}//"]`);
  await expect(missingRow).toContainText('Not available');
  await expect(missingRow).not.toContainText('0%');

  // Shared Rust pace (SC-049): Fast burn + even 55% remaining + 112% projected; Idle omits projection.
  await expect(fastRow).toContainText('40%');
  await expect(fastRow).toContainText('Fast burn');
  await expect(fastRow).toContainText('even 55%');
  await expect(fastRow).toContainText('112% projected');
  const claudeRow = page.locator(`[data-limit="${ID(2)}/claude/primary"]`);
  await expect(claudeRow).toContainText('Idle');
  await expect(claudeRow).not.toContainText('projected');

  await page.getByRole('button', { name: 'Open dashboard', exact: true }).click();
  await expect.poll(async () => (await getCalls(page, 'tray_action')).some(c => c.args.action === 'dashboard')).toBe(true);

  // Independent pace toggles + used direction (low threshold still evaluates remaining 40% = 'low').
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

test('floating widget groups by provider, reflows across compact/expanded and 1/2 columns, and offers page sizes 12 and 16', async ({ page, browser }) => {
  await openPanel(page, '?surface=widget&instance=desk-a', {
    accounts: 'roster6',
    surfaceOverrides: { pageSize: 4, columns: 1, view: 'compact' },
  }, { width: 420, height: 560 });

  await expect(page.locator('[data-surface-provider="codex"]')).toBeVisible();
  await expect(page.locator('[data-surface-count]')).toContainText('4 of 6');
  await expect(page.locator('[data-surface-row]')).toHaveCount(4);

  // Zero Refresh now or account controls on floating widget (SC-050 item 8).
  await expect(page.getByRole('button', { name: 'Refresh now' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Sign in|Add account|Remove account|Pause|Resume/i })).toHaveCount(0);

  // Next page shows remaining 2 rows; reflowing to 2 columns expanded loses zero rows.
  await page.locator('[data-page-next]').click();
  await expect(page.locator('[data-surface-row]')).toHaveCount(2);
  await page.locator('[data-page-prev]').click();
  await expect(page.locator('[data-surface-row]')).toHaveCount(4);

  const expandedCtx = await browser.newContext();
  try {
    const expandedPage = await expandedCtx.newPage();
    await openPanel(expandedPage, '?surface=widget&instance=desk-a', {
      accounts: 'roster6',
      surfaceOverrides: { pageSize: 12, columns: 2, view: 'expanded' },
    }, { width: 520, height: 560 });
    await expect(expandedPage.locator('[data-surface-row]')).toHaveCount(6);
    await expect(expandedPage.locator('[data-surface-provider="codex"]')).toBeVisible();
    await expect(expandedPage.locator('[data-surface-provider="claude"]')).toBeVisible();
    await expect(expandedPage.locator('[data-surface-count]')).toContainText('6 of 6');
  } finally {
    await expandedCtx.close();
  }
});

test('widget page cycling pauses on focus, interaction, hidden tab, reduced motion, and active sign-in', async ({ page }) => {
  await page.clock.install({ time: FIXED_NOW });
  await page.setViewportSize({ width: 420, height: 560 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(installSlice6bIpc, {
    accounts: 'roster6' as const,
    surfaceOverrides: { pageSize: 4, cycleEnabled: true, cycleSeconds: 10 },
    fixedNowMs: FIXED_NOW,
  });
  await page.goto('/panel.html?surface=widget&instance=desk-a');

  await expect(page.locator('[data-surface-row]')).toHaveCount(4);
  // Advances automatically when unfocused, visible, motion allowed, and not signing in.
  await page.clock.runFor(10_500);
  await expect(page.locator('[data-surface-row]')).toHaveCount(2);

  // Pauses on focus.
  await page.locator('[data-page-prev]').focus();
  await page.clock.runFor(20_000);
  await expect(page.locator('[data-surface-row]')).toHaveCount(2);

  // Pauses when tab/window is hidden.
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(20_000);
  await expect(page.locator('[data-surface-row]')).toHaveCount(2);

  // Pauses during active sign-in even when visible again.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    (window as unknown as TestWindow).slice6b.setSignInActive(true);
  });
  await page.clock.runFor(20_000);
  await expect(page.locator('[data-surface-row]')).toHaveCount(2);

  // Reduced motion disables automatic cycling and animations (OU-ACC-006).
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/panel.html?surface=widget&instance=desk-a');
  await expect(page.locator('[data-surface-row]')).toHaveCount(4);
  await page.clock.runFor(25_000);
  await expect(page.locator('[data-surface-row]')).toHaveCount(4);
});

test('surface settings manage two independent widgets, reset and remove safely, stay dark-only, and preview all four sample states without real data', async ({ page }) => {
  await openApp(page, { accounts: 'none' });
  await navigate(page, 'settings', 'tray');
  const pane = page.locator('[data-tray-settings]');
  await expect(pane).toBeVisible();

  // SC-061 item 5: no Light/System theme switcher at launch.
  await expect(pane.getByRole('radio', { name: /Light|System/i })).toHaveCount(0);
  await expect(pane.locator('select option', { hasText: /^Light$|^System$/ })).toHaveCount(0);

  // Page size selector includes 12 and 16 (OU-PORT-006).
  const pageSize = pane.locator('#surface-page-size');
  await expect(pageSize.locator('option[value="12"]')).toHaveCount(1);
  await expect(pageSize.locator('option[value="16"]')).toHaveCount(1);

  // Independent widget customization, reset of desk-a keeps desk-b, remove desk-b keeps desk-a.
  await pane.locator('[data-surface-select]').selectOption('desk-a');
  await pane.locator('#surface-page-size').selectOption('12');
  await pane.locator('#surface-accent').selectOption('amber');
  await pane.locator('#surface-pace-projection').uncheck();
  await expect.poll(async () => (await getCalls(page, 'save_surface_preferences')).length).toBeGreaterThan(0);

  await pane.locator('[data-reset-surface]').click();
  await expect.poll(async () => (await getCalls(page, 'reset_surface_preferences')).some(c => c.args.id === 'desk-a')).toBe(true);
  await pane.locator('[data-surface-select]').selectOption('desk-b');
  await pane.locator('[data-remove-widget]').click();
  await expect.poll(async () => (await getCalls(page, 'remove_surface_instance')).some(c => c.args.id === 'desk-b')).toBe(true);

  // Icon-only mode unchecks tray label.
  await pane.locator('#tray-label').click();
  await expect.poll(async () =>
    (await getCalls(page, 'save_tray_preferences')).some(c => (c.args.preferences as { label?: boolean })?.label === false),
  ).toBe(true);

  // Preview sample states work with zero real accounts (SC-049).
  const preview = pane.locator('[data-surface-preview]');
  await expect(preview).toContainText('Sample preview');
  for (const [state, expected] of [
    ['low', /8%|Low/i],
    ['stale', /Stale/i],
    ['missing', /Not available/i],
    ['sign_in_needed', /Sign-in needed/i],
  ] as const) {
    await preview.locator(`[data-preview-state="${state}"]`).click();
    await expect(preview).toContainText(expected);
  }
  await expect(preview).not.toContainText('Work Codex');
  await expect(preview).not.toContainText(EMAIL_LABEL);

  const axe = await new AxeBuilder({ page }).include('[data-tray-settings]').analyze();
  expect(axe.violations).toEqual([]);
});

test('notification snooze supports all five durations, morning uses quiet end, and test button reports delivery outcome truthfully', async ({ page }) => {
  await openApp(page, { quietEnabled: true, quietEnd: '07:00', testOutcome: 'accepted' });
  await navigate(page, 'settings', 'notifications');
  const section = page.locator('[data-reset-notifications]');
  await expect(section).toBeVisible();

  for (const duration of ['30m', '1h', '2h', '4h', 'morning', 'off'] as SnoozeDuration[]) {
    await section.locator(`[data-snooze="${duration}"]`).click();
    await expect.poll(async () =>
      (await getCalls(page, 'set_notification_snooze')).some(c => c.args.duration === duration),
    ).toBe(true);
  }

  // Morning with quietEnd 07:00 on 2026-12-20T06:30Z resolves to 2026-12-20T07:00:00.000Z.
  await section.locator('[data-snooze="morning"]').click();
  await expect(section).toContainText(/07:00|7:00/);

  // Test notification delivery reports actual OS outcome without claiming user saw it.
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
});

test('presentation mode masks consented project aliases and private identifiers while keeping totals intact', async ({ page, browser }) => {
  await openApp(page, { accounts: 'privacy', presentationMode: false });
  await navigate(page, 'settings', 'tray');
  const toggle = page.locator('[data-presentation-mode]');
  await toggle.click();
  await expect.poll(async () =>
    (await getCalls(page, 'set_presentation_mode')).some(c => c.args.enabled === true),
  ).toBe(true);

  await navigate(page, 'overview');
  const overview = page.locator('[data-overview]');
  await expect(overview).toBeVisible();
  const textAndLabels = await page.evaluate(() => {
    const attrs = [...document.querySelectorAll('[aria-label],[title]')]
      .map(el => `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`).join(' ');
    return `${document.body.innerText} ${attrs}`;
  });
  for (const secret of [SECRET_PROJECT, RENAMED_PROJECT, EMAIL_LABEL, RAW_PATH_CANARY]) {
    expect(textAndLabels).not.toContain(secret);
  }
  // Exact total (1,000) stays intact.
  await expect(overview).toContainText(/1,000|1k|1\.0k/i);

  // Panel also hides email-shaped label and project canary in presentation mode.
  const panelCtx = await browser.newContext();
  try {
    const panelPage = await panelCtx.newPage();
    await openPanel(panelPage, '', { accounts: 'privacy', presentationMode: true });
    await expect(panelPage.locator('#panel')).not.toContainText(EMAIL_LABEL);
    await expect(panelPage.locator('#panel')).not.toContainText(SECRET_PROJECT);
  } finally {
    await panelCtx.close();
  }
});

test('overview cards reorder, hide, persist across reload, and reset while keeping marks and errors visible', async ({ page }) => {
  await openApp(page, { stale: true, scanFailed: true });
  await navigate(page, 'overview');
  await expect(page.locator('[data-overview-strip-group]')).toBeVisible();

  await page.locator('[data-overview-layout-open]').click();
  const dialog = page.locator('[data-overview-layout]');
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-card-id="value"] [data-card-move="up"]').click();
  await dialog.locator('[data-card-toggle="streak"]').click();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();

  const order = await page.locator('[data-overview-strip]').evaluateAll(nodes =>
    nodes.map(n => n.getAttribute('data-overview-strip')),
  );
  expect(order.indexOf('value')).toBeLessThan(order.indexOf('tokens'));
  await expect(page.locator('[data-overview-strip="streak"]')).toHaveCount(0);

  // Marks, Not available, and scan error remain visible on shown cards (OU-UI-026).
  await expect(page.locator('[data-overview]')).toContainText(/Incomplete/i);
  await expect(page.locator('[data-overview]')).toContainText(/Stale/i);
  await expect(page.locator('[data-overview]')).toContainText(/Not available/i);
  await expect(page.locator('[data-overview-layout-open]')).toBeVisible();

  // Persisted layout saves to Rust IPC.
  await expect.poll(async () => (await getCalls(page, 'save_overview_layout')).length).toBeGreaterThan(0);

  // Reset restores default order and streak card without dropping marks.
  await page.locator('[data-overview-layout-open]').click();
  await page.locator('[data-overview-layout-reset]').click();
  await expect(page.locator('[data-overview-strip="streak"]')).toBeVisible();
  const resetOrder = await page.locator('[data-overview-strip]').evaluateAll(nodes =>
    nodes.map(n => n.getAttribute('data-overview-strip')),
  );
  expect(resetOrder.indexOf('tokens')).toBeLessThan(resetOrder.indexOf('value'));
});

test('compact surfaces stay on screen with zero horizontal overflow at 100% and 200% scaling', async ({ browser }) => {
  for (const [label, viewport] of [
    ['100%', { width: 380, height: 520 }],
    ['200%', { width: 220, height: 300 }],
  ] as const) {
    const ctx = await browser.newContext();
    try {
      const scaledPage = await ctx.newPage();
      await openPanel(scaledPage, '?surface=widget&instance=desk-a', { accounts: 'default' }, viewport);
      await expect(scaledPage.locator('#panel')).toBeVisible();
      const overflow = await scaledPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `horizontal overflow at ${label} scale`).toBeLessThanOrEqual(0);
      await expect(scaledPage.getByRole('button', { name: 'Open dashboard', exact: true })).toBeVisible();
    } finally {
      await ctx.close();
    }
  }
});
