import type { CSSProperties, ReactNode } from 'react';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from './contracts';
import { Mark, useOpenDetail } from './detail-panel';
import { localLogToolNames } from './local-logs';
import { dollars, exact, monthDay } from './usage-format';
import { compactCount } from './overview-charts';
import { ReadingDetails } from './overview-glance';
import { ResetCountdown } from './reset-countdown';
import { useDateFormat } from './time-display';
import { Roll } from './stage/roll';
import { percentText } from './viz';
import './overview-strip.css';

type Entry = { profile: ProfileRecord; quota: SavedProfileQuota; window: SavedQuotaWindow; limitId: string };
type Props = { view: LocalUsageView | null; previous: LocalUsageView | null; periodName: string; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>; loading?: boolean; accounts?: 'loading' | 'failed' | 'ready'; /** The shown cells in their order. */ cells: string[] };

const sum = (values: (string | null)[]) => values.reduce<bigint>((total, value) => total + (value === null ? 0n : BigInt(value)), 0n);
const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const daysIn = (start: string, end: string) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
const wait = <span className="overview-strip-wait"><span className="sr-only">Loading</span></span>;
const roll = (text: string | null) => text === null ? <bdi>Not available</bdi> : <Roll text={text} />;

/** At most eight answers in one hairline grid. Used cells follow the tool control. Each cell opens its detail panel (OU-DES-007). */
export function StatStrip({ view, previous, periodName, profiles, quotas, loading = false, accounts = 'ready', cells }: Props) {
  const open = useOpenDetail();
  const dates = useDateFormat();
  const used = view && view.available && view.tools.length > 0 ? view : null;
  const tokens = used ? sum(used.tools.map(t => t.totalTokens)) : null;
  // The period before counts only when it ends the day before this one starts.
  const before = used && previous && previous.available && previous.endDate === dayBefore(used.startDate) ? sum(previous.tools.map(t => t.totalTokens)) : null;
  const change = tokens !== null && before !== null && before > 0n ? (tokens - before) * 100n / before : null;
  const estimates = used?.tools.map(t => t.estimatedValueUsdMicros) ?? [];
  const value = estimates.some(e => e !== null) ? sum(estimates) : null;
  const incomplete = !!used && used.tools.some(t => t.estimatedValueUsdMicros === null || !t.estimateComplete);
  const source = used && <><dt>Dates</dt><dd>{used.startDate} to {used.endDate}, days in {used.timeZone}</dd><dt>Tools</dt><dd>{used.tools.map(t => localLogToolNames[t.tool]).join(', ')}</dd>
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {used.scannerVersions.join(', ') || 'Not available'}</dd></>;
  const missing = <><dt>Reason</dt><dd>{loading ? 'Saved usage is loading' : 'No saved local usage for these dates'}</dd></>;

  // The lowest window of every account that is signed in, also while its provider is out of reach. A signed-out account keeps a saved reading that must not lead.
  const entries: Entry[] = profiles.filter(p => p.connectionState === 'connected' || p.connectionState === 'offline').flatMap(profile => quotas[profile.id] ? [{ profile, quota: quotas[profile.id]! }] : [])
    .flatMap(({ profile, quota }) => quota.limits.flatMap(limit => [limit.primary, limit.secondary].flatMap(window => window ? [{ profile, quota, window, limitId: limit.limitId }] : [])));
  const lowest = entries.reduce<Entry | null>((best, entry) => !best || entry.window.derivedRemainingPercent < best.window.derivedRemainingPercent ? entry : best, null);
  const reading = !lowest && accounts === 'loading', stale = lowest?.quota.freshness === 'stale';
  const low = !!lowest && lowest.window.derivedRemainingPercent <= 10;
  const reset = lowest?.window.resetsAtUnix ?? null;

  const cell = (id: string, name: string, shown: ReactNode, context: ReactNode, details: ReactNode, extra: { mark?: ReactNode; exactValue?: string | undefined; attention?: string | undefined } = {}) =>
    <div key={id} className="overview-strip-cell" data-overview-strip={id} data-attention={extra.attention}>
      <button type="button" aria-haspopup="dialog" onClick={() => open({ label: `${name} details`, title: name, content: <>{shown && <p className="detail-panel-value">{shown}</p>}<dl className="detail-rows">{details}</dl></> })}>
        <span className="overview-strip-name"><span className="overview-strip-title">{name}</span></span>
        <span className="overview-strip-value" data-exact-value={extra.exactValue}>{(id === 'left' ? reading : loading) ? wait : shown}</span>
        {(extra.mark || context) && <span className="overview-strip-context">{extra.mark}{context}</span>}
      </button>
    </div>;

  const busiest = used?.busiestDay ?? null;
  // The model with the most saved tokens, across the tools in scope.
  const top = used?.models.filter(m => m.totalTokens !== null).reduce<LocalUsageView['models'][number] | null>((best, m) => !best || BigInt(m.totalTokens!) > BigInt(best.totalTokens!) ? m : best, null) ?? null;
  // Cache reads as a share of all tokens. A tool that does not report cache reads makes the share incomplete.
  const reads = used && used.tools.some(t => t.cacheReadTokens !== null) ? sum(used.tools.map(t => t.cacheReadTokens)) : null;
  const readsMissing = !!used && used.tools.some(t => t.cacheReadTokens === null);
  const tenths = reads !== null && tokens !== null && tokens > 0n ? (reads * 2000n + tokens) / (2n * tokens) : null;
  const range = used ? daysIn(used.startDate, used.endDate) : null;
  const all: Record<string, () => ReactNode> = {
    tokens: () => cell('tokens', 'Tokens used', roll(tokens === null ? null : compactCount(tokens)),
      change !== null && <span data-direction={change > 0n ? 'up' : change < 0n ? 'down' : 'flat'}>{change > 0n ? '↑' : change < 0n ? '↓' : '→'} {String(change < 0n ? -change : change)}% on prior {periodName}</span>,
      used ? <><dt>Exact value</dt><dd>{exact.format(tokens!)}</dd><dt>Period before</dt><dd>{before === null ? 'Not available' : exact.format(before)}</dd>{source}</> : missing,
      { exactValue: tokens === null ? undefined : String(tokens) }),
    value: () => cell('value', 'Estimated value', roll(value === null ? null : dollars(value)), value !== null && (incomplete ? 'API prices' : 'At public API prices'),
      used ? <><dt>Exact value</dt><dd>{value === null ? 'Not available' : `${dollars(value)}, not money paid`}</dd>
        {used.tools.map(t => <span className="detail-row-pair" key={t.tool}><dt>{localLogToolNames[t.tool]}</dt><dd>{t.estimatedValueUsdMicros === null ? 'Not available' : dollars(t.estimatedValueUsdMicros)}{t.estimatedValueUsdMicros !== null && !t.estimateComplete && '. Some models have no price.'}</dd></span>)}{source}</> : missing,
      { mark: value !== null && incomplete && <Mark>Incomplete</Mark>, exactValue: value === null ? undefined : String(value) }),
    model: () => cell('model', 'Top model', top ? <bdi className="overview-strip-text" title={top.model}>{top.model}</bdi> : <bdi>Not available</bdi>,
      top && tokens !== null && `${compactCount(BigInt(top.totalTokens!))} tokens, ${percentText(BigInt(top.totalTokens!), tokens)}`,
      used ? <><dt>Model</dt><dd>{top ? <bdi>{top.model}</bdi> : 'Not available'}</dd>
        {top && <><dt>Tool</dt><dd>{localLogToolNames[top.tool]}</dd><dt>Tokens</dt><dd>{exact.format(BigInt(top.totalTokens!))}</dd>
          <dt>Share</dt><dd>{percentText(BigInt(top.totalTokens!), tokens!)} of {exact.format(tokens!)}</dd>
          <dt>Estimated value</dt><dd>{top.estimatedValueUsdMicros === null ? 'Not available' : `${dollars(top.estimatedValueUsdMicros)} at public API prices, not money paid`}</dd></>}{source}</> : missing,
      { exactValue: top?.totalTokens ?? undefined }),
    days: () => cell('days', 'Active days', roll(used?.activeDays == null ? null : `${used.activeDays} ${used.activeDays === 1 ? 'day' : 'days'}`),
      used?.activeDays != null && range !== null && `Of ${range} ${range === 1 ? 'day' : 'days'}`,
      used ? <><dt>Active days</dt><dd>{used.activeDays ?? 'Not available'}, the days with saved usage</dd><dt>Days in range</dt><dd>{range}</dd><dt>Longest streak</dt><dd>{used.longestStreakDays === null ? 'Not available' : `${used.longestStreakDays} days in a row`}</dd>{source}</> : missing),
    streak: () => cell('streak', 'Longest streak', roll(used?.longestStreakDays == null ? null : `${used.longestStreakDays} ${used.longestStreakDays === 1 ? 'day' : 'days'}`), used?.longestStreakDays != null && 'In this period',
      used ? <><dt>Longest streak</dt><dd>{used.longestStreakDays === null ? 'Not available' : `${used.longestStreakDays} days in a row`}</dd><dt>Active days</dt><dd>{used.activeDays ?? 'Not available'}</dd>{source}</> : missing),
    busiest: () => cell('busiest', 'Busiest day', roll(busiest ? monthDay(busiest.date) : null), busiest && `${compactCount(BigInt(busiest.totalTokens))} tokens`,
      used ? <><dt>Busiest day</dt><dd>{busiest ? `${busiest.date}, ${exact.format(BigInt(busiest.totalTokens))} tokens` : 'Not available'}</dd>{source}</> : missing,
      { exactValue: busiest?.totalTokens }),
    cache: () => cell('cache', 'Cache reads', roll(tenths === null ? null : tenths === 0n && reads! > 0n ? '<0.1%' : `${tenths / 10n}.${tenths % 10n}%`),
      reads !== null && `${compactCount(reads)} from cache`,
      used ? <><dt>Cache reads</dt><dd>{reads === null ? 'Not available' : exact.format(reads)}</dd><dt>All tokens</dt><dd>{exact.format(tokens!)}</dd>
        <dt>Share</dt><dd>{reads === null ? 'Not available' : percentText(reads, tokens!)}</dd>
        {used.tools.map(t => <span className="detail-row-pair" key={t.tool}><dt>{localLogToolNames[t.tool]}</dt><dd>{t.cacheReadTokens === null ? 'Not available, not reported by this tool' : exact.format(BigInt(t.cacheReadTokens))}</dd></span>)}{source}</> : missing,
      { mark: reads !== null && readsMissing && <Mark>Incomplete</Mark>, exactValue: reads === null ? undefined : String(reads) }),
    left: () => cell('left', 'Least left now', roll(lowest ? `${lowest.window.derivedRemainingPercent}%` : null),
      lowest ? <><bdi>{lowest.profile.label}</bdi>, {lowest.window.label.toLowerCase()}</> : accounts === 'ready' && profiles.length === 0 && 'No accounts',
      lowest ? <><dt>Account</dt><dd><bdi>{lowest.profile.label}</bdi></dd><dt>Limit</dt><dd><bdi>{lowest.limitId}</bdi></dd><dt>Window</dt><dd>{lowest.window.label}</dd>
        <dt>Calculation</dt><dd>100% − {lowest.window.usedPercent}% used</dd>
        <dt>Reset</dt><dd>{lowest.window.resetState === 'expected' ? reset === null ? 'Not available' : <ResetCountdown phrase resetsAtUnix={reset} /> : { due: 'Reset due; awaiting confirmation', unconfirmed: 'Reset status not confirmed', confirmed: 'Reset confirmed' }[lowest.window.resetState]}</dd>
        <dt>Expected reset</dt><dd>{reset === null ? 'Not available' : <time dateTime={new Date(reset * 1000).toISOString()}>{dates.format(new Date(reset * 1000))}</time>}</dd>
        <ReadingDetails quota={lowest.quota} provider={lowest.profile.provider} /></> : <><dt>Reason</dt><dd>{reading ? 'Accounts are loading' : accounts === 'failed' ? 'Accounts could not be loaded' : profiles.length > 0 ? 'No saved quota windows for connected accounts' : 'No connected accounts'}</dd></>,
      { mark: stale ? <Mark>Stale</Mark> : low && <span className="overview-strip-low">Low</span>, attention: lowest ? lowest.window.derivedRemainingPercent <= 10 ? 'low' : lowest.window.derivedRemainingPercent <= 25 ? 'warn' : undefined : undefined }),
  };
  return <div className="overview-strip" role="group" aria-label="Summary" data-overview-strip-group data-cells={cells.length} style={{ '--cells': cells.length } as CSSProperties}>{cells.map(id => all[id]?.())}</div>;
}
