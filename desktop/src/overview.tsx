import type { AccountAction } from './account-actions';
import { Fragment, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './components/ui/button';
import { Meter, MeterIndicator, MeterLabel, MeterTrack } from './components/ui/meter';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from './components/ui/select';
import { invoke, type ActivityView, type LocalLogsView, type ProfileRecord, type SavedProfileActivity, type SavedProfileQuota, type SavedQuotaWindow } from './contracts';
import { ActivityPanel } from './activity-panel';
import { useActivityDashboard } from './activity-dashboard';
import { useAccountSeries, usePreviousPeriod } from './activity-series';
import './activity.css';
import './overview.css';
import { Mark, useOpenDetail } from './detail-panel';
import { BigNumber, PeriodCompare, ShareDonut, TokensPerDay, WeekRhythm, compactCount } from './overview-charts';
import { ActivityDetails, OverviewGlance, ReadingDetails, age } from './overview-glance';
import { ResetCountdown } from './reset-countdown';
import { useDateFormat } from './time-display';
import { ArrowIcon, ClockIcon, GaugeIcon, MoreIcon, PlusIcon, RefreshIcon, SearchIcon } from './icons';
import { LocalUsed, customRange, monthDay, scopeView, useLocalUsage } from './local-usage';
import { allTools, localLogToolNames, localLogToolTints, providerConnectionFor, providerConnectionNames, type LocalLogTool } from './local-tools';
import type { LocalUsageDays, LocalUsageRange, LocalUsageView } from './contracts';
import { ShareButton } from './share';
import { StatStrip } from './overview-strip';
import { TokenTypes } from './report/token-types';
import { Rhythm } from './report/rhythm';
import { YearHeatmap } from './report/year-heatmap';
import { Monthly } from './report/monthly';
import { gatedTool } from './report/flow-map';
import { Ledger } from './ledger/ledger';
import { ModelRiver } from './report/model-river';
import { Sunburst, sessionKey } from './report/session-field';
import { QuotaCompare } from './quota-compare';
import { AccountDonut } from './account-donut';
import { DayClock } from './report/day-clock';
import { QuotaLines, ResetTrack } from './report/limit-charts';
import { EntityDock, Find, type World } from './entity';
import { useAccountSlot } from './account-slots';
import { HighlightProvider, Segmented, Tall, TipRow, TipTitle, TooltipProvider, useHighlight, usePin, useTooltip } from './viz';
import { SceneBar, useWheel } from './stage/bar';
import { narrow, span, useFacts } from './stage/facts';
import { useRange } from './stage/range';
import { type By, type MapColumn, type MapRow, type SceneId, type Scope } from './stage/scenes';
import { Side } from './stage/side';
import { Stage } from './stage/stage';
import { YearStrip } from './stage/strip';
import './stage/stage.css';

type Props = { profiles: ProfileRecord[]; revision: number; onAccounts: () => void; onAccountAction?: (action: AccountAction) => void; connections?: LocalLogsView['connections']; busy?: boolean; active?: boolean; refreshingProfileIds?: string[]; refreshWaitSeconds?: Record<string, number>; expectedProfiles?: number; notices?: ReactNode };
type Reading = { activity: SavedProfileActivity | null; quota: SavedProfileQuota | null; activityFailed: boolean; quotaFailed: boolean; loading: boolean };
const exactNumbers = new Intl.NumberFormat('en-US');
function ExactCount({ value }: { value: string | null }) {
  if (value === null) return <bdi>Not available</bdi>;
  // DM Sans tnum widens commas, so only the digit groups use tabular figures.
  return <bdi>{exactNumbers.format(BigInt(value)).split(',').map((group, index) => <Fragment key={index}>{index > 0 && ','}<span className="tabular-digits">{group}</span></Fragment>)}</bdi>;
}
// Compact in place; the exact count is in the title and the detail panel.
function CompactCount({ value }: { value: string | null }) {
  if (value === null) return <bdi>Not available</bdi>;
  return <bdi title={exactNumbers.format(BigInt(value))}>{compactCount(BigInt(value))}</bdi>;
}
const connectionLabels = { connected: 'Connected', authentication_required: 'Not connected', unauthorized: 'Session expired', offline: 'Offline', unsupported: 'Unavailable', error: 'Needs attention' };
const freshness = { fresh: 'Current', stale: 'Stale', unknown: 'Freshness unknown' };
const planNames: Record<string, string> = { plus: 'ChatGPT Plus', pro: 'ChatGPT Pro', free: 'ChatGPT Free', team: 'ChatGPT Team', business: 'ChatGPT Business', enterprise: 'ChatGPT Enterprise', edu: 'ChatGPT Edu' };
const periods = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year']] as const;

function Avatar({ label, slot }: { label: string; slot: number }) {
  const initial = /^Account ([A-J])$/.exec(label)?.[1] ?? Array.from(label)[0]?.toUpperCase() ?? 'A';
  return <span className="overview-avatar" data-tint={slot} aria-hidden="true">{initial}</span>;
}

// Compares used percent with the window time elapsed when the reading was taken.
// It describes that reading; it never predicts a reset or an exhaustion time.
function pace(value: SavedQuotaWindow, observedAtUtc: string) {
  if (value.resetState !== 'expected' || value.resetsAtUnix === null || !value.windowDurationMins) return null;
  const minutesLeft = (value.resetsAtUnix * 1000 - Date.parse(observedAtUtc)) / 60_000;
  if (!(minutesLeft > 0) || minutesLeft > value.windowDurationMins) return null;
  const elapsed = Math.round((1 - minutesLeft / value.windowDurationMins) * 100);
  const difference = value.usedPercent - elapsed;
  return { elapsed, kind: difference > 10 ? 'fast' : difference < -10 ? 'slow' : 'even', word: difference > 10 ? 'Faster than even pace' : difference < -10 ? 'Slower than even pace' : 'On even pace' };
}

function QuotaWindow({ value, role, observedAtUtc }: { value: SavedQuotaWindow | null; role: string; observedAtUtc: string }) {
  const dates = useDateFormat();
  const tip = useTooltip();
  if (!value) return null;
  const reset = value.resetsAtUnix === null ? null : new Date(value.resetsAtUnix * 1000);
  const resetState = { expected: null, due: 'Reset due; awaiting confirmation', unconfirmed: 'Reset status not confirmed', confirmed: 'Reset confirmed' }[value.resetState];
  const steady = pace(value, observedAtUtc);
  const left = value.derivedRemainingPercent;
  const tipContent = <><TipTitle>{value.label}</TipTitle><TipRow name="Left" value={`${left}%`} /><TipRow name="Used" value={`${value.usedPercent}%`} />
    {steady && <TipRow name="Even pace" value={`${steady.elapsed}% used`} />}<TipRow name="Resets" value={reset ? dates.format(reset) : 'Not available'} /></>;
  return <div className="overview-quota-window" data-overview-window={role} data-attention={attention(left)}>
    <Meter min={0} max={100} value={left} onMouseMove={event => tip.show(tipContent, { x: event.clientX, y: event.clientY })} onMouseLeave={tip.hide} aria-label={`${value.label}: ${left}% remaining (derived)`} aria-valuetext={`${left}% remaining (derived)${steady ? `; ${steady.word.toLowerCase()}` : ''}`}>
      <div className="overview-meter-heading">
        <strong className="overview-window-left">{left}<span className="overview-dim">%</span></strong>
        <MeterLabel>{value.label} left</MeterLabel>
        <span className="overview-window-reset" title={reset?.toISOString()}><ClockIcon />{reset ? <ResetCountdown phrase resetsAtUnix={value.resetsAtUnix} /> : 'Reset time not available'}</span>
      </div>
      <MeterTrack><MeterIndicator />{steady && <span className="overview-pace-tick" style={{ left: `${100 - steady.elapsed}%` }} aria-hidden="true" />}</MeterTrack>
    </Meter>
    <p className="overview-window-note"><span data-pace={steady?.kind}>{steady?.word ?? `${value.usedPercent}% used`}</span>{reset && <time dateTime={reset.toISOString()}>{dates.format(reset)}</time>}</p>
    {resetState && <p data-overview-reset-state={value.resetState}><Mark>{resetState}</Mark></p>}
  </div>;
}

const lowQuota = (window: SavedQuotaWindow) => window.derivedRemainingPercent <= 10;
const attention = (remaining: number) => remaining <= 10 ? 'low' : remaining <= 25 ? 'warn' : undefined;
function quotaWindows(quota: SavedProfileQuota | null | undefined) {
  return (quota?.limits ?? []).flatMap(limit => [limit.primary, limit.secondary]).filter((window): window is SavedQuotaWindow => window !== null);
}
const accountFilters = { all: 'All accounts', connected: 'Connected', attention: 'Needs sign-in', low: 'Low quota' };
type AccountFilter = keyof typeof accountFilters;

function taskDuration(seconds: string | null | undefined) {
  if (seconds === null || seconds === undefined) return 'Not available';
  const total = BigInt(seconds), hours = total / 3600n, minutes = total % 3600n / 60n;
  return hours ? `${hours}h ${minutes}m` : minutes ? `${minutes}m ${total % 60n}s` : `${total}s`;
}

// Saved readings for every active account. A failed reload keeps the last reading with unknown freshness,
// and a reading whose activity and quota come from different bindings is dropped.
function useAccountReadings(ids: string, revision: number, refresh: number, active: boolean, focus: string | null) {
  const [readings, setReadings] = useState<Record<string, Reading>>({});
  const [plans, setPlans] = useState<Record<string, { bindingId: string; plan: string | null }>>({});
  const focused = useRef(focus);
  // Every account loads with the page, and an account chosen at the top loads again so its card is current.
  const reload = (list: string[], isCurrent: () => boolean) => {
    setReadings(previous => ({ ...(list.length > 1 ? Object.fromEntries(Object.entries(previous).filter(([id]) => ids.split(',').includes(id))) : previous),
      ...Object.fromEntries(list.map(id => [id, { ...(previous[id] ?? { activity: null, quota: null, activityFailed: false, quotaFailed: false }), loading: true }])) }));
    for (const profileId of list) {
      const activity = invoke('load_profile_activity', { profileId }).then(value => {
        if (value && value.profileId !== profileId) throw new Error('Incompatible saved activity profile.');
        return value;
      });
      const quota = invoke('load_profile_quota', { profileId }).then(value => {
        if (value && value.profileId !== profileId) throw new Error('Incompatible saved quota profile.');
        return value;
      });
      void Promise.allSettled([activity, quota]).then(([activity, quota]) => {
        if (!isCurrent()) return;
        setReadings(previous => {
          const retained = previous[profileId];
          let nextActivity = activity.status === 'fulfilled' ? activity.value : retained?.activity ? { ...retained.activity, freshness: 'unknown' as const } : null;
          let nextQuota = quota.status === 'fulfilled' ? quota.value : retained?.quota ? { ...retained.quota, freshness: 'unknown' as const } : null;
          if (activity.status === 'rejected' && quota.status === 'fulfilled' && (!quota.value || nextActivity?.bindingId !== quota.value.bindingId)) nextActivity = null;
          if (quota.status === 'rejected' && activity.status === 'fulfilled' && (!activity.value || nextQuota?.bindingId !== activity.value.bindingId)) nextQuota = null;
          const mixed = !!nextActivity && !!nextQuota && nextActivity.bindingId !== nextQuota.bindingId;
          return { ...previous, [profileId]: {
            activity: mixed ? null : nextActivity, quota: mixed ? null : nextQuota,
            activityFailed: mixed || activity.status === 'rejected', quotaFailed: mixed || quota.status === 'rejected', loading: false,
          } };
        });
      });
      void quota.then(async value => {
        if (!value) return;
        const bindingId = value.bindingId;
        try {
          const plan = await invoke('load_profile_plan', { profileId, bindingId });
          if (isCurrent() && plan.profileId === profileId && plan.bindingId === bindingId) setPlans(previous => ({ ...previous, [profileId]: { bindingId, plan: plan.plan } }));
        } catch { if (isCurrent()) setPlans(previous => ({ ...previous, [profileId]: { bindingId, plan: null } })); }
      }).catch(() => {});
    }
  };
  useEffect(() => {
    if (!active) { setReadings(previous => Object.fromEntries(Object.entries(previous).map(([id, value]) => [id, { ...value, loading: false }]))); return; }
    let current = true;
    reload(ids ? ids.split(',') : [], () => current);
    return () => { current = false; };
  }, [ids, revision, refresh, active]);
  useEffect(() => {
    if (focused.current === focus) return;
    focused.current = focus;
    if (!active || !focus || !ids.split(',').includes(focus)) return;
    let current = true;
    reload([focus], () => current);
    return () => { current = false; };
  }, [focus]);
  return { readings, plans };
}

type CardProps = { profile: ProfileRecord; slot: number; outOfScope: boolean; reading: Reading | undefined; plan: string; busy: boolean; active: boolean; refreshing: boolean; wait: number; selected: boolean; act: (action: AccountAction) => void };
// One pastel card per account: its windows first, then what it has done.
function AccountCard({ profile, slot, outOfScope, reading, plan, busy, active, refreshing, wait, selected, act }: CardProps) {
  const openDetail = useOpenDetail();
  const headingId = useId();
  const [limitId, setLimitId] = useState<string | null>(null);
  const quota = reading?.quota ?? null, activity = reading?.activity ?? null;
  const pending = !!reading?.loading || (active && !reading);
  const limit = quota?.limits.find(limit => limit.limitId === limitId) ?? quota?.limits[0];
  const lowest = quotaWindows(quota).reduce<SavedQuotaWindow | null>((best, window) => !best || window.derivedRemainingPercent < best.derivedRemainingPercent ? window : best, null);
  const needsSignIn = profile.connectionState === 'authentication_required' || profile.connectionState === 'unauthorized';
  const observed = quota?.observedAtUtc ?? activity?.observedAtUtc ?? null;
  const freshnessMark = quota && quota.freshness !== 'fresh' ? freshness[quota.freshness] : null;
  const summary = activity?.summary;
  const provenance = <ActivityDetails activity={activity} />;
  const countDetails = (value: string | null | undefined) => <><dt>Exact value</dt><dd><ExactCount value={value ?? null} /></dd>{provenance}</>;
  const stat = (id: string, name: string, value: ReactNode, details: ReactNode, attributes: Record<string, string | undefined> = {}) => <button key={id} type="button" className="overview-stat" aria-haspopup="dialog" data-overview-stat={id} onClick={() => openDetail({ label: `${name} details`, title: name, content: <dl className="detail-rows">{details}</dl> })}>
    <span className="overview-stat-name">{name}</span><span className="overview-stat-value" {...attributes}>{value}</span>
  </button>;
  const streak = (days: string | null | undefined) => days === null || days === undefined ? <bdi>Not available</bdi> : `${days} ${days === '1' ? 'day' : 'days'}`;
  const readingDetails = <>
    <dt>Plan</dt><dd>{plan}</dd>
    <dt>Connection</dt><dd>{connectionLabels[profile.connectionState]}</dd>
    <dt>Reset credits</dt><dd>{quota?.availableResetCredits ?? 'Not available'}</dd>
    <dt>Combined totals</dt><dd>Not available</dd>
    {quota ? <ReadingDetails quota={quota} /> : <><dt>Observed</dt><dd>Not available</dd></>}
  </>;
  const state = needsSignIn || profile.connectionState !== 'connected' ? 'away' : lowest && lowQuota(lowest) ? 'low' : undefined;
  return <article className="overview-card" data-overview-account={profile.id} data-overview-account-card={profile.id} data-tint={slot} data-state={state} data-selected={selected || undefined} data-out-of-scope={outOfScope || undefined} data-attention={lowest ? attention(lowest.derivedRemainingPercent) : undefined} aria-labelledby={headingId} aria-busy={pending}>
    <header className="overview-card-head">
      <Avatar label={profile.label} slot={slot} />
      <div className="overview-card-name">
        <span className="overview-card-plan">{plan !== 'Not available' && <span data-overview-plan>{plan}</span>}{quota?.availableResetCredits && quota.availableResetCredits !== '0' && <button type="button" className="overview-credits" aria-haspopup="dialog" data-overview-stat="credits" onClick={() => openDetail({ label: 'Reset credits details', title: 'Reset credits', content: <dl className="detail-rows"><dt>Reset credits</dt><dd>{quota.availableResetCredits}</dd><ReadingDetails quota={quota} /></dl> })}>{quota.availableResetCredits} reset {quota.availableResetCredits === '1' ? 'credit' : 'credits'}</button>}</span>
        <h3 id={headingId}><bdi>{profile.label}</bdi></h3>
        <p className="overview-card-status" data-overview-account-status>
          {state === 'low' && <span className="overview-pill">Almost empty</span>}
          <span className="overview-connection" data-connection={profile.connectionState}><span className="status-dot" aria-hidden="true" />{connectionLabels[profile.connectionState]}</span>
          {observed && <span>Updated <time dateTime={observed}>{age(observed)}</time></span>}
          {freshnessMark && <Mark>{freshnessMark}</Mark>}
          {refreshing && <span data-overview-row-refreshing>Refreshing…</span>}
        </p>
      </div>
      <Button variant="ghost" className="overview-more overview-card-action" aria-label={`Manage ${profile.label}`} title="Manage" disabled={busy} onClick={() => act({ kind: 'manage', profileId: profile.id })}><MoreIcon /></Button>
    </header>
    {pending && !quota && !activity && <p className="overview-meta" role="status" data-overview-loading>Loading saved readings…</p>}
    {limit ? <div className="overview-quota-block" data-overview-quota data-overview-account-quota data-window={lowest?.label}>
      <h4 className="sr-only">Quota remaining</h4>
      {quota && quota.limits.length > 1 ? <div className="overview-limit-picker"><label id={`${headingId}-limit-label`} htmlFor={`${headingId}-limit`} className="sr-only">Quota limit</label>
        <Select modal={false} value={limit.limitId} items={Object.fromEntries(quota.limits.map(limit => [limit.limitId, limit.limitName ?? limit.limitId]))} onValueChange={value => { if (value && quota.limits.some(limit => limit.limitId === value)) setLimitId(value); }}>
          <SelectTrigger id={`${headingId}-limit`} aria-labelledby={`${headingId}-limit-label`}><SelectValue /></SelectTrigger><SelectPopup alignItemWithTrigger={false}>{quota.limits.map(limit => <SelectItem key={limit.limitId} value={limit.limitId}>{limit.limitName ?? limit.limitId}</SelectItem>)}</SelectPopup>
        </Select>
      </div> : <span className="sr-only"><bdi>{limit.limitName ?? limit.limitId}</bdi></span>}
      <QuotaWindow value={limit.primary} role="Primary window" observedAtUtc={quota!.observedAtUtc} /><QuotaWindow value={limit.secondary} role="Secondary window" observedAtUtc={quota!.observedAtUtc} />
    </div> : !(pending && !quota) && <div className="overview-quota-empty"><h4>{needsSignIn ? 'Connect to view usage' : quota ? 'No quota windows reported' : 'No saved quota yet'}</h4></div>}
    {reading?.quotaFailed && <p className="overview-error">Saved quotas could not be loaded. Try Refresh.</p>}
    <div className="overview-stats" role="group" aria-label={`${profile.label} activity summary`}>
      {stat('lifetime', 'Lifetime', pending && !activity ? 'Loading…' : <CompactCount value={summary?.lifetimeTokens ?? null} />, countDetails(summary?.lifetimeTokens), { 'data-overview-lifetime': '', 'data-exact-value': summary?.lifetimeTokens ?? undefined })}
      {stat('peak', 'Peak day', <CompactCount value={summary?.peakDailyTokens ?? null} />, countDetails(summary?.peakDailyTokens), { 'data-exact-value': summary?.peakDailyTokens ?? undefined })}
      {stat('streak', 'Streak', streak(summary?.currentStreakDays), <><dt>Current streak</dt><dd>{streak(summary?.currentStreakDays)}</dd><dt>Longest streak</dt><dd>{streak(summary?.longestStreakDays)}</dd>{provenance}</>)}
      {stat('task', 'Longest task', taskDuration(summary?.longestRunningTurnSec), <><dt>Longest task</dt><dd>{taskDuration(summary?.longestRunningTurnSec)}</dd>{provenance}</>)}
    </div>
    {reading?.activityFailed && <p className="overview-error" role="alert">Saved activity could not be loaded. Try Refresh.</p>}
    <footer className="overview-card-foot">
      <Button variant={needsSignIn ? 'default' : 'ghost'} className={needsSignIn ? 'overview-card-signin' : 'overview-card-action'} disabled={busy || refreshing || (!needsSignIn && wait > 0)} aria-busy={refreshing} data-overview-refresh={needsSignIn ? undefined : profile.id} onClick={() => act({ kind: needsSignIn ? 'signin' : 'refresh', profileId: profile.id })}>{!needsSignIn && <RefreshIcon />}{refreshing ? 'Refreshing…' : needsSignIn ? profile.connectionState === 'unauthorized' ? 'Reconnect' : 'Sign in' : wait > 0 ? `Refresh in ${wait}s` : 'Refresh'}</Button>
      <Button variant="ghost" className="overview-card-action" aria-haspopup="dialog" data-overview-reading-details onClick={() => openDetail({ label: 'Reading details', title: <><Avatar label={profile.label} slot={slot} /><bdi>{profile.label}</bdi></>, content: <dl className="detail-rows" aria-label="Reading details">{readingDetails}</dl> })}>Reading details</Button>
      <Button variant="ghost" className="overview-card-action" data-overview-view-usage onClick={() => act({ kind: 'usage', profileId: profile.id })}>View usage<ArrowIcon /></Button>
    </footer>
  </article>;
}

// Colour means tool: an account card takes the tint of the tool that its provider connection gates.
const accountTool = allTools.find(tool => providerConnectionFor(tool) === 'codex') ?? null;
const accountSlot = accountTool ? localLogToolTints[accountTool] : 0;
function YearAndMonths({ active, tool }: { active: boolean; tool: LocalLogTool | null }) {
  const tall = useContext(Tall);
  return <div className="stage-stack"><YearHeatmap active={active} tool={tool} /><Tall.Provider value={tall === null ? null : tall - 300}><Monthly active={active} tool={tool} /></Tall.Provider></div>;
}
// Each view is one picture of the squares. Its other pictures are the charts that show the same data in full.
type View = Exclude<SceneId, 'timeline'>;
const sceneNames: Record<View, string> = { total: 'Total', parts: 'Parts', days: 'Days', sessions: 'Sessions', map: 'Map', clock: 'Clock', week: 'Week', year: 'Year', table: 'Table', left: 'Left', accounts: 'Accounts' };
const sceneOptions: Record<View, readonly (readonly [string, string])[]> = {
  total: [['squares', 'Squares']], parts: [['model', 'Model'], ['tool', 'Tool'], ['project', 'Project'], ['type', 'Type'], ['weekday', 'Weekday'], ['waffle', 'Waffle'], ['sunburst', 'Sunburst']], days: [['squares', 'Squares'], ['bars', 'Bars'], ['models', 'Models']],
  sessions: [['timeline', 'Timeline'], ['tokens', 'Tokens'], ['duration', 'Duration'], ['value', 'Value']], map: [['model', 'Model'], ['project', 'Project'], ['tool', 'Tool']], table: [['rows', 'Rows']], clock: [['squares', 'Squares']], week: [['squares', 'Squares'], ['average', 'Average']],
  year: [['squares', 'Squares'], ['months', 'Months']], left: [['squares', 'Squares'], ['time', 'Over time'], ['compare', 'Compare']], accounts: [['cards', 'Accounts'], ['activity', 'Activity']],
};
// A change of the accounts mounts the Overview again. The chosen view stays.
const place: { choice: View | null; picked: Partial<Record<View, string>>; column: MapColumn } = { choice: null, picked: {}, column: 'weekday' };
const drawn = ['squares', 'model', 'tool', 'project', 'type', 'weekday'];
const usageScenes: View[] = ['total', 'parts', 'days', 'sessions', 'map', 'clock', 'week', 'year', 'table'];
const dayBefore = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

function DateRange({ from, to, lastDay, onRange }: { from: string; to: string; lastDay: string; onRange: (from: string, to: string) => void }) {
  const details = useRef<HTMLDetailsElement>(null);
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const shown = draft ?? { from, to };
  const range = customRange(shown.from, shown.to);
  const valid = range !== null && range.until <= lastDay;
  return <details ref={details} className="deck-dates" onToggle={event => { if (!event.currentTarget.open) setDraft(null); }}>
    <summary>Dates</summary>
    <form className="local-date-range" aria-label="Dates" onSubmit={event => {
      event.preventDefault();
      if (!valid || !details.current) return;
      onRange(range.since, range.until);
      details.current.open = false;
      details.current.querySelector('summary')?.focus();
    }}>
      <label>From<input type="date" value={shown.from} max={lastDay} required onChange={event => setDraft({ ...shown, from: event.currentTarget.value })} /></label>
      <label>To<input type="date" value={shown.to} max={lastDay} required onChange={event => setDraft({ ...shown, to: event.currentTarget.value })} /></label>
      <Button type="submit" variant="outline" disabled={!valid}>Apply</Button>
    </form>
  </details>;
}

export function Overview(props: Props) {
  return <TooltipProvider><HighlightProvider><Dashboard {...props} /></HighlightProvider></TooltipProvider>;
}

function Dashboard({ profiles, revision, onAccounts, onAccountAction, connections = [], busy = false, active = true, refreshingProfileIds = [], refreshWaitSeconds = {}, expectedProfiles = 0, notices }: Props) {
  const activeProfiles = profiles.filter(profile => !profile.archived);
  const ids = activeProfiles.map(profile => profile.id).join(',');
  const profileKey = activeProfiles.map(profile => `${profile.id}:${profile.connectionState}:${profile.label}`).join('|');
  // A colour follows the account, so archiving another account never repaints it.
  const slots = Object.fromEntries(profiles.map((profile, index) => [profile.id, index % 6]));
  const connectedCount = activeProfiles.filter(profile => profile.connectionState === 'connected').length;
  const [selection, setSelection] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [accountFilter, setAccountFilter] = useState<AccountFilter>('all');
  const [refresh, setRefresh] = useState(0);
  const selected = activeProfiles.find(profile => profile.id === selection) ?? activeProfiles[0];
  const profileId = selected?.id ?? null;
  // The owner chose the all-accounts sum as the opening view (SC-015); it keeps its Unverified mark.
  const initialView: ActivityView = connectedCount > 1 ? 'profile_sum' : 'individual';
  const period = useActivityDashboard(activeProfiles, profileId, revision, active, { view: initialView, periodDays: 30 });
  const year = useActivityDashboard(activeProfiles, profileId, revision, active, { view: initialView });
  const previous = usePreviousPeriod(period.view, period.ids, period.range.start, period.range.end, revision, active);
  const seriesIds = period.view === 'individual' ? period.ids : period.ids.filter(id => activeProfiles.some(profile => profile.id === id && profile.connectionState === 'connected'));
  const series = useAccountSeries(seriesIds, period.range.start, period.range.end, revision, active);
  const { readings, plans } = useAccountReadings(ids, revision, refresh, active, period.view === 'individual' ? profileId : null);
  useEffect(() => {
    if (!active || !ids) return;
    const timer = window.setInterval(() => setRefresh(value => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, [active, ids]);
  const act = (action: AccountAction) => onAccountAction ? onAccountAction(action) : onAccounts();
  const suggestion = connections[0];
  const accountAction = () => suggestion ? onAccounts() : act({ kind: 'add' });
  const connectionLabel = suggestion ? `Connect ${providerConnectionNames[suggestion.connection]}` : null;
  const planFor = (id: string) => {
    const plan = plans[id], bindingId = readings[id]?.quota?.bindingId;
    if (!plan || plan.bindingId !== bindingId || !plan.plan) return 'Not available';
    return planNames[plan.plan] ?? plan.plan;
  };
  const chosen = useRef(false);
  const choose = (view: ActivityView, id?: string, byPerson = true) => {
    if (byPerson) chosen.current = true;
    if (id) setSelection(id);
    period.setView(view); year.setView(view);
  };
  useEffect(() => { if (!chosen.current && connectedCount > 1 && period.view === 'individual') choose('profile_sum', undefined, false); }, [connectedCount]);
  const accountScope = period.view === 'individual' ? profileId : null;
  const loadedQuotas = useMemo(() => Object.fromEntries(activeProfiles.map(profile => [profile.id, readings[profile.id]?.quota])), [ids, readings]);
  const loadedActivity = Object.fromEntries(activeProfiles.map(profile => [profile.id, readings[profile.id]?.activity]));
  const search = query.trim().toLocaleLowerCase();
  const shownProfiles = activeProfiles.filter(profile => {
    if (search && !profile.label.toLocaleLowerCase().includes(search)) return false;
    if (accountFilter === 'connected') return profile.connectionState === 'connected';
    if (accountFilter === 'attention') return profile.connectionState !== 'connected';
    return accountFilter !== 'low' || quotaWindows(loadedQuotas[profile.id]).some(lowQuota);
  });
  const synthetic = Object.values(readings).some(reading => reading.activity?.sourceKind === 'test_fixture' || reading.quota?.sourceKind === 'test_fixture');
  const pending = activeProfiles.some(profile => readings[profile.id]?.loading ?? active);
  const openDetail = useOpenDetail();
  const total = period.data?.totalTokens ?? null, before = previous?.totalTokens ?? null;
  const change = total !== null && before !== null && BigInt(before) > 0n ? (BigInt(total) - BigInt(before)) * 100n / BigInt(before) : null;
  const periodName = period.periodDays === 365 ? 'year' : `${period.periodDays} days`;
  const yearDashboard: typeof year = { ...year, setSelection: next => { period.setSelection(next); year.setSelection(next); } };
  // One period drives the local Used data and the provider activity. The year strip can select any days, and the tool control scopes every Used number.
  const localDays = ([7, 30, 90, 365].includes(period.periodDays) ? period.periodDays : 30) as LocalUsageDays;
  const [custom, setCustom] = useState<{ since: string; until: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const range: LocalUsageRange = custom ?? { days: localDays };
  const { view: localView, failed: localFailed, settled } = useRange(active, range);
  const { view: yearView } = useLocalUsage(active, { days: 365 }, 'day', 'combined', true);
  const length = localView?.dated ? span(localView.startDate, localView.endDate) : localDays;
  const previousRange = localView?.dated && settled && !dragging ? { since: dayBefore(localView.startDate, length), until: dayBefore(localView.startDate, 1) } : null;
  const { view: previousView } = useLocalUsage(active, previousRange, 'day', 'combined', true);
  const [toolChoice, setToolChoice] = useState<LocalLogTool | null>(null);
  const savedTools = yearView?.available && yearView.tools.length ? yearView.tools.map(t => t.tool) : localView?.available ? localView.tools.map(t => t.tool) : [];
  const tool = toolChoice && savedTools.includes(toolChoice) ? toolChoice : null;
  const usedView = useMemo(() => localView && scopeView(localView, tool), [localView, tool]);
  const showUsed = !!localView && (custom !== null || !(localView.available && localView.tools.length === 0 && localView.scopes.length < 2));
  const showReport = showUsed && !!usedView?.available;

  // The views that have data. The first one opens, and a chosen one stays.
  const [choice, setChoice] = useState(place.choice);
  const [picked, setPicked] = useState(place.picked);
  const [wish, setColumn] = useState(place.column);
  useEffect(() => { place.choice = choice; place.picked = picked; place.column = wish; }, [choice, picked, wish]);
  const scenes = [...(showReport ? usageScenes : showUsed ? ['days' as const, 'sessions' as const, 'table' as const] : localView || localFailed ? ['table' as const] : []), ...(activeProfiles.length > 0 ? ['left' as const] : []), 'accounts' as const];
  const waiting = localView === null && !localFailed;
  const scene: View | null = choice && scenes.includes(choice) ? choice : waiting ? null : showUsed ? scenes[0]! : 'accounts';
  const options = scene === null ? [] : !showReport && scene === 'days' ? sceneOptions.days.filter(([id]) => id === 'bars') : activeProfiles.length === 0 && scene === 'accounts' ? [] : sceneOptions[scene];
  const option = scene === null ? '' : options.find(([id]) => id === picked[scene])?.[0] ?? options[0]?.[0] ?? 'cards';
  const pick = (id: View, value: string) => { tip.hide(); setPicked(now => ({ ...now, [id]: value })); };
  const goTo = (id: View, value?: string) => { tip.hide(); setFocus(null); setChoice(id); if (value) pick(id, value); };
  const hasPicture = scene !== null && scene !== 'accounts' && drawn.includes(option), records = scene === 'sessions' || scene === 'table';
  // A column of the Map must have room, so a long range has no weeks and one month has no months.
  const columns = ([['weekday', 'Weekday'], ['week', 'Week'], ['month', 'Month']] as [MapColumn, string][]).filter(([id]) => id === 'weekday' || (id === 'week' ? length > 7 && length <= 98 : !!localView?.dated && localView.startDate.slice(0, 7) !== localView.endDate.slice(0, 7))), column = columns.some(([id]) => id === wish) ? wish : 'weekday';

  // A pinned model or project is also the filter of the numbers, from exact day facts.
  const { pin, setPin, setFocus } = useHighlight();
  const { toggle } = usePin();
  const tip = useTooltip();
  const dates = useDateFormat();
  const kind = pin?.split(':')[0], deep = kind === 'model' || kind === 'project';
  const facts = useFacts(active && showReport, usedView, yearView, { days: deep || hasPicture && (scene === 'days' || scene === 'map' && option !== 'tool') || records, hours: hasPicture && (scene === 'clock' || scene === 'week') });
  const yearFacts = useFacts(active && showReport && scene === 'year' && deep, yearView, yearView, { days: true, hours: false });
  const narrowed = useMemo(() => usedView?.available && deep ? narrow(usedView, facts, pin) : usedView, [usedView, facts, pin, deep]);
  const held = useRef<LocalUsageView | null>(null);
  const shownView = narrowed ?? (facts.failed ? usedView : held.current ?? usedView);
  held.current = shownView;

  // A colour step belongs to a model, not to a rank. The three largest models of the year in each tool have one.
  const steps = useMemo(() => { const out = new Map<string, string>(), from = yearView?.available && yearView.models.length ? yearView : localView; for (const own of allTools) (from?.models ?? []).filter(m => m.tool === own && m.totalTokens !== null).sort((a, b) => BigInt(b.totalTokens!) > BigInt(a.totalTokens!) ? 1 : -1).slice(0, 3).map(m => `model:${m.tool}:${m.model}`).sort().forEach((key, i) => out.set(key, `${localLogToolTints[own]}:${i}`)); return out; }, [yearView, localView]);
  const ink = useMemo(() => (key: string) => steps.get(key) ?? 'other', [steps]);
  const [minute, setMinute] = useState(() => Date.now() / 1000);
  useEffect(() => { if (!active || scene !== 'left') return; setMinute(Date.now() / 1000); const timer = window.setInterval(() => setMinute(Date.now() / 1000), 60_000); return () => window.clearInterval(timer); }, [active, scene]);
  // The dock reads entities from a view. A pinned session brings the sessions around it, because a year has too many to relate.
  const world = useMemo<World>(() => {
    const rest = { profiles: activeProfiles, quotas: loadedQuotas };
    if (!usedView?.available || !pin?.startsWith('session:') || usedView.sessions.some(s => sessionKey(s) === pin)) return { ...rest, view: usedView };
    const all = [...facts.days.values()].flatMap(d => d.sessions), own = all.find(s => sessionKey(s) === pin); if (!own) return { ...rest, view: usedView };
    const mates = all.filter(s => s.tool === own.tool && s.project === own.project), k = mates.indexOf(own);
    return { ...rest, view: { ...usedView, sessions: mates.slice(Math.max(0, k - 24), k + 25) } };
  }, [usedView, facts, pin, profileKey, loadedQuotas]);
  const gate = gatedTool(usedView) ?? accountTool;
  const acts = useRef({ toggle, openDetail, dates }); acts.current = { toggle, openDetail, dates };
  const select = (since: string, until: string) => setCustom({ since, until });
  const from = custom?.since ?? localView?.startDate;
  const to = custom?.until ?? localView?.endDate;
  const lastDay = yearView?.endDate || localView?.endDate;
  const empty = useMemo<LocalUsageView | null>(() => showReport ? null : { scope: 'combined', scopes: [], available: false, dated: false, startDate: '', endDate: '', timeZone: 'UTC', scannerVersions: [], tools: [], models: [], buckets: [], differences: [], activeDays: null, longestStreakDays: null, busiestDay: null, sessions: [], projects: [], startUtc: null, endUtc: null, hours: [], hourTools: [] }, [showReport]);
  const stageView = showReport ? shownView : empty;
  const scope = useMemo<Omit<Scope, 'w' | 'h'> | null>(() => stageView && ({
    view: stageView, year: yearView, facts: scene === 'year' ? yearFacts : facts, pin, tool, by: (scene === 'parts' && drawn.includes(option) ? option : 'model') as By, side: 'model', row: (scene === 'map' ? option : 'model') as MapRow, column, measure: 'tokens',
    today: yearView?.endDate ?? null, ink, profiles: activeProfiles, quotas: loadedQuotas, gate, now: minute, when: time => acts.current.dates.format(time), toggle: key => acts.current.toggle(key), select, open: detail => acts.current.openDetail(detail),
  }), [stageView, yearView, facts, yearFacts, pin, tool, scene, option, column, ink, profileKey, loadedQuotas, gate, minute]);
  const step = (by: number) => { const next = scenes[scenes.indexOf(scene ?? scenes[0]!) + by]; if (next) goTo(next); };
  const [stageNode, setStageNode] = useState<HTMLElement | null>(null);
  useWheel(stageNode, step);
  const reset = () => { if (pin !== null) { setFocus(null); setPin(null); return true; } if (custom || toolChoice) { setCustom(null); setToolChoice(null); return true; } return false; };
  const slot = useAccountSlot('workspace-tools');
  const rangeName = custom ? custom.since === custom.until ? monthDay(custom.since) : `${monthDay(custom.since)} – ${monthDay(custom.until)}` : period.periodDays === 365 ? 'Last year' : `Last ${period.periodDays} days`;
  const tabs = scenes.map(id => ({ id, name: sceneNames[id] }));
  const connect = <Button disabled={busy} variant="outline" onClick={accountAction}>{connectionLabel ?? 'Add account'}</Button>;

  const cards = () => activeProfiles.length === 0 ? expectedProfiles > 0 ? <p className="overview-meta overview-loading" role="status">Loading accounts…</p> : <section className="overview-welcome" aria-labelledby="overview-welcome-heading" data-overview-welcome>
      <span className="overview-welcome-mark" aria-hidden="true"><GaugeIcon /></span>
      <div className="overview-quota-empty"><h2 id="overview-welcome-heading">No accounts</h2><Button disabled={busy} onClick={accountAction} data-overview-add-account data-connection-suggestion={suggestion?.connection}>{suggestion ? <ArrowIcon /> : <PlusIcon />}{connectionLabel ?? 'Add OpenAI account'}</Button></div>
    </section> : <section id="report-limits" className="overview-accounts report-section" aria-labelledby="overview-accounts-heading" data-overview-accounts-table>
      <div className="overview-section-heading"><h2 id="overview-accounts-heading">Left on your accounts</h2>
        <span className="overview-legend" aria-hidden="true"><span><i className="overview-legend-fill" />Left</span><span><i className="overview-legend-tick" />Even pace</span></span>
        {activeProfiles.length > 2 && <div className="overview-accounts-tools" role="search" aria-label="Find accounts">
          <label className="overview-search"><SearchIcon /><span className="sr-only">Search accounts</span><input type="search" placeholder="Search accounts" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} /></label>
          <Select modal={false} value={accountFilter} items={accountFilters} onValueChange={value => { if (value) setAccountFilter(value); }}><SelectTrigger aria-label="Filter accounts"><SelectValue /></SelectTrigger><SelectPopup alignItemWithTrigger={false}>{(Object.keys(accountFilters) as AccountFilter[]).map(value => <SelectItem key={value} value={value}>{accountFilters[value]}</SelectItem>)}</SelectPopup></Select>
        </div>}
        <Button type="button" variant="outline" disabled={busy || !suggestion && activeProfiles.length >= 10} onClick={accountAction} data-overview-add-account data-connection-suggestion={suggestion?.connection}>{suggestion ? <ArrowIcon /> : <PlusIcon />}{connectionLabel ?? 'Add account'}</Button></div>
      {shownProfiles.length > 0 ? <div className="overview-account-grid" role="list" aria-label="Account readings">{shownProfiles.map(profile => <div role="listitem" key={profile.id} className="overview-account-item">
        <AccountCard profile={profile} slot={accountSlot} outOfScope={tool !== null && tool !== accountTool} reading={readings[profile.id]} plan={planFor(profile.id)} busy={busy} active={active} refreshing={refreshingProfileIds.includes(profile.id)} wait={refreshWaitSeconds[profile.id] ?? 0} selected={accountScope === profile.id} act={act} />
      </div>)}</div> : <div className="overview-no-match"><p role="status">No accounts match.</p><Button variant="outline" onClick={() => { setQuery(''); setAccountFilter('all'); }}>Clear filters</Button></div>}
    </section>;
  const activity = () => <section id="report-activity" className="overview-activity report-section" aria-labelledby="overview-activity-heading" data-overview-account-activity>
      <div className="overview-section-heading"><h2 id="overview-activity-heading">Account activity</h2></div>
      <section className="overview-hero" aria-labelledby="overview-hero-heading" data-overview-hero>
        <div className="overview-hero-controls">
          <div className="overview-chips" role="group" aria-label="Accounts shown" data-activity-scope={period.view}>
            {activeProfiles.length > 1 && <Button variant="ghost" aria-pressed={period.view === 'profile_sum'} onClick={() => choose('profile_sum')}>All accounts</Button>}
            {activeProfiles.map(profile => <Button key={profile.id} variant="ghost" data-activity-account={profile.id} aria-pressed={period.view === 'individual' && profile.id === profileId} onClick={() => choose('individual', profile.id)}><i data-tint={slots[profile.id] ?? 0} aria-hidden="true" /><bdi>{profile.label}</bdi></Button>)}
            {activeProfiles.length > 1 && <Button variant="ghost" aria-pressed={period.view === 'verified'} onClick={() => choose('verified')}>Verified only</Button>}
          </div>
        </div>
        <h3 id="overview-hero-heading" className="overview-hero-label">Tokens in the last {periodName}{period.view === 'profile_sum' && <Mark>Unverified</Mark>}</h3>
        <div className="overview-hero-row">
          <button type="button" className="overview-hero-value" aria-haspopup="dialog" data-overview-hero-total data-exact-value={total ?? undefined} onClick={() => openDetail({ label: 'Tokens details', title: `Tokens in the last ${periodName}`, content: <dl className="detail-rows"><dt>Exact value</dt><dd><ExactCount value={total} /></dd><dt>Period</dt><dd>{period.range.start} – {period.range.end}</dd><dt>Profile-days reported</dt><dd>{period.data ? `${period.data.knownContributions} of ${period.data.expectedContributions}` : 'Not available'}</dd><dt>Previous period</dt><dd><ExactCount value={before} /></dd><dt>Accounts</dt><dd>{period.view === 'profile_sum' ? 'Sum of chosen accounts, not verified as distinct' : period.view === 'verified' ? 'Verified distinct accounts' : selected?.label ?? 'Not available'}</dd></dl> })}>
            {period.loading && !period.data ? <span className="overview-dim">Loading…</span> : total === null ? <span className="overview-hero-empty">Not available</span> : <BigNumber value={BigInt(total)} />}
          </button>
          {change !== null && <span className="overview-change" data-direction={change > 0n ? 'up' : change < 0n ? 'down' : 'flat'}>{change > 0n ? '↑' : change < 0n ? '↓' : '→'} {String(change < 0n ? -change : change)}% {change < 0n ? 'less' : 'more'} than the {periodName} before</span>}
        </div>
      </section>
      <OverviewGlance profiles={activeProfiles} quotas={loadedQuotas} activity={loadedActivity} period={period.data} periodDays={period.periodDays} scope={accountScope} plans={activeProfiles.map(profile => planFor(profile.id)).filter(plan => plan !== 'Not available')} />
      <section className="overview-days" aria-labelledby="overview-days-heading" data-share={period.view !== 'individual' && !!period.data?.members.length || undefined}>
        <div className="overview-section-heading"><h3 id="overview-days-heading">Tokens per day</h3></div>
        <div className="overview-days-body">
          <TokensPerDay accounts={activeProfiles.filter(profile => seriesIds.includes(profile.id)).map(profile => ({ profile, slot: slots[profile.id] ?? 0 }))} series={series} period={period.data} />
          <ShareDonut data={period.data} slots={slots} view={period.view} />
        </div>
      </section>
      <div className="overview-duo"><WeekRhythm period={period.data} /><PeriodCompare period={period.data} previous={previous} days={period.periodDays} /></div>
      <section className="overview-activity-panel" aria-label="Token activity" data-overview-activity>
        <ActivityPanel profiles={activeProfiles} profileId={active ? profileId : null} revision={revision} dashboard={yearDashboard} />
      </section>
    </section>;
  const panel = (): ReactNode => {
    if (scene === 'accounts') return option === 'activity' ? activity() : cards();
    if (scene === 'left') return option === 'compare' ? <div className="stage-stack"><div className="left-donuts">{activeProfiles.map(profile => { const limit = loadedQuotas[profile.id]?.limits[0]; return <AccountDonut key={profile.id} label={profile.label} window={limit?.primary ?? limit?.secondary ?? null} />; })}</div><QuotaCompare profiles={activeProfiles} revision={revision} /></div> : <div className="explore-pair"><ResetTrack profiles={activeProfiles} quotas={loadedQuotas} tool={accountTool} /><QuotaLines profiles={activeProfiles} revision={revision} active={active} tool={accountTool} /></div>;
    if (!usedView) return null;
    switch (`${scene}:${option}`) {
      case 'parts:waffle': return <TokenTypes view={usedView} />;
      case 'days:bars': return <LocalUsed view={usedView} range={rangeName} onOpen={() => goTo('table')} active={active} dates={range} tool={tool} />;
      case 'days:models': return <ModelRiver view={usedView} active={active} />;
      case 'week:average': return <div className="explore-pair"><Rhythm view={usedView} active={active} days={localDays} tool={tool} /><DayClock active={active} tool={tool} /></div>;
      case 'year:months': return <YearAndMonths active={active} tool={tool} />;
      case 'parts:sunburst': return <Sunburst view={usedView} />;
    }
    return null;
  };
  const showStats = activeProfiles.length > 0 || showReport;
  // A view change leaves these parts as they are, so only the stage renders again.
  const side = useMemo(() => showReport && usedView && <Side view={usedView} profiles={activeProfiles} quotas={loadedQuotas} gate={gate} ink={ink} onScene={goTo}>{activeProfiles.length === 0 ? connect : undefined}</Side>, [showReport, usedView, profileKey, loadedQuotas, gate, ink, busy, connectionLabel]);
  const strip = showReport && yearView?.dated && localView?.dated && <YearStrip year={yearView} tool={tool} from={custom?.since ?? localView.startDate} to={custom?.until ?? localView.endDate} onRange={select} onDrag={setDragging} onReset={() => setCustom(null)} />;
  const stats = useMemo(() => showStats && <div className="deck-stats"><StatStrip view={shownView} previous={deep ? null : previousView && scopeView(previousView, tool)} periodName={custom ? `${length} ${length === 1 ? 'day' : 'days'}` : periodName} profiles={activeProfiles} quotas={loadedQuotas} /></div>, [showStats, shownView, deep, previousView, tool, custom, length, periodName, profileKey, loadedQuotas]);
  return <section className="overview-dashboard deck" aria-label="Usage overview" data-overview data-overview-profile={profileId ?? undefined} data-overview-scene={scene ?? undefined} data-facts={facts.daysReady ? 'ready' : undefined} data-has-side={showReport || undefined} data-has-strip={showReport && !!yearView?.dated || undefined} aria-busy={pending}>
    {slot && active && createPortal(<><Find world={world} sections={tabs} active={active} onSection={id => goTo(id as View)} onEntity={kind => goTo(kind === 'Account' ? 'accounts' : kind === 'Window' ? 'left' : kind === 'Session' ? 'sessions' : kind === 'Weekday' || kind === 'Token type' ? 'parts' : 'map', kind === 'Weekday' ? 'weekday' : kind === 'Token type' ? 'type' : kind === 'Project' ? 'project' : kind === 'Model' ? 'model' : undefined)} />{localView?.available && localView.tools.length > 0 && <ShareButton />}</>, slot)}
    <SceneBar scenes={tabs} scene={scene} active={active} onScene={id => goTo(id as View)} onReset={reset}>
      {synthetic && <p className="overview-fixture-label">Synthetic test data</p>}
      {custom && <button type="button" className="deck-chip" data-range-chip aria-label={`Remove ${rangeName}`} onClick={() => setCustom(null)}><span>{rangeName}</span><span aria-hidden="true">×</span></button>}
      <Segmented label="Period" value={custom ? 0 : period.periodDays} options={periods} onChange={days => { setCustom(null); period.setPeriodDays(days); }} />
      {savedTools.length > 0 && <Segmented label="Tool" value={tool ?? 'all'} options={[['all', <><span className="deck-long">All tools</span><span className="deck-short" aria-hidden="true">All</span></>], ...savedTools.map(t => [t, <><i data-tint={localLogToolTints[t]} aria-hidden="true" />{localLogToolNames[t]}</>] as const)]} onChange={value => setToolChoice(value === 'all' ? null : value)} />}
      {localView?.dated && from && to && lastDay && <DateRange from={from} to={to} lastDay={lastDay} onRange={select} />}
    </SceneBar>
    <div className="deck-stage" ref={setStageNode}>
      {notices}
      <Stage id={hasPicture ? scene as Exclude<View, 'accounts' | 'table'> : null} scope={scope} hidden={!hasPicture} drag={dragging} option={option} options={options} onOption={value => scene && pick(scene, value)}>
        {scene === 'map' && hasPicture && columns.length > 1 && <div className="stage-tools"><Segmented label="Columns" value={column} options={columns} onChange={setColumn} /></div>}
        {records && <div className="stage-panel records" key="records" data-stage-panel={`${scene}:${option}`} data-options={options.length > 1 || undefined}><Ledger active={active} mode={scene === 'table' ? 'rows' : 'picture'} picture={option} range={range} view={localView} failed={localFailed} facts={facts} tool={tool} /></div>}
        {scene !== null && !hasPicture && !records && <div className="stage-panel" key={`${scene}:${option}`} data-stage-panel={`${scene}:${option}`} data-options={options.length > 1 || undefined}>{panel()}</div>}
      </Stage>
    </div>
    <div className="deck-dock"><EntityDock world={world} active={active} /></div>
    {side}
    {strip}
    {stats}
  </section>;
}
