import { useState, type ReactNode } from 'react';
import type { ProfileRecord, QuotaHistoryEntry, SavedProfileQuota, SavedQuotaWindow } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { useWidth } from '../local-usage';
import { useDateFormat } from '../time-display';
import { Segmented, TipRow, TipTitle, useTooltip } from '../viz';

const HOUR = 3600;
const PAST_SHARE = 0.42;

/** Axis fraction for hours relative to now: linear over [-24, 0], logarithmic over (0, 168]. */
export function timelineX(hours: number): number {
  if (hours <= 0) return Math.max(0, PAST_SHARE * (1 + hours / 24));
  return PAST_SHARE + (1 - PAST_SHARE) * (Math.log10(1 + hours * 2) / Math.log10(1 + 168 * 2)) * 0.93;
}

export const AXIS_TICKS = [
  [-24, '24h ago'], [0, 'Now'], [1, '1h'], [5, '5h'], [24, '1d'], [72, '3d'], [168, '7d'],
] as const;

export const FUTURE_LINES = [0, 1, 5, 24, 72] as const;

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

/** 24-hour saved quota history + future reset timeline track inside one account row. */
export function RunwayTrack({
  quota,
  history,
  connected,
  nowSec,
  tintSlot,
}: {
  quota: SavedProfileQuota | null | undefined;
  history: QuotaHistoryEntry[] | undefined;
  connected: boolean;
  nowSec: number;
  tintSlot: number;
}) {
  const nowMs = nowSec * 1000;
  const fromMs = nowMs - 24 * 3600_000;
  const { points } = history ? extractSeries(history) : { points: [] };
  const recent = points.filter(point => point.timeMs >= fromMs && point.timeMs <= nowMs);
  const silenceMs = medianSilenceMs(recent);
  const width = 1000;
  const xAt = (timeMs: number) => timelineX((timeMs - nowMs) / 3600_000) * width;
  const yAt = (pct: number) => 6 + (100 - pct) * 0.72;
  const primarySteps = recent.length >= 2 ? stepPath(recent, p => p.primary, xAt, yAt, silenceMs) : { line: '', fills: [] };
  const secondarySteps = recent.length >= 2 ? stepPath(recent, p => p.secondary, xAt, yAt, silenceMs) : { line: '', fills: [] };
  const { primary, secondary } = quotaLimitWindows(quota);

  return <div className="accounts-runway" data-tint={tintSlot}>
    <svg viewBox={`0 0 ${width} 84`} preserveAspectRatio="none" aria-hidden="true">
      {FUTURE_LINES.map(h => {
        const x = timelineX(h) * width;
        return <line key={h} className={h === 0 ? 'accounts-runway-now' : 'accounts-runway-grid'} x1={x} x2={x} y1={0} y2={84} vectorEffect="non-scaling-stroke" />;
      })}
      {primarySteps.fills.map((d, index) => <path key={index} className="accounts-runway-fill" d={d} />)}
      {secondarySteps.line && <path className="accounts-runway-secondary" d={secondarySteps.line} vectorEffect="non-scaling-stroke" />}
      {primarySteps.line && <path className="accounts-runway-primary" d={primarySteps.line} vectorEffect="non-scaling-stroke" />}
    </svg>
    {connected && primary && primary.resetsAtUnix !== null && <ResetMarker window={primary} role="primary" nowSec={nowSec} />}
    {connected && secondary && secondary.resetsAtUnix !== null && <ResetMarker window={secondary} role="secondary" nowSec={nowSec} />}
  </div>;
}

function ResetMarker({ window, role, nowSec }: { window: SavedQuotaWindow; role: 'primary' | 'secondary'; nowSec: number }) {
  if (window.resetsAtUnix === null) return null;
  const hoursAhead = Math.max(0, Math.min(168, (window.resetsAtUnix - nowSec) / HOUR));
  const frac = timelineX(hoursAhead);
  const flip = frac > 0.72;
  return <span
    className={`accounts-reset-pin${role === 'secondary' ? ' secondary' : ''}${flip ? ' flip' : ''}`}
    style={{ left: `${frac * 100}%`, top: role === 'primary' ? '26px' : '58px' }}
  >
    <b>{formatDurationShort(window.resetsAtUnix - nowSec)}</b>
    <span className="accounts-reset-pin-label">{window.label}</span>
  </span>;
}

type SpanMode = 'day' | 'week' | 'saved';

/** Interactive "Left over time" step-chart rendered from real saved quota history for the selected account. */
export function LeftOverTimeChart({
  profile,
  entries,
  tintSlot,
  loading,
  error,
}: {
  profile: ProfileRecord;
  entries: QuotaHistoryEntry[] | undefined;
  tintSlot: number;
  loading: boolean;
  error: boolean;
}) {
  const [chosenSpan, setChosenSpan] = useState<SpanMode | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [frameRef, measured] = useWidth<HTMLDivElement>(340);
  const tip = useTooltip();
  const openDetail = useOpenDetail();
  const dates = useDateFormat();
  const shortDate = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  const { points, primaryLabel, secondaryLabel } = entries ? extractSeries(entries) : { points: [], primaryLabel: 'Primary', secondaryLabel: 'Secondary' };
  const nowMs = Date.now();
  const dayPoints = points.filter(point => point.timeMs >= nowMs - 24 * 3600_000 && point.timeMs <= nowMs);
  const weekPoints = points.filter(point => point.timeMs >= nowMs - 7 * 24 * 3600_000 && point.timeMs <= nowMs);
  const autoSpan: SpanMode = dayPoints.length >= 2 ? 'day' : weekPoints.length >= 2 ? 'week' : 'saved';
  const span = chosenSpan ?? autoSpan;
  const shown = span === 'day' ? dayPoints : span === 'week' ? weekPoints : points;
  const fromMs = span === 'day' ? nowMs - 24 * 3600_000 : span === 'week' ? nowMs - 7 * 24 * 3600_000 : (shown[0]?.timeMs ?? nowMs - 24 * 3600_000);
  const toMs = span === 'saved' ? Math.max(fromMs + 60_000, shown.at(-1)?.timeMs ?? nowMs) : Math.max(fromMs + 60_000, nowMs);
  const domainMs = Math.max(60_000, toMs - fromMs);

  const width = Math.max(240, measured);
  const height = 148;
  const left = 26, right = 6, top = 8, bottom = 24;
  const xAt = (timeMs: number) => left + ((timeMs - fromMs) / domainMs) * (width - left - right);
  const yAt = (pct: number) => top + ((100 - pct) / 100) * (height - top - bottom);

  const silenceMs = medianSilenceMs(shown);
  const primarySteps = shown.length >= 2 ? stepPath(shown, p => p.primary, xAt, yAt, silenceMs) : { line: '', fills: [] };
  const secondarySteps = shown.length >= 2 ? stepPath(shown, p => p.secondary, xAt, yAt, silenceMs) : { line: '', fills: [] };

  const leftAxisLabel = span === 'day' ? '24h ago' : shortDate(fromMs);
  const rightAxisLabel = span === 'saved' && shown.length > 0 ? shortDate(toMs) : profile.connectionState === 'connected' ? 'Now' : (formatRelativeObserved(entries?.[0]?.observedAtUtc, nowMs) ?? 'Not connected');

  const spanOptions: readonly (readonly [SpanMode, string])[] = points.some(p => p.timeMs < nowMs - 7 * 24 * 3600_000) || (points.length >= 2 && dayPoints.length < 2 && weekPoints.length < 2)
    ? [['day', 'Day'], ['week', 'Week'], ['saved', 'Saved']]
    : [['day', 'Day'], ['week', 'Week']];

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

  return <section className="inspector-section inspector-history-chart" data-tint={tintSlot}>
    <div className="inspector-section-head">
      <h3>Left over time</h3>
      <Segmented label="History range" value={span} options={spanOptions} onChange={next => { tip.hide(); setHoverIndex(null); setChosenSpan(next); }} />
    </div>
    {loading && !entries ? <p className="accounts-muted" role="status">Loading saved readings…</p>
      : error && !entries ? <p className="accounts-muted">Not available</p>
      : shown.length < 2 ? <p className="accounts-muted">{entries && entries.length > 0 ? 'Need at least two readings in this range.' : 'No saved quota history yet.'}</p>
      : <div
        ref={frameRef}
        className="inspector-chart-frame"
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
          {[0, 50, 100].map(v => <g key={v}>
            <line x1={left} x2={width - right} y1={yAt(v)} y2={yAt(v)} className="inspector-chart-grid" />
            <text x={left - 6} y={yAt(v) + 4} textAnchor="end" className="inspector-chart-axis">{v}</text>
          </g>)}
          <line x1={left} x2={width - right} y1={yAt(10)} y2={yAt(10)} className="inspector-chart-low" />
          {primarySteps.fills.map((d, index) => <path key={index} d={d} className="inspector-chart-fill" />)}
          {secondarySteps.line && <path d={secondarySteps.line} className="inspector-chart-secondary" />}
          {primarySteps.line && <path d={primarySteps.line} className="inspector-chart-primary" />}
          {hoverIndex !== null && shown[hoverIndex] && <>
            <line x1={xAt(shown[hoverIndex]!.timeMs)} x2={xAt(shown[hoverIndex]!.timeMs)} y1={top} y2={height - bottom} className="inspector-chart-crosshair" />
            {shown[hoverIndex]!.primary !== null && <circle cx={xAt(shown[hoverIndex]!.timeMs)} cy={yAt(shown[hoverIndex]!.primary!)} r={3.5} className="inspector-chart-dot" />}
          </>}
          <text x={left} y={height - 5} className="inspector-chart-axis">{leftAxisLabel}</text>
          <text x={width - right} y={height - 5} textAnchor="end" className="inspector-chart-axis">{rightAxisLabel}</text>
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
      </div>}
  </section>;
}
