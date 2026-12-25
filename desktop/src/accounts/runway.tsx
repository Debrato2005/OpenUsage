import { useEffect, useState, type ReactNode } from 'react';
import type { ProfileRecord, QuotaHistoryEntry, SavedProfileQuota, SavedQuotaWindow } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { useWidth } from '../local-usage';
import { useDateFormat } from '../time-display';
import { TipRow, TipTitle, useTooltip } from '../viz';

const HOUR = 3600;
/** Evenly spaced moments of the reset axis, in hours from now. */
export const RESET_TICKS = [[0, 'Now'], [1, '1h'], [5, '5h'], [24, '1d'], [72, '3d'], [168, '7d']] as const;

/** The place of a reset on the axis, from 0 to 1. */
export function resetShare(hours: number): number {
  const at = RESET_TICKS.findIndex(([tick]) => hours <= tick);
  if (at === 0) return 0;
  if (at < 0) return 1;
  const from = RESET_TICKS[at - 1]![0], to = RESET_TICKS[at]![0];
  return (at - 1 + (hours - from) / (to - from)) / (RESET_TICKS.length - 1);
}

export function quotaLimitWindows(quota: SavedProfileQuota | null | undefined): {
  primary: SavedQuotaWindow | null;
  secondary: SavedQuotaWindow | null;
  all: SavedQuotaWindow[];
} {
  const limit = quota?.limits.find(item => item.primary || item.secondary);
  const all = (quota?.limits ?? []).flatMap(item => [item.primary, item.secondary].filter((w): w is SavedQuotaWindow => w !== null));
  return { primary: limit?.primary ?? null, secondary: limit?.secondary ?? null, all };
}

/** Lowest derived remaining percentage across reported quota windows, or null if absent. */
export function usablePercent(quota: SavedProfileQuota | null | undefined): number | null {
  const { all } = quotaLimitWindows(quota);
  if (all.length === 0) return null;
  return all.reduce((lowest, window) => Math.min(lowest, window.derivedRemainingPercent), Infinity);
}

/** Soonest expected reset timestamp in Unix seconds across reported windows, or null if absent. */
export function nextResetUnix(quota: SavedProfileQuota | null | undefined): number | null {
  const { all } = quotaLimitWindows(quota);
  const resets = all.map(window => window.resetsAtUnix).filter((v): v is number => v !== null);
  return resets.length ? Math.min(...resets) : null;
}

export function remainingLevel(remaining: number | null): 'none' | 'low' | 'warn' | 'ok' {
  if (remaining === null) return 'none';
  if (remaining <= 10) return 'low';
  if (remaining <= 25) return 'warn';
  return 'ok';
}

export function formatRelativeObserved(isoUtc: string | null | undefined, nowMs: number): string | null {
  if (!isoUtc) return null;
  const atMs = Date.parse(isoUtc);
  if (!Number.isFinite(atMs)) return null;
  const mins = Math.max(0, Math.round((nowMs - atMs) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / (24 * 60))}d ago`;
}

export function formatDurationShort(seconds: number): string {
  if (seconds <= 0) return 'Reset due';
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) {
    const remMins = totalMinutes % 60;
    return remMins > 0 ? `${totalHours}h ${remMins}m` : `${totalHours}h`;
  }
  const roundedHours = Math.round(totalMinutes / 60);
  const days = Math.floor(roundedHours / 24);
  const remHours = roundedHours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

type HistorySeriesPoint = {
  timeMs: number;
  entry: QuotaHistoryEntry;
  primary: number | null;
  secondary: number | null;
  primaryLabel: string;
  secondaryLabel: string;
};

function extractSeries(entries: QuotaHistoryEntry[]): {
  points: HistorySeriesPoint[];
  primaryLabel: string;
  secondaryLabel: string;
} {
  const sorted = [...entries].sort((a, b) => Date.parse(a.observedAtUtc) - Date.parse(b.observedAtUtc));
  let primaryLabel = 'Primary', secondaryLabel = 'Secondary';
  for (const item of sorted) {
    const limit = item.limits.find(entry => entry.primary || entry.secondary);
    if (limit?.primary && primaryLabel === 'Primary') primaryLabel = limit.primary.label;
    if (limit?.secondary && secondaryLabel === 'Secondary') secondaryLabel = limit.secondary.label;
  }
  const points: HistorySeriesPoint[] = [];
  for (const item of sorted) {
    const timeMs = Date.parse(item.observedAtUtc);
    if (!Number.isFinite(timeMs)) continue;
    const limit = item.limits.find(entry => entry.primary || entry.secondary);
    if (!limit) continue;
    points.push({
      timeMs,
      entry: item,
      primary: limit.primary ? limit.primary.derivedRemainingPercent : null,
      secondary: limit.secondary ? limit.secondary.derivedRemainingPercent : null,
      primaryLabel: limit.primary?.label ?? primaryLabel,
      secondaryLabel: limit.secondary?.label ?? secondaryLabel,
    });
  }
  return { points, primaryLabel, secondaryLabel };
}

function stepPath(
  points: HistorySeriesPoint[],
  pick: (point: HistorySeriesPoint) => number | null,
  xAt: (timeMs: number) => number,
  yAt: (percent: number) => number,
  silenceMs: number,
): { line: string; fills: string[] } {
  let line = '', currentFill = '';
  const fills: string[] = [];
  let lastTime: number | null = null, startX = 0, lastX = 0;
  const bottomY = yAt(0);
  const closeSegment = () => {
    if (currentFill) {
      fills.push(`${currentFill}V${bottomY.toFixed(1)}H${startX.toFixed(1)}Z`);
      currentFill = '';
    }
  };
  for (const point of points) {
    const val = pick(point);
    if (val === null) {
      closeSegment();
      lastTime = null;
      continue;
    }
    const px = xAt(point.timeMs), py = yAt(val);
    if (lastTime === null || point.timeMs - lastTime > silenceMs) {
      closeSegment();
      const move = `M${px.toFixed(1)},${py.toFixed(1)}`;
      line += move;
      currentFill = move;
      startX = px;
    } else {
      const seg = `H${px.toFixed(1)}V${py.toFixed(1)}`;
      line += seg;
      currentFill += seg;
    }
    lastTime = point.timeMs;
    lastX = px;
  }
  if (lastTime !== null && currentFill) {
    fills.push(`${currentFill}H${lastX.toFixed(1)}V${bottomY.toFixed(1)}H${startX.toFixed(1)}Z`);
  }
  return { line, fills };
}

function medianSilenceMs(points: HistorySeriesPoint[]): number {
  const gaps = points.slice(1).map((point, index) => point.timeMs - points[index]!.timeMs).filter(delta => delta >= 0).sort((a, b) => a - b);
  return Math.max(30 * 60_000, (gaps[Math.floor(gaps.length / 2)] ?? 0) * 4);
}

/** The saved readings of the last 24 hours. */
export function Trace({ history, nowSec }: { history: QuotaHistoryEntry[] | undefined; nowSec: number }) {
  const nowMs = nowSec * 1000, fromMs = nowMs - 24 * 3600_000;
  const recent = (history ? extractSeries(history).points : []).filter(point => point.timeMs >= fromMs && point.timeMs <= nowMs);
  if (recent.length < 2) return <span className="account-row-trace screen" aria-hidden="true" />;
  const xAt = (timeMs: number) => (timeMs - fromMs) / 86_400_000 * 1000, yAt = (percent: number) => 100 - percent, silenceMs = medianSilenceMs(recent), last = recent.at(-1)!;
  const primary = stepPath(recent, p => p.primary, xAt, yAt, silenceMs), secondary = stepPath(recent, p => p.secondary, xAt, yAt, silenceMs);
  const end = (value: number | null, second = false) => value === null ? null : <i data-second={second || undefined} style={{ left: `${xAt(last.timeMs) / 10}%`, top: `${yAt(value)}%` }} />;
  return <span className="account-row-trace screen" aria-hidden="true"><span>
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none">
      <rect className="trace-low" x="0" y="90" width="1000" height="10" />
      {[250, 500, 750].map(x => <line key={x} className="trace-line" x1={x} x2={x} y1="0" y2="100" vectorEffect="non-scaling-stroke" />)}
      {[25, 50, 75].map(y => <line key={y} className="trace-line" x1="0" x2="1000" y1={y} y2={y} vectorEffect="non-scaling-stroke" />)}
      {primary.fills.map((d, index) => <path key={index} className="trace-fill" d={d} />)}
      {secondary.line && <path className="trace-second" d={secondary.line} vectorEffect="non-scaling-stroke" />}
      {primary.line && <path className="trace-first" d={primary.line} vectorEffect="non-scaling-stroke" />}
    </svg>{end(last.secondary, true)}{end(last.primary)}
  </span></span>;
}

/** When each limit expects its next reset. A time that passed says so and confirms nothing. */
export function ResetAxis({ quota, nowSec }: { quota: SavedProfileQuota | null | undefined; nowSec: number }) {
  const { primary, secondary } = quotaLimitWindows(quota);
  return <span className="reset-axis">
    {[primary, secondary].map((window, row) => {
      if (window?.resetsAtUnix == null) return null;
      const ahead = window.resetsAtUnix - nowSec, share = resetShare(Math.max(0, ahead / HOUR));
      return <span key={row} className="reset-mark" data-flip={share > .55 || undefined} style={{ left: `${share * 100}%`, top: row ? '68%' : '30%' }}>
        <i aria-hidden="true" /><span>{window.label} <small>{formatDurationShort(ahead)}</small></span>
      </span>;
    })}
  </span>;
}

export type HistorySpan = 'day' | 'week' | 'saved';

/** The saved readings of the chosen range. Without a choice it is the shortest range that has two readings. */
export function historyRange(entries: QuotaHistoryEntry[] | undefined, chosen: HistorySpan | null) {
  const { points, primaryLabel, secondaryLabel } = entries ? extractSeries(entries) : { points: [], primaryLabel: 'Primary', secondaryLabel: 'Secondary' };
  const nowMs = Date.now(), since = (days: number) => points.filter(point => point.timeMs >= nowMs - days * 24 * 3600_000 && point.timeMs <= nowMs);
  const day = since(1), week = since(7);
  const span: HistorySpan = chosen ?? (day.length >= 2 ? 'day' : week.length >= 2 ? 'week' : 'saved');
  const older = points.some(p => p.timeMs < nowMs - 7 * 24 * 3600_000) || points.length >= 2 && day.length < 2 && week.length < 2;
  const options: (readonly [HistorySpan, string])[] = [['day', 'Day'], ['week', 'Week'], ...(older ? [['saved', 'Saved'] as const] : [])];
  return { span, options, nowMs, primaryLabel, secondaryLabel, shown: span === 'day' ? day : span === 'week' ? week : points };
}

/** Interactive "Left over time" step-chart rendered from real saved quota history for the selected account. */
export function LeftOverTimeChart({
  profile,
  entries,
  range,
  loading,
  error,
}: {
  profile: ProfileRecord;
  entries: QuotaHistoryEntry[] | undefined;
  range: ReturnType<typeof historyRange>;
  loading: boolean;
  error: boolean;
}) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [frameRef, measured] = useWidth<HTMLDivElement>(340);
  const tip = useTooltip();
  const openDetail = useOpenDetail();
  const dates = useDateFormat();
  const shortDate = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  const { span, shown, nowMs, primaryLabel, secondaryLabel } = range;
  useEffect(() => { tip.hide(); setHoverIndex(null); }, [span]);
  const fromMs = span === 'day' ? nowMs - 24 * 3600_000 : span === 'week' ? nowMs - 7 * 24 * 3600_000 : (shown[0]?.timeMs ?? nowMs - 24 * 3600_000);
  const toMs = span === 'saved' ? Math.max(fromMs + 60_000, shown.at(-1)?.timeMs ?? nowMs) : Math.max(fromMs + 60_000, nowMs);
  const domainMs = Math.max(60_000, toMs - fromMs);

  const width = Math.max(240, measured);
  const height = 208;
  const left = 34, right = 10, top = 12, bottom = 24;
  const xAt = (timeMs: number) => left + ((timeMs - fromMs) / domainMs) * (width - left - right);
  const yAt = (pct: number) => top + ((100 - pct) / 100) * (height - top - bottom);

  const silenceMs = medianSilenceMs(shown);
  const primarySteps = shown.length >= 2 ? stepPath(shown, p => p.primary, xAt, yAt, silenceMs) : { line: '', fills: [] };
  const secondarySteps = shown.length >= 2 ? stepPath(shown, p => p.secondary, xAt, yAt, silenceMs) : { line: '', fills: [] };

  const leftAxisLabel = span === 'day' ? '24h ago' : shortDate(fromMs);
  const rightAxisLabel = span === 'saved' ? shortDate(toMs) : 'Now';

  const renderTooltip = (index: number): ReactNode => {
    const point = shown[index];
    if (!point) return null;
    return <>
      <TipTitle>{dates.format(new Date(point.timeMs))}</TipTitle>
      <TipRow name={point.primaryLabel} value={point.primary !== null ? `${point.primary}%` : 'Not available'} />
      {point.secondary !== null && <TipRow name={point.secondaryLabel} value={`${point.secondary}%`} />}
    </>;
  };

  const inspectPoint = (index: number) => {
    const point = shown[index];
    if (!point) return;
    openDetail({
      label: 'Saved reading',
      title: dates.format(new Date(point.timeMs)),
      content: <dl className="detail-rows">
        <dt>{point.primaryLabel} left</dt><dd>{point.primary !== null ? `${point.primary}%` : 'Not available'}</dd>
        {point.secondary !== null && <><dt>{point.secondaryLabel} left</dt><dd>{point.secondary}%</dd></>}
        <dt>Source</dt><dd>{point.entry.sourceKind === 'test_fixture' ? 'Synthetic test data' : 'Official OpenAI companion'} {point.entry.providerVersion}</dd>
      </dl>,
    });
  };

  const nearestIndex = (clientX: number, rect: DOMRect) => {
    const targetMs = fromMs + ((clientX - rect.left - left) / Math.max(1, width - left - right)) * domainMs;
    return shown.reduce((best, item, index) => Math.abs(item.timeMs - targetMs) < Math.abs(shown[best]!.timeMs - targetMs) ? index : best, 0);
  };

  if (shown.length < 2) return <div className="inspector-chart-none screen">
    {error && !entries ? <span>Not available</span>
      : <span role="status">{loading && !entries ? 'Loading saved readings…' : entries && entries.length > 0 ? 'Not enough readings for this range' : 'No saved quota history yet.'}</span>}
  </div>;
  const hover = hoverIndex === null ? undefined : shown[hoverIndex], last = shown.at(-1)!, second = shown.some(point => point.secondary !== null);
  return <>
    <div
      ref={frameRef}
      className="inspector-chart-frame screen"
      onMouseMove={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        const index = nearestIndex(event.clientX, rect);
        setHoverIndex(index);
        const content = renderTooltip(index);
        if (content) tip.show(content, { x: event.clientX, y: event.clientY });
      }}
      onMouseLeave={() => { setHoverIndex(null); tip.hide(); }}
    >
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${profile.label} quota left over time`}>
        <rect className="trace-low" x={left} y={yAt(10)} width={width - left - right} height={yAt(0) - yAt(10)} />
        {[0, 50, 100].map(v => <g key={v}>
          <line x1={left} x2={width - right} y1={yAt(v)} y2={yAt(v)} className="trace-line" />
          <text x={left - 6} y={yAt(v) + 4} textAnchor="end" className="inspector-chart-axis">{v}%</text>
        </g>)}
        {[.25, .5, .75].map(share => { const x = left + share * (width - left - right); return <line key={share} x1={x} x2={x} y1={top} y2={yAt(0)} className="trace-line" />; })}
        {primarySteps.fills.map((d, index) => <path key={index} d={d} className="trace-fill" />)}
        {secondarySteps.line && <path d={secondarySteps.line} className="trace-second" />}
        {primarySteps.line && <path d={primarySteps.line} className="trace-first" />}
        {last.secondary !== null && <circle cx={xAt(last.timeMs)} cy={yAt(last.secondary)} r={3.5} className="trace-end" data-second />}
        {last.primary !== null && <circle cx={xAt(last.timeMs)} cy={yAt(last.primary)} r={3.5} className="trace-end" />}
        {hover && <>
          <line x1={xAt(hover.timeMs)} x2={xAt(hover.timeMs)} y1={top} y2={height - bottom} className="inspector-chart-crosshair" />
          {hover.primary !== null && <circle cx={xAt(hover.timeMs)} cy={yAt(hover.primary)} r={3.5} className="inspector-chart-dot" />}
        </>}
        <text x={left} y={height - 7} className="inspector-chart-axis">{leftAxisLabel}</text>
        <text x={width - right} y={height - 7} textAnchor="end" className="inspector-chart-axis">{rightAxisLabel}</text>
      </svg>
      <button
        type="button"
        className="inspector-chart-hit"
        aria-label={`Inspect ${primaryLabel}${secondaryLabel ? ` and ${secondaryLabel}` : ''} reading for ${profile.label}`}
        onFocus={event => {
          const last = shown.length - 1;
          setHoverIndex(last);
          const content = renderTooltip(last);
          if (content) tip.show(content, event.currentTarget.getBoundingClientRect());
        }}
        onBlur={() => { setHoverIndex(null); tip.hide(); }}
        onClick={() => inspectPoint(hoverIndex ?? shown.length - 1)}
      />
    </div>
    <p className="inspector-legend"><span><i className="lamp" aria-hidden="true" />{primaryLabel}</span>{second && <span data-other data-tint="0"><i className="lamp" aria-hidden="true" />{secondaryLabel}</span>}</p>
  </>;
}
