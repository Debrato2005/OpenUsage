import type { KeyboardEvent, ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { Collapsible, CollapsiblePanel } from '../components/ui/collapsible';
import { Field, FieldLabel } from '../components/ui/field';
import { Input } from '../components/ui/input';
import type { LocalLogsView, ProfileRecord, QuotaHistoryEntry, SavedProfileActivity, SavedProfileQuota, SavedQuotaWindow } from '../contracts';
import { localLogToolNames, localLogToolTints, orderedTools } from '../local-tools';
import { BigNumber } from '../overview-charts';
import { DetailLink } from '../detail-panel';
import { ResetCountdown } from '../reset-countdown';
import { Segmented } from '../viz';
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
    } else if (sort === 'reset') {
      const ra = nextResetUnix(quotas[a.id]) ?? Infinity;
      const rb = nextResetUnix(quotas[b.id]) ?? Infinity;
      if (ra !== rb) return ra - rb;
    }
    return a.label.localeCompare(b.label);
  });
}

/** Top toolbar for Accounts: sort selector, refresh all, add account, and inline name creation panel. */
export function AccountsBar({
  sort,
  onSort,
  activeCount,
  loading,
  busy,
  canRefreshAll,
  refreshingAny,
  onRefreshAll,
  createOpen,
  onToggleCreate,
  onAddAccount,
  createToggleRef,
  label,
  onLabelChange,
  onCreateSubmit,
  createInputRef,
  invalidCreateLabel,
  createError,
  capacityText,
  statusBanner,
  loadError,
  onReload,
}: {
  sort: AccountSort;
  onSort: (next: AccountSort) => void;
  activeCount: number;
  loading: boolean;
  busy: boolean;
  canRefreshAll: boolean;
  refreshingAny: boolean;
  onRefreshAll: () => void;
  createOpen: boolean;
  onToggleCreate: () => void;
  onAddAccount: () => void;
  createToggleRef: React.RefObject<HTMLButtonElement | null>;
  label: string;
  onLabelChange: (value: string) => void;
  onCreateSubmit: () => void;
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
        label="Sort accounts"
        value={sort}
        options={[['left', 'Most left'], ['reset', 'Next reset'], ['name', 'Name']] as const}
        onChange={onSort}
      />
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
          variant="ghost"
          className="text-button"
          data-profile-add
          aria-expanded={createOpen}
          aria-controls="profile-add-panel"
          disabled={busy || loading}
          onClick={onToggleCreate}
        >Add with a name</Button>
        <Button
          type="button"
          className="primary-button"
          data-account-connect
          disabled={busy || loading || activeCount >= 10}
          onClick={onAddAccount}
        >Add OpenAI account</Button>
      </div>
    </header>
    <div className="accounts-banners">
      <p id="profile-capacity" className={createOpen ? 'profile-capacity accounts-muted' : 'sr-only'}>Up to 10 profiles can be active. Archiving frees a slot and keeps local data.</p>
      {statusBanner}
      {loadError}
      {onReload && <div className="profile-actions"><Button className="text-button" variant="ghost" type="button" disabled={busy || loading} onClick={onReload}>Reload profiles</Button></div>}
      <Collapsible open={createOpen} className="profile-add-disclosure">
        <CollapsiblePanel keepMounted id="profile-add-panel">
          <Field className="profile-create-form" render={<form onSubmit={event => { event.preventDefault(); onCreateSubmit(); }} />}>
            <FieldLabel htmlFor="profile-label">Profile label</FieldLabel>
            <Input
              ref={createInputRef}
              id="profile-label"
              name="profile-label"
              autoComplete="off"
              maxLength={1024}
              disabled={busy || loading}
              value={label}
              aria-invalid={invalidCreateLabel}
              aria-describedby={`profile-capacity${invalidCreateLabel ? ' profiles-error' : ''}`}
              onChange={event => onLabelChange(event.target.value)}
            />
            <Button className="primary-button" type="submit" disabled={busy || loading}>Create profile</Button>
            <Button type="button" variant="ghost" className="text-button" disabled={busy || loading} onClick={onToggleCreate}>Cancel add account</Button>
            {createError}
          </Field>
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
  onSelect: () => void;
  onQuickSignIn: () => void;
  onKeyMove: (direction: -1 | 1) => void;
}) {
  const usable = usablePercent(quota);
  const level = remainingLevel(usable);
  const connected = profile.connectionState === 'connected' && !profile.archived;
  const needsSignIn = !profile.archived && profile.connectionState !== 'connected';
  const ago = formatRelativeObserved(quota?.observedAtUtc, nowSec * 1000);
  const statusText = working
    ? 'Refreshing…'
    : connected && ago
      ? `Connected, ${ago}`
      : ago && needsSignIn
        ? `${connectionLabel(profile)}, ${ago}`
        : connectionLabel(profile);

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
        <strong className="account-row-name"><bdi>{profile.label}</bdi></strong>
        {profile.environment !== 'native' && <span className="account-row-sub">WSL profile</span>}
        <span className="account-row-status" data-off={!connected || undefined}>
          <span className="account-row-dot" aria-hidden="true" />
          <span>{statusText}</span>
        </span>
      </span>
      <span className="account-row-usable">{usable === null ? 'Not available' : `${usable}%`}</span>
      <span className="account-row-windows">
        {primary || secondary ? <>
          {primary && <WindowMeter window={primary} slack={tighter !== 'primary'} />}
          {secondary && <WindowMeter window={secondary} slack={tighter !== 'secondary'} />}
        </> : <WindowMeter window={null} slack />}
      </span>
      <span className="account-row-right">
        <RunwayTrack quota={quota} history={history} connected={connected} nowSec={nowSec} tintSlot={CODEX_TINT} />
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

/** Six factual summary figures for the selected account inspector: freshness, reset, credits, lifetime, peak, streak. */
export function InspectorFacts({
  quota,
  activity,
  loadingQuota,
  loadingActivity,
}: {
  quota: SavedProfileQuota | null | undefined;
  activity: SavedProfileActivity | null | undefined;
  loadingQuota: boolean;
  loadingActivity: boolean;
}) {
  const { all } = quotaLimitWindows(quota);
  const reset = nextResetUnix(quota);
  const summary = activity?.summary;
  const lifetime = summary?.lifetimeTokens ?? null;
  const peak = summary?.peakDailyTokens ?? null;
  const streakDays = summary?.currentStreakDays ?? null;

  const exactValue = (label: string, raw: string | null) => {
    if (raw === null) return loadingActivity ? 'Loading…' : 'Not available';
    return <DetailLink
      label={`${label} details`}
      details={<dl className="detail-rows"><dt>{label}</dt><dd>{new Intl.NumberFormat('en-US').format(BigInt(raw))}</dd></dl>}
    ><BigNumber value={BigInt(raw)} /></DetailLink>;
  };

  return <section className="inspector-section" aria-label="Account summary">
    <dl className="inspector-facts">
      <div>
        <dt>Freshness</dt>
        <dd>{quota ? FRESHNESS_LABELS[quota.freshness] : loadingQuota ? 'Loading…' : 'Not available'}</dd>
      </div>
      <div>
        <dt>Expected reset</dt>
        <dd>{reset !== null ? <ResetCountdown detached resetsAtUnix={reset} /> : all.length > 0 ? 'Not available' : 'Not available'}</dd>
      </div>
      <div>
        <dt>Reset credits</dt>
        <dd>{quota ? (quota.availableResetCredits ?? 'Not available') : 'Not available'}</dd>
      </div>
      <div>
        <dt>Lifetime tokens</dt>
        <dd>{exactValue('Lifetime tokens', lifetime)}</dd>
      </div>
      <div>
        <dt>Peak day</dt>
        <dd>{exactValue('Peak daily tokens', peak)}</dd>
      </div>
      <div>
        <dt>Streak</dt>
        <dd>{streakDays !== null ? `${streakDays} ${streakDays === '1' ? 'day' : 'days'}` : 'Not available'}</dd>
      </div>
    </dl>
  </section>;
}

/** Bottom summary strip showing Codex/detected tool counts and the active account slot capacity button. */
export function AccountsFooter({
  activeCount,
  localLogs,
  disabled,
  onAddAccount,
}: {
  activeCount: number;
  localLogs: LocalLogsView | null;
  disabled: boolean;
  onAddAccount: () => void;
}) {
  const nonQuotaTools = localLogs
    ? orderedTools(localLogs.tools.filter(item => item.tool !== 'codex' && (item.detected || item.granted)).map(item => item.tool))
    : [];
  const otherTool = nonQuotaTools[0] ?? null;

  return <footer className="accounts-foot">
    <div className="accounts-foot-item" data-tint={CODEX_TINT}>
      <i aria-hidden="true" />
      <span><b>{localLogToolNames.codex}</b>{activeCount} {activeCount === 1 ? 'account' : 'accounts'}</span>
    </div>
    {otherTool && <div className="accounts-foot-item" data-tint={localLogToolTints[otherTool]}>
      <i aria-hidden="true" />
      <span><b>{localLogToolNames[otherTool]}</b>Quota unsupported · Local logs in Overview</span>
    </div>}
    <button type="button" className="accounts-foot-item accounts-foot-button" disabled={disabled || activeCount >= 10} onClick={onAddAccount}>
      <span className="accounts-foot-plus" aria-hidden="true">+</span>
      <span><b>Add account</b>{activeCount} of 10</span>
    </button>
  </footer>;
}
