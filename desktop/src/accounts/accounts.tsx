import { Fragment, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { Collapsible, CollapsiblePanel } from '../components/ui/collapsible';
import { Field, FieldLabel } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { invoke, type LocalLogsView, type ProfileAuthMode, type ProfileProvider, type ProfileRecord, type QuotaHistoryEntry, type SavedProfileActivity, type SavedProfileQuota, type SavedQuotaWindow } from '../contracts';
import { localLogToolNames, localLogToolTints, providerNames, providerTints, orderedTools } from '../local-tools';
import { BigNumber } from '../overview-charts';
import { ActivityDetails, ReadingDetails } from '../overview-glance';
import { DetailLink } from '../detail-panel';
import { ResetCountdown } from '../reset-countdown';
import { Segmented } from '../viz';
import { planNames as PLAN_NAMES } from './readings';
import {
  AXIS_TICKS,
  RunwayTrack,
  formatRelativeObserved,
  nextResetUnix,
  quotaLimitWindows,
  remainingLevel,
  timelineX,
  usablePercent,
} from './runway';

export type AccountSort = 'left' | 'reset' | 'name';
export type AccountsPageView = 'accounts' | 'activity';

const CONNECTION_LABELS: Record<ProfileRecord['connectionState'], string> = {
  connected: 'Connected',
  authentication_required: 'Not connected',
  unauthorized: 'Session expired',
  offline: 'Offline',
  unsupported: 'Unsupported account',
  error: 'Connection error',
};

const FRESHNESS_LABELS = {
  unknown: 'Freshness unknown',
  fresh: 'Current',
  stale: 'Stale',
} as const;

export const CODEX_TINT = localLogToolTints.codex;
export const USER_KEY_PROVIDERS: ProfileProvider[] = ['openrouter', 'glm', 'deepseek', 'kimi', 'minimax', 'cline'];
export const PROVIDER_ORDER: ProfileProvider[] = [
  'codex',
  'claude',
  'antigravity',
  'gemini',
  'github-copilot',
  'kiro',
  'openrouter',
  'glm',
  'deepseek',
  'kimi',
  'minimax',
  'cline',
  'fixture_api',
  'fixture_device',
];

export function profileProvider(profile: ProfileRecord): ProfileProvider {
  return profile.provider ?? 'codex';
}

export function ProviderBadge({ provider, row = false }: { provider: ProfileProvider; row?: boolean }) {
  return <span className="provider-badge" {...(row ? { 'data-provider-badge': provider } : {})} data-tint={providerTints[provider]}>
    <i aria-hidden="true" />
    <span>{providerNames[provider]}</span>
  </span>;
}

export function connectionLabel(profile: ProfileRecord): string {
  return profile.archived ? 'Archived' : CONNECTION_LABELS[profile.connectionState];
}

export function sortAccounts(
  profiles: ProfileRecord[],
  quotas: Record<string, SavedProfileQuota | null | undefined>,
  sort: AccountSort,
): ProfileRecord[] {
  return [...profiles].sort((a, b) => {
    if (sort === 'left') {
      const la = usablePercent(quotas[a.id]);
      const lb = usablePercent(quotas[b.id]);
      if (la !== null && lb !== null && la !== lb) return lb - la;
      if (la !== null && lb === null) return -1;
      if (la === null && lb !== null) return 1;
      // Tie-breaker: soonest reset first (OU-UI-030, AT-135).
      const ra = nextResetUnix(quotas[a.id]) ?? Infinity;
      const rb = nextResetUnix(quotas[b.id]) ?? Infinity;
      if (ra !== rb) return ra - rb;
    } else if (sort === 'reset') {
      const ra = nextResetUnix(quotas[a.id]) ?? Infinity;
      const rb = nextResetUnix(quotas[b.id]) ?? Infinity;
      if (ra !== rb) return ra - rb;
    }
    return a.label.localeCompare(b.label);
  });
}

/** Group active accounts by provider so unlike limits are never ranked together. */
export function groupAccountsByProvider(
  profiles: ProfileRecord[],
  quotas: Record<string, SavedProfileQuota | null | undefined>,
  sort: AccountSort,
): { provider: ProfileProvider; profiles: ProfileRecord[] }[] {
  return PROVIDER_ORDER
    .map(provider => ({
      provider,
      profiles: sortAccounts(profiles.filter(p => profileProvider(p) === provider), quotas, sort),
    }))
    .filter(group => group.profiles.length > 0);
}

/** Top toolbar for Accounts: sort selector, refresh all, add account, and inline name creation panel. */
export function AccountsBar({
  pageView,
  onPageView,
  sort,
  onSort,
  loading,
  busy,
  canRefreshAll,
  refreshingAny,
  onRefreshAll,
  createOpen,
  onToggleCreate,
  onAddAccount,
  createToggleRef,
  onProviderChange,
  provider,
  authMode,
  onAuthModeChange,
  label,
  onLabelChange,
  onCreateSubmit,
  routes,
  createInputRef,
  invalidCreateLabel,
  createError,
  capacityText,
  statusBanner,
  loadError,
  onReload,
}: {
  pageView: AccountsPageView;
  onPageView: (next: AccountsPageView) => void;
  sort: AccountSort;
  onSort: (next: AccountSort) => void;
  loading: boolean;
  busy: boolean;
  canRefreshAll: boolean;
  refreshingAny: boolean;
  onRefreshAll: () => void;
  createOpen: boolean;
  onToggleCreate: () => void;
  onAddAccount: () => void;
  createToggleRef: React.RefObject<HTMLButtonElement | null>;
  provider: ProfileProvider;
  onProviderChange: (next: ProfileProvider) => void;
  authMode: ProfileAuthMode;
  onAuthModeChange: (next: ProfileAuthMode) => void;
  label: string;
  onLabelChange: (value: string) => void;
  onCreateSubmit: (form: HTMLFormElement) => void;
  routes: boolean;
  createInputRef: React.RefObject<HTMLInputElement | null>;
  invalidCreateLabel: boolean;
  createError: ReactNode;
  capacityText: string;
  statusBanner: ReactNode;
  loadError: ReactNode;
  onReload?: (() => void) | undefined;
}) {
  return <>
    <header className="deck-bar accounts-bar" data-accounts-bar>
      <Segmented
        label="Accounts view"
        value={pageView}
        options={[['accounts', 'Accounts'], ['activity', 'Activity']] as const}
        onChange={onPageView}
      />
      {pageView === 'accounts' && <Segmented
        label="Sort accounts"
        value={sort}
        options={[['left', 'Most left'], ['reset', 'Next reset'], ['name', 'Name']] as const}
        onChange={onSort}
      />}
      <span className="accounts-bar-grow" />
      <div className="accounts-bar-actions">
        <span className="muted-tag" data-accounts-capacity>{capacityText}</span>
        <Button
          type="button"
          variant="outline"
          className="secondary-button"
          data-account-refresh-all
          disabled={busy || loading || !canRefreshAll || refreshingAny}
          onClick={onRefreshAll}
        >{refreshingAny ? 'Refreshing…' : 'Refresh all'}</Button>
        <Button
          ref={createToggleRef}
          type="button"
          className="primary-button"
          data-account-connect
          data-profile-add
          aria-expanded={createOpen}
          aria-controls="profile-add-panel"
          disabled={busy || loading}
          onClick={onAddAccount}
        >Add account</Button>
      </div>
    </header>
    <div className="accounts-banners">
      {statusBanner}
      {loadError}
      {onReload && <div className="profile-actions"><Button className="text-button" variant="ghost" type="button" disabled={busy || loading} onClick={onReload}>Reload profiles</Button></div>}
      <Collapsible open={createOpen} className="profile-add-disclosure">
        <CollapsiblePanel keepMounted id="profile-add-panel">
          <form className="profile-create-form" onSubmit={event => { event.preventDefault(); onCreateSubmit(event.currentTarget); }}>
            <div className="profile-create-field">
              <label className="coss-field-label inline-flex items-center gap-2 font-medium text-base/4.5 text-foreground sm:text-sm/4" htmlFor="profile-provider">Provider</label>
              <select
                id="profile-provider"
                name="profile-provider"
                disabled={busy || loading}
                value={provider}
                onChange={event => onProviderChange(event.target.value as ProfileProvider)}
              >
                <option value="codex">Codex</option>
                <option value="claude">Claude Code</option>
                <option value="gemini">Gemini CLI</option>
                <option value="antigravity">Antigravity</option>
                <option value="github-copilot">GitHub Copilot</option>
                <option value="kiro">Kiro</option>
                <option value="openrouter">OpenRouter</option>
                <option value="glm">GLM</option>
                <option value="deepseek">DeepSeek</option>
                <option value="kimi">Kimi</option>
                <option value="minimax">MiniMax</option>
                <option value="cline">Cline</option>
                {routes && <>
                  <option value="fixture_api">Fixture API</option>
                  <option value="fixture_device">Fixture Device</option>
                  <option disabled>Fixture Unsupported · No supported sign-in</option>
                </>}
              </select>
            </div>
            {provider === 'codex' && <div className="profile-create-field">
              <label className="coss-field-label inline-flex items-center gap-2 font-medium text-base/4.5 text-foreground sm:text-sm/4" htmlFor="profile-auth-mode">Sign-in method</label>
              <select
                id="profile-auth-mode"
                name="profile-auth-mode"
                disabled={busy || loading}
                value={authMode}
                onChange={event => onAuthModeChange(event.target.value as ProfileAuthMode)}
              >
                <option value="device_code">Device code</option>
                <option value="browser">Browser (port 1455)</option>
              </select>
            </div>}
            <Field className="profile-create-field profile-create-alias">
              <FieldLabel htmlFor="profile-label">Alias</FieldLabel>
              <Input
                ref={createInputRef}
                id="profile-label"
                name="profile-label"
                type="text"
                autoComplete="off"
                maxLength={1024}
                disabled={busy || loading}
                value={label}
                aria-invalid={invalidCreateLabel}
                aria-describedby={invalidCreateLabel ? 'profiles-error' : undefined}
                onChange={event => onLabelChange(event.target.value)}
              />
            </Field>
            {(provider === 'fixture_api' || USER_KEY_PROVIDERS.includes(provider)) && createOpen && <div className="profile-create-field">
              <label htmlFor="account-key">API key</label>
              <input id="account-key" name="apiKey" type="password" required autoComplete="off" maxLength={8192} disabled={busy} />
            </div>}
            <div className="profile-create-actions">
              <Button className="primary-button" type="submit" disabled={busy || loading}>Add account</Button>
              <Button type="button" variant="ghost" className="text-button" disabled={busy || loading} onClick={onToggleCreate}>Cancel</Button>
            </div>
            {createError}
          </form>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  </>;
}

/** Column labels and aligned 24h-to-7d runway timeline ticks. */
export function AccountsTableHead() {
  return <div className="accounts-head" aria-hidden="true">
    <span>Account</span>
    <span>Least left</span>
    <span>Windows</span>
    <span className="accounts-axis">
      {AXIS_TICKS.map(([h, name]) => <span key={name} style={{ left: `${timelineX(h) * 100}%` }}>{name}</span>)}
    </span>
  </div>;
}

function WindowMeter({ window, slack }: { window: SavedQuotaWindow | null; slack: boolean }) {
  if (!window) {
    return <span className="account-row-win slack">
      <span>Window</span>
      <b>Not available</b>
      <i className="account-row-win-bar" aria-hidden="true" />
    </span>;
  }
  const level = remainingLevel(window.derivedRemainingPercent);
  return <span className={`account-row-win${slack ? ' slack' : ''}`} data-level={level}>
    <span>{window.label}</span>
    <b>{window.derivedRemainingPercent}%</b>
    <i className="account-row-win-bar" style={{ '--v': `${window.derivedRemainingPercent}%` } as React.CSSProperties} aria-hidden="true" />
  </span>;
}

/** One account row displaying capacity left, window meters, saved 24h runway, next reset markers, and quick sign-in. */
export function AccountRow({
  profile,
  quota,
  history,
  selected,
  working,
  busy,
  nowSec,
  queue,
  onSelect,
  onQuickSignIn,
  onKeyMove,
}: {
  profile: ProfileRecord;
  quota: SavedProfileQuota | null | undefined;
  history: QuotaHistoryEntry[] | undefined;
  selected: boolean;
  working: boolean;
  busy: boolean;
  nowSec: number;
  queue?: 'queued' | 'delayed' | null | undefined;
  onSelect: () => void;
  onQuickSignIn: () => void;
  onKeyMove: (direction: -1 | 1) => void;
}) {
  const usable = usablePercent(quota);
  const level = remainingLevel(usable);
  const connected = profile.connectionState === 'connected' && !profile.archived;
  const needsSignIn = !profile.archived && profile.connectionState !== 'connected';
  const ago = formatRelativeObserved(quota?.observedAtUtc, nowSec * 1000);
  const statusText = queue ? queue === 'delayed' ? 'Delayed' : 'Queued' : working
    ? 'Refreshing…'
    : connected && ago
      ? `Connected, ${ago}`
      : ago && needsSignIn
        ? `${connectionLabel(profile)}, ${ago}`
        : connectionLabel(profile);

  const provider = profileProvider(profile);
  const pools = (quota?.limits ?? []).filter(item => item.primary || item.secondary || item.monthlyCreditLimit);
  const { primary, secondary } = quotaLimitWindows(quota);
  const tighter = primary && secondary
    ? primary.derivedRemainingPercent <= secondary.derivedRemainingPercent ? 'primary' : 'secondary'
    : primary ? 'primary' : secondary ? 'secondary' : null;

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown') { event.preventDefault(); onKeyMove(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); onKeyMove(-1); }
  }

  return <li className="account-row" data-selected={selected || undefined} data-level={level}>
    <button
      type="button"
      className="account-row-button"
      data-account-row={profile.id}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
    >
      <span className="account-row-meta">
        <ProviderBadge provider={provider} row />
        <strong className="account-row-name"><bdi>{profile.label}</bdi></strong>
        {profile.environment !== 'native' && <span className="account-row-sub">WSL profile</span>}
        <span className="account-row-status" data-off={!connected || undefined}>
          <span className="account-row-dot" aria-hidden="true" />
          <span>{statusText}</span>
        </span>
      </span>
      <span className="account-row-usable">{usable === null ? 'Not available' : `${usable}%`}</span>
      <span className="account-row-windows">
        {pools.length > 0 ? pools.map((limit, idx) => <Fragment key={limit.limitId}>
          {(pools.length > 1 || limit.limitName && limit.limitName !== providerNames[provider]) && <span className="account-row-limit-pool">{limit.limitName ?? limit.limitId}</span>}
          {limit.primary && <WindowMeter window={limit.primary} slack={idx === 0 ? tighter !== 'primary' : false} />}
          {limit.secondary && <WindowMeter window={limit.secondary} slack={idx === 0 ? tighter !== 'secondary' : false} />}
          {limit.monthlyCreditLimit && <span className="account-row-limit-pool">Credits: {limit.monthlyCreditLimit}</span>}
        </Fragment>) : <WindowMeter window={null} slack />}
      </span>
      <span className="account-row-right">
        <RunwayTrack quota={quota} history={history} connected={connected} nowSec={nowSec} tintSlot={providerTints[provider]} />
      </span>
    </button>
    {needsSignIn && <div className="account-row-quick">
      <Button
        type="button"
        variant="default"
        data-row-signin={profile.id}
        disabled={busy || working}
        onClick={onQuickSignIn}
      >{profile.connectionState === 'unauthorized' ? 'Reconnect' : 'Sign in'}</Button>
    </div>}
  </li>;
}

const exactNumbers = new Intl.NumberFormat('en-US');
export function ExactCount({ value }: { value: string | null }) {
  if (value === null) return <bdi>Not available</bdi>;
  // DM Sans tnum widens commas, so only the digit groups use tabular figures.
  return <bdi>{exactNumbers.format(BigInt(value)).split(',').map((group, index) => <Fragment key={index}>{index > 0 && ','}<span className="tabular-digits">{group}</span></Fragment>)}</bdi>;
}

function taskDuration(seconds: string | null | undefined) {
  if (seconds === null || seconds === undefined) return null;
  const total = BigInt(seconds), hours = total / 3600n, minutes = total % 3600n / 60n;
  return hours ? `${hours}h ${minutes}m` : minutes ? `${minutes}m ${total % 60n}s` : `${total}s`;
}

const dayCount = (days: string | null | undefined) => days === null || days === undefined ? null : `${days} ${days === '1' ? 'day' : 'days'}`;

/** Factual summary figures for the selected account inspector, with the reading details and the usage view. */
export function InspectorFacts({
  profile,
  quota,
  activity,
  loadingQuota,
  loadingActivity,
  onViewUsage,
  active = true,
}: {
  profile: ProfileRecord;
  quota: SavedProfileQuota | null | undefined;
  activity: SavedProfileActivity | null | undefined;
  loadingQuota: boolean;
  loadingActivity: boolean;
  onViewUsage: () => void;
  active?: boolean;
}) {
  const reset = nextResetUnix(quota);
  const summary = activity?.summary;
  const lifetime = summary?.lifetimeTokens ?? null;
  const peak = summary?.peakDailyTokens ?? null;
  const bindingId = quota?.bindingId ?? null;
  const [plan, setPlan] = useState<string | null>(null);
  useEffect(() => {
    setPlan(null);
    if (!active || !bindingId) return;
    let current = true;
    invoke('load_profile_plan', { profileId: profile.id, bindingId }).then(value => {
      if (current && value.profileId === profile.id && value.bindingId === bindingId && value.plan) setPlan(PLAN_NAMES[value.plan] ?? value.plan);
    }).catch(() => {});
    return () => { current = false; };
  }, [profile.id, bindingId, active]);

  const provenance = <ActivityDetails activity={activity ?? null} provider={profile.provider} />;
  const none = loadingActivity ? 'Loading…' : 'Not available';
  const count = (label: string, raw: string | null) => <DetailLink
    label={`${label} details`}
    details={<dl className="detail-rows"><dt>Exact value</dt><dd><ExactCount value={raw} /></dd>{provenance}</dl>}
  >{raw === null ? none : <BigNumber value={BigInt(raw)} />}</DetailLink>;
  const streak = dayCount(summary?.currentStreakDays);
  const task = taskDuration(summary?.longestRunningTurnSec);
  const readingDetails = <dl className="detail-rows" aria-label="Reading details">
    <dt>Plan</dt><dd>{plan ?? 'Not available'}</dd>
    <dt>Connection</dt><dd>{connectionLabel(profile)}</dd>
    <dt>Reset credits</dt><dd>{quota?.availableResetCredits ?? 'Not available'}</dd>
    {quota ? <ReadingDetails quota={quota} provider={profile.provider} /> : <><dt>Observed</dt><dd>Not available</dd></>}
  </dl>;

  return <section className="inspector-section" aria-label="Account summary">
    <dl className="inspector-facts">
      <div>
        <dt>Freshness</dt>
        <dd data-empty={!quota || undefined}>{quota ? FRESHNESS_LABELS[quota.freshness] : loadingQuota ? 'Loading…' : 'Not available'}</dd>
      </div>
      <div>
        <dt>Expected reset</dt>
        <dd data-empty={reset === null || undefined}>{reset !== null ? <ResetCountdown detached resetsAtUnix={reset} /> : 'Not available'}</dd>
      </div>
      <div>
        <dt>Reset credits</dt>
        <dd data-empty={!quota || quota.availableResetCredits === null || quota.availableResetCredits === undefined || undefined}>{quota ? quota.availableResetCredits === null || quota.availableResetCredits === undefined ? 'Not available' : <DetailLink
          label="Reset credits details"
          details={<dl className="detail-rows"><dt>Reset credits</dt><dd>{quota.availableResetCredits}</dd><ReadingDetails quota={quota} provider={profile.provider} /></dl>}
        >{quota.availableResetCredits}</DetailLink> : 'Not available'}</dd>
      </div>
      <div>
        <dt>Plan</dt>
        <dd data-empty={!plan || undefined}>{plan ?? 'Not available'}</dd>
      </div>
      <div>
        <dt>Lifetime tokens</dt>
        <dd data-account-fact="lifetime" data-exact-value={lifetime ?? undefined} data-empty={lifetime === null || undefined}>{count('Lifetime', lifetime)}</dd>
      </div>
      <div>
        <dt>Peak day</dt>
        <dd data-account-fact="peak" data-exact-value={peak ?? undefined} data-empty={peak === null || undefined}>{count('Peak day', peak)}</dd>
      </div>
      <div>
        <dt>Streak</dt>
        <dd data-account-fact="streak" data-empty={!streak || undefined}><DetailLink
          label="Streak details"
          details={<dl className="detail-rows"><dt>Current streak</dt><dd>{streak ?? 'Not available'}</dd><dt>Longest streak</dt><dd>{dayCount(summary?.longestStreakDays) ?? 'Not available'}</dd>{provenance}</dl>}
        >{streak ?? none}</DetailLink></dd>
      </div>
      <div>
        <dt>Longest task</dt>
        <dd data-account-fact="task" data-empty={!task || undefined}><DetailLink
          label="Longest task details"
          details={<dl className="detail-rows"><dt>Longest task</dt><dd>{task ?? 'Not available'}</dd>{provenance}</dl>}
        >{task ?? none}</DetailLink></dd>
      </div>
    </dl>
    <div className="inspector-facts-actions">
      <DetailLink label="Reading details" className="inspector-facts-link" details={readingDetails}>Reading details</DetailLink>
      <button type="button" className="detail-link inspector-facts-link" data-account-view-usage={profile.id} onClick={onViewUsage}>View usage</button>
    </div>
  </section>;
}

/** Bottom summary strip showing Codex and detected local log tools with their categorical colors. */
export function AccountsFooter({
  activeCount,
  localLogs,
}: {
  activeCount: number;
  localLogs: LocalLogsView | null;
}) {
  const nonQuotaTools = localLogs
    ? orderedTools(localLogs.tools.filter(item => item.tool !== 'codex' && (item.detected || item.granted)).map(item => item.tool))
    : [];

  return <footer className="accounts-foot">
    <div className="accounts-foot-item" data-tint={CODEX_TINT}>
      <i aria-hidden="true" />
      <span><b>{localLogToolNames.codex}</b>{activeCount} {activeCount === 1 ? 'account' : 'accounts'} · Live quota</span>
    </div>
    {nonQuotaTools.map(tool => <div key={tool} className="accounts-foot-item" data-tint={localLogToolTints[tool]}>
      <i aria-hidden="true" />
      <span><b>{localLogToolNames[tool]}</b>Local logs in Overview</span>
    </div>)}
  </footer>;
}
