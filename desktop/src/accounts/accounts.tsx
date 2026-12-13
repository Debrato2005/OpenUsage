import { Fragment, useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { Collapsible, CollapsiblePanel } from '../components/ui/collapsible';
import { Field, FieldLabel } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { invoke, type LocalLogsView, type ProfileRecord, type QuotaHistoryEntry, type SavedProfileActivity, type SavedProfileQuota, type SavedQuotaWindow } from '../contracts';
import { localLogToolNames, localLogToolTints, orderedTools } from '../local-tools';
import { BigNumber } from '../overview-charts';
import { ActivityDetails, ReadingDetails } from '../overview-glance';
import { DetailLink } from '../detail-panel';
import { ResetCountdown } from '../reset-countdown';
import { Segmented } from '../viz';
import { useDateFormat } from '../time-display';
import { planNames as PLAN_NAMES } from './readings';
import {
  AXIS_TICKS,
  RunwayTrack,
  formatRelativeObserved,
  quotaFreshness,
  quotaLimitWindows,
  remainingLevel,
  resetLabel,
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
      const ra = quotaLimitWindows(quotas[a.id]).next?.at ?? Infinity;
      const rb = quotaLimitWindows(quotas[b.id]).next?.at ?? Infinity;
      if (ra !== rb) return ra - rb;
    }
    return a.label.localeCompare(b.label);
  });
}

/** Top toolbar for Accounts: sort selector, refresh all, add account, and inline name creation panel. */
export function AccountsBar({
  pageView,
  onPageView,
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
  pageView: AccountsPageView;
  onPageView: (next: AccountsPageView) => void;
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
    <span className="accounts-window-titles"><span>Window</span><span>Left</span><span>Reset in</span></span>
    <span className="accounts-axis">
      {AXIS_TICKS.map(([h, name]) => <span key={name} data-hour={h} style={{ left: `${timelineX(h) * 100}%` }}>{name}</span>)}
    </span>
  </div>;
}

function WindowMeter({ window, role, nowSec }: { window: SavedQuotaWindow | null; role: 'primary' | 'secondary'; nowSec: number }) {
  if (!window) {
    return <span className="account-row-win missing">
      <span>{role === 'primary' ? 'Primary' : 'Secondary'}</span>
      <span>Not available</span>
    </span>;
  }
  return <span className="account-row-win" data-level={remainingLevel(window.derivedRemainingPercent)} data-role={role}>
    <span className="account-win-name"><i aria-hidden="true" /><bdi>{window.label}</bdi></span>
    <b>{window.derivedRemainingPercent}%<span className="sr-only"> left</span></b>
    <span className="account-win-reset" data-upcoming={window.resetsAtUnix !== null && window.resetsAtUnix > nowSec && window.resetState !== 'unconfirmed' && window.resetState !== 'due'}><span className="sr-only">Expected reset: </span>{resetLabel(window, nowSec)}</span>
    <i className="account-row-win-bar" style={{ '--v': `${window.derivedRemainingPercent}%` } as React.CSSProperties} aria-hidden="true" />
  </span>;
}

function monogram(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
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
  const { limit, primary, secondary, lowest } = quotaLimitWindows(quota);
  const usable = lowest?.derivedRemainingPercent ?? null;
  const level = remainingLevel(usable);
  const connected = profile.connectionState === 'connected' && !profile.archived;
  const needsSignIn = !profile.archived && !connected;
  const ago = formatRelativeObserved(quota?.observedAtUtc, nowSec * 1000);
  const freshness = quota && quotaFreshness(quota, nowSec * 1000);
  const multiple = quota && quota.limits.length > 1;

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown') { event.preventDefault(); onKeyMove(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); onKeyMove(-1); }
  }

  return <li className="account-row" data-tint={CODEX_TINT} data-selected={selected || undefined} data-level={level}>
    <button
      type="button"
      className="account-row-button"
      data-account-row={profile.id}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
    >
      <span className="account-row-meta">
        <span className="account-monogram" data-off={!connected || undefined} aria-hidden="true">{monogram(profile.label)}</span>
        <strong className="account-row-name"><bdi>{profile.label}</bdi></strong>
        <span className="account-row-status">
          {working ? 'Refreshing…' : connectionLabel(profile)}
          {profile.environment !== 'native' && ' · WSL'}
        </span>
        {quota && <span className="account-row-age" data-freshness={freshness}>
          {freshness === 'fresh' ? 'Saved' : freshness === 'stale' ? 'Stale' : 'Freshness unknown'}{ago && ` · ${ago}`}
        </span>}
      </span>
      <span className="account-row-lowest">
        <span className="account-row-usable">{usable === null ? 'Not available' : `${usable}%`}</span>
        {lowest && <span className="account-row-limit"><bdi>{lowest.label}</bdi> left</span>}
      </span>
      {limit && <span className="account-row-windows">
        {multiple && <span className="account-row-scope"><bdi>{limit.limitName ?? limit.limitId}</bdi> · +{quota.limits.length - 1} more</span>}
        <WindowMeter window={primary} role="primary" nowSec={nowSec} />
        <WindowMeter window={secondary} role="secondary" nowSec={nowSec} />
      </span>}
      {limit && !needsSignIn && <span className="account-row-right">
        <RunwayTrack quota={quota} history={history} connected={connected} nowSec={nowSec} tintSlot={CODEX_TINT} />
      </span>}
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

/** One square per remaining percentage point. Missing and empty are distinct. */
function WindowField({ left }: { left: number }) {
  const pattern = useId();
  return <svg className="account-field" viewBox="0 0 60 60" aria-hidden="true">
    <defs><pattern id={pattern} width={6} height={6} patternUnits="userSpaceOnUse">
      <rect x={.5} y={.5} width={4.5} height={4.5} fill="currentColor" />
    </pattern></defs>
    <rect width={60} height={60} fill={`url(#${pattern})`} opacity=".16" />
    {Array.from({ length: 10 }, (_, row) => {
      const filled = Math.min(10, Math.max(0, left - row * 10));
      return filled > 0 && <rect key={row} y={54 - row * 6} width={filled * 6} height={6}
        fill={`url(#${pattern})`} style={{ animationDelay: `${row * 16}ms` }} />;
    })}
  </svg>;
}

/** Opening a narrow inspector covers the list. Keep both reported windows above history. */
export function InspectorWindows({ profile, quota, nowSec }: {
  profile: ProfileRecord;
  quota: SavedProfileQuota;
  nowSec: number;
}) {
  const dates = useDateFormat();
  const { limit } = quotaLimitWindows(quota);
  if (!limit) return null;
  const freshness = quotaFreshness(quota, nowSec * 1000);
  const ago = formatRelativeObserved(quota.observedAtUtc, nowSec * 1000);
  return <section className="inspector-windows" data-tint={CODEX_TINT} aria-label="Saved windows">
    <div className="inspector-windows-head">
      <h3>{quota.limits.length > 1 ? <bdi>{limit.limitName ?? limit.limitId}</bdi> : 'Quota left'}</h3>
      <span>{freshness === 'fresh' ? 'Saved' : FRESHNESS_LABELS[freshness]}{ago && ` · ${ago}`}</span>
    </div>
    <div className="inspector-window-pair">
      {(['primary', 'secondary'] as const).map(role => {
        const window = limit[role];
        if (!window) return <span className="inspector-window-empty" key={role}>
          {role === 'primary' ? 'Primary' : 'Secondary'}<span>Not available</span>
        </span>;
        const left = window.derivedRemainingPercent;
        const reset = window.resetsAtUnix;
        const upcoming = reset !== null && reset > nowSec && window.resetState !== 'unconfirmed' && window.resetState !== 'due';
        const timing = upcoming ? 'Reset in ' + resetLabel(window, nowSec) : resetLabel(window, nowSec);
        const label = timing === 'Unknown' ? 'Reset unknown' : timing;
        return <DetailLink key={role} className="inspector-window"
          label={`${window.label}, ${left}% left, ${label}`}
          details={<dl className="detail-rows">
            <dt>Account</dt><dd><bdi>{profile.label}</bdi></dd>
            <dt>Limit</dt><dd><bdi>{limit.limitName ?? limit.limitId}</bdi></dd>
            <dt>Window</dt><dd><bdi>{window.label}</bdi></dd>
            <dt>Remaining</dt><dd>{left}%, derived from {window.usedPercent}% used</dd>
            <dt>Expected reset</dt><dd>{upcoming
              ? <time dateTime={new Date(reset * 1000).toISOString()}>{dates.format(reset * 1000)}</time>
              : label}</dd>
            <ReadingDetails quota={{ ...quota, freshness }} />
          </dl>}>
          <span className="inspector-window-value" data-level={remainingLevel(left)}>
            <WindowField left={left} />
            <bdi>{window.label}</bdi>
            <strong>{left}%</strong>
            <span>{label}</span>
          </span>
        </DetailLink>;
      })}
    </div>
  </section>;
}

/** Factual summary figures for the selected account inspector, with the reading details and the usage view. */
export function InspectorFacts({
  profile,
  nowSec,
  quota,
  activity,
  loadingQuota,
  loadingActivity,
  onViewUsage,
}: {
  profile: ProfileRecord;
  nowSec: number;
  quota: SavedProfileQuota | null | undefined;
  activity: SavedProfileActivity | null | undefined;
  loadingQuota: boolean;
  loadingActivity: boolean;
  onViewUsage: () => void;
}) {
  const { next } = quotaLimitWindows(quota);
  const summary = activity?.summary;
  const lifetime = summary?.lifetimeTokens ?? null;
  const peak = summary?.peakDailyTokens ?? null;
  const bindingId = quota?.bindingId ?? null;
  const [plan, setPlan] = useState<string | null>(null);
  useEffect(() => {
    setPlan(null);
    if (!bindingId) return;
    let current = true;
    invoke('load_profile_plan', { profileId: profile.id, bindingId }).then(value => {
      if (current && value.profileId === profile.id && value.bindingId === bindingId && value.plan) setPlan(PLAN_NAMES[value.plan] ?? value.plan);
    }).catch(() => {});
    return () => { current = false; };
  }, [profile.id, bindingId]);

  const provenance = <ActivityDetails activity={activity ?? null} />;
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
    {quota ? <ReadingDetails quota={quota} /> : <><dt>Observed</dt><dd>Not available</dd></>}
  </dl>;

  return <section className="inspector-section" aria-label="Account summary">
    <div className="inspector-facts-actions">
      <DetailLink label="Reading details" className="inspector-facts-link" details={readingDetails}>Reading details</DetailLink>
      <button type="button" className="detail-link inspector-facts-link" data-account-view-usage={profile.id} onClick={onViewUsage}>View usage</button>
    </div>
    <dl className="inspector-facts">
      <div>
        <dt>Freshness</dt>
        <dd data-unavailable={!quota || undefined}>{quota ? FRESHNESS_LABELS[quotaFreshness(quota, nowSec * 1000)] : loadingQuota ? 'Loading…' : 'Not available'}</dd>
      </div>
      <div>
        <dt>{next ? <><bdi>{next.label}</bdi> reset</> : 'Next reset'}</dt>
        <dd data-unavailable={!next || undefined}>{next ? <ResetCountdown detached resetsAtUnix={next.at} /> : 'Not available'}</dd>
      </div>
      <div>
        <dt>Reset credits</dt>
        <dd data-unavailable={quota?.availableResetCredits == null || undefined}>{quota ? quota.availableResetCredits === null || quota.availableResetCredits === undefined ? 'Not available' : <DetailLink
          label="Reset credits details"
          details={<dl className="detail-rows"><dt>Reset credits</dt><dd>{quota.availableResetCredits}</dd><ReadingDetails quota={quota} /></dl>}
        >{quota.availableResetCredits}</DetailLink> : 'Not available'}</dd>
      </div>
      <div>
        <dt>Plan</dt>
        <dd data-unavailable={!plan || undefined}>{plan ?? 'Not available'}</dd>
      </div>
      <div>
        <dt>Lifetime tokens</dt>
        <dd data-account-fact="lifetime" data-unavailable={lifetime === null || undefined} data-exact-value={lifetime ?? undefined}>{count('Lifetime', lifetime)}</dd>
      </div>
      <div>
        <dt>Peak day</dt>
        <dd data-account-fact="peak" data-unavailable={peak === null || undefined} data-exact-value={peak ?? undefined}>{count('Peak day', peak)}</dd>
      </div>
      <div>
        <dt>Streak</dt>
        <dd data-account-fact="streak" data-unavailable={streak === null || undefined}><DetailLink
          label="Streak details"
          details={<dl className="detail-rows"><dt>Current streak</dt><dd>{streak ?? 'Not available'}</dd><dt>Longest streak</dt><dd>{dayCount(summary?.longestStreakDays) ?? 'Not available'}</dd>{provenance}</dl>}
        >{streak ?? none}</DetailLink></dd>
      </div>
      <div>
        <dt>Longest task</dt>
        <dd data-account-fact="task" data-unavailable={task === null || undefined}><DetailLink
          label="Longest task details"
          details={<dl className="detail-rows"><dt>Longest task</dt><dd>{task ?? 'Not available'}</dd>{provenance}</dl>}
        >{task ?? none}</DetailLink></dd>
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
      <span><b>{localLogToolNames[otherTool]}</b>Local logs only</span>
    </div>}
    <button type="button" className="accounts-foot-item accounts-foot-button" disabled={disabled || activeCount >= 10} onClick={onAddAccount}>
      <span className="accounts-foot-plus" aria-hidden="true">+</span>
      <span><b>Add account</b>{activeCount} of 10</span>
    </button>
  </footer>;
}
