import { type ReactNode } from 'react';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from './contracts';
import { Mark, useOpenDetail } from './detail-panel';
import { localLogToolNames } from './local-logs';
import { dollars, monthDay } from './local-usage';
import { BigNumber, compactCount } from './overview-charts';
import { ReadingDetails } from './overview-glance';
import { ResetCountdown } from './reset-countdown';
import { useDateFormat } from './time-display';
import { CountUp, percentText } from './viz';
import './overview-strip.css';

const exact = new Intl.NumberFormat('en-US');
type Entry = { profile: ProfileRecord; quota: SavedProfileQuota; window: SavedQuotaWindow; limitId: string };
type Props = { view: LocalUsageView | null; previous: LocalUsageView | null; periodName: string; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined> };

const sum = (values: (string | null)[]) => values.reduce<bigint>((total, value) => total + (value === null ? 0n : BigInt(value)), 0n);
const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const daysIn = (start: string, end: string) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
const unit = (value: ReactNode, rest: string) => <>{value}<span className="overview-dim">{rest}</span></>;

/** Eight answers in a 4 by 2 hairline grid. Used cells follow the tool control. Each cell opens its detail panel (OU-DES-007). */
export function StatStrip({ view, previous, periodName, profiles, quotas }: Props) {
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
  const missing = <><dt>Reason</dt><dd>No saved local usage for these dates</dd></>;

  // The lowest window across connected accounts. A signed-out account keeps a saved reading that must not lead.
  const entries: Entry[] = profiles.filter(p => p.connectionState === 'connected').flatMap(profile => quotas[profile.id] ? [{ profile, quota: quotas[profile.id]! }] : [])
    .flatMap(({ profile, quota }) => quota.limits.flatMap(limit => [limit.primary, limit.secondary].flatMap(window => window ? [{ profile, quota, window, limitId: limit.limitId }] : [])));
  const lowest = entries.reduce<Entry | null>((best, entry) => !best || entry.window.derivedRemainingPercent < best.window.derivedRemainingPercent ? entry : best, null);
  const low = !!lowest && lowest.window.derivedRemainingPercent <= 10;
  const reset = lowest?.window.resetsAtUnix ?? null;

  const cell = (id: string, name: string, shown: ReactNode, context: ReactNode, details: ReactNode, extra: { mark?: ReactNode; exactValue?: string | undefined; attention?: string | undefined } = {}) =>
    <div className="overview-strip-cell" data-overview-strip={id} data-attention={extra.attention}>
      <button type="button" aria-haspopup="dialog" onClick={() => open({ label: `${name} details`, title: name, content: <dl className="detail-rows">{details}</dl> })}>
        <span className="overview-strip-name">{name}{extra.mark}</span>
        <span className="overview-strip-value" data-exact-value={extra.exactValue}>{shown}</span>
        {context && <span className="overview-strip-context">{context}</span>}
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
  return <div className="overview-strip" role="group" aria-label="Summary" data-overview-strip-group data-cells="8">
    {cell('tokens', 'Tokens used', <CountUp value={tokens} format={v => <BigNumber value={v} />} />,
      change !== null && <span data-direction={change > 0n ? 'up' : change < 0n ? 'down' : 'flat'}>{change > 0n ? '↑' : change < 0n ? '↓' : '→'} {String(change < 0n ? -change : change)}% against the {periodName} before</span>,
      used ? <><dt>Exact value</dt><dd>{exact.format(tokens!)}</dd><dt>Period before</dt><dd>{before === null ? 'Not available' : exact.format(before)}</dd>{source}</> : missing,
      { exactValue: tokens === null ? undefined : String(tokens) })}
    {cell('value', 'Estimated value', <CountUp value={value} format={v => dollars(v)} />, value !== null && 'At public API prices',
      used ? <><dt>Exact value</dt><dd>{value === null ? 'Not available' : `${dollars(value)}, not money paid`}</dd>
        {used.tools.map(t => <span className="detail-row-pair" key={t.tool}><dt>{localLogToolNames[t.tool]}</dt><dd>{t.estimatedValueUsdMicros === null ? 'Not available' : dollars(t.estimatedValueUsdMicros)}{t.estimatedValueUsdMicros !== null && !t.estimateComplete && '. Some models have no price.'}</dd></span>)}{source}</> : missing,
      { mark: value !== null && incomplete && <Mark>Incomplete</Mark>, exactValue: value === null ? undefined : String(value) })}
    {cell('model', 'Top model', top ? <bdi className="overview-strip-text" title={top.model}>{top.model}</bdi> : <bdi>Not available</bdi>,
      top && tokens !== null && `${compactCount(BigInt(top.totalTokens!))} tokens, ${percentText(BigInt(top.totalTokens!), tokens)}`,
      used ? <><dt>Model</dt><dd>{top ? <bdi>{top.model}</bdi> : 'Not available'}</dd>
        {top && <><dt>Tool</dt><dd>{localLogToolNames[top.tool]}</dd><dt>Tokens</dt><dd>{exact.format(BigInt(top.totalTokens!))}</dd>
          <dt>Share</dt><dd>{percentText(BigInt(top.totalTokens!), tokens!)} of {exact.format(tokens!)}</dd>
          <dt>Estimated value</dt><dd>{top.estimatedValueUsdMicros === null ? 'Not available' : `${dollars(top.estimatedValueUsdMicros)} at public API prices, not money paid`}</dd></>}{source}</> : missing,
      { exactValue: top?.totalTokens ?? undefined })}
    {cell('days', 'Active days', <CountUp value={used?.activeDays == null ? null : BigInt(used.activeDays)} format={v => unit(String(v), v === 1n ? ' day' : ' days')} />,
      used?.activeDays != null && range !== null && `Of ${range} ${range === 1 ? 'day' : 'days'}`,
      used ? <><dt>Active days</dt><dd>{used.activeDays ?? 'Not available'}, the days with saved usage</dd><dt>Days in range</dt><dd>{range}</dd><dt>Longest streak</dt><dd>{used.longestStreakDays === null ? 'Not available' : `${used.longestStreakDays} days in a row`}</dd>{source}</> : missing)}
    {cell('streak', 'Longest streak', <CountUp value={used?.longestStreakDays == null ? null : BigInt(used.longestStreakDays)} format={v => unit(String(v), v === 1n ? ' day' : ' days')} />, null,
      used ? <><dt>Longest streak</dt><dd>{used.longestStreakDays === null ? 'Not available' : `${used.longestStreakDays} days in a row`}</dd><dt>Active days</dt><dd>{used.activeDays ?? 'Not available'}</dd>{source}</> : missing)}
    {cell('busiest', 'Busiest day', busiest ? monthDay(busiest.date) : <bdi>Not available</bdi>, busiest && `${compactCount(BigInt(busiest.totalTokens))} tokens`,
      used ? <><dt>Busiest day</dt><dd>{busiest ? `${busiest.date}, ${exact.format(BigInt(busiest.totalTokens))} tokens` : 'Not available'}</dd>{source}</> : missing,
      { exactValue: busiest?.totalTokens })}
    {cell('cache', 'Cache reads', <CountUp value={tenths} format={v => v === 0n && reads! > 0n ? '<0.1%' : unit(`${v / 10n}.${v % 10n}`, '%')} />,
      reads !== null && `${compactCount(reads)} tokens from cache`,
      used ? <><dt>Cache reads</dt><dd>{reads === null ? 'Not available' : exact.format(reads)}</dd><dt>All tokens</dt><dd>{exact.format(tokens!)}</dd>
        <dt>Share</dt><dd>{reads === null ? 'Not available' : percentText(reads, tokens!)}</dd>
        {used.tools.map(t => <span className="detail-row-pair" key={t.tool}><dt>{localLogToolNames[t.tool]}</dt><dd>{t.cacheReadTokens === null ? 'Not available, not reported by this tool' : exact.format(BigInt(t.cacheReadTokens))}</dd></span>)}{source}</> : missing,
      { mark: reads !== null && readsMissing && <Mark>Incomplete</Mark>, exactValue: reads === null ? undefined : String(reads) })}
    {cell('left', 'Least left now', <CountUp value={lowest ? BigInt(lowest.window.derivedRemainingPercent) : null} format={v => unit(String(v), '%')} />,
      lowest && <><bdi>{lowest.profile.label}</bdi>, {lowest.window.label.toLowerCase()}</>,
      lowest ? <><dt>Account</dt><dd><bdi>{lowest.profile.label}</bdi></dd><dt>Limit</dt><dd><bdi>{lowest.limitId}</bdi></dd><dt>Window</dt><dd>{lowest.window.label}</dd>
        <dt>Calculation</dt><dd>100% − {lowest.window.usedPercent}% used</dd>
        <dt>Reset</dt><dd>{lowest.window.resetState === 'expected' ? reset === null ? 'Not available' : <ResetCountdown phrase resetsAtUnix={reset} /> : { due: 'Reset due; awaiting confirmation', unconfirmed: 'Reset status not confirmed', confirmed: 'Reset confirmed' }[lowest.window.resetState]}</dd>
        <dt>Expected reset</dt><dd>{reset === null ? 'Not available' : <time dateTime={new Date(reset * 1000).toISOString()}>{dates.format(new Date(reset * 1000))}</time>}</dd>
        <ReadingDetails quota={lowest.quota} /></> : <><dt>Reason</dt><dd>{profiles.length > 0 ? 'No saved quota windows for connected accounts' : 'No connected accounts'}</dd></>,
      { mark: low && <span className="overview-strip-low">Low</span>, attention: lowest ? lowest.window.derivedRemainingPercent <= 10 ? 'low' : lowest.window.derivedRemainingPercent <= 25 ? 'warn' : undefined : undefined })}
  </div>;
}
