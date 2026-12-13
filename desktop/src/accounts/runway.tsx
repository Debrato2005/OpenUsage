import { useId, useMemo, useState } from 'react';
import type { ProfileRecord, QuotaHistoryEntry, SavedProfileQuota, SavedQuotaWindow } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { useWidth } from '../local-usage';
import { useDateFormat } from '../time-display';
import { Segmented } from '../viz';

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

/** The headline, bars and history must all refer to the same reported limit. */
export function quotaLimitWindows(quota: SavedProfileQuota | null | undefined) {
  let limit: SavedProfileQuota['limits'][number] | undefined;
  let lowest: SavedQuotaWindow | null = null;
  let next: { label: string; at: number } | null = null;
  for (const item of quota?.limits ?? []) {
    for (const window of [item.primary, item.secondary]) {
      if (!window) continue;
      const at = window.resetsAtUnix;
      if (at !== null && window.resetState !== 'unconfirmed' && (!next || at < next.at)) {
        next = { label: window.label, at };
      }
      if (!lowest || window.derivedRemainingPercent < lowest.derivedRemainingPercent) {
        lowest = window;
        limit = item;
      }
    }
  }
  return { limit, lowest, primary: limit?.primary ?? null, secondary: limit?.secondary ?? null, next };
}

export function usablePercent(quota: SavedProfileQuota | null | undefined): number | null {
  return quotaLimitWindows(quota).lowest?.derivedRemainingPercent ?? null;
}

/** Mirror the native ten-minute ceiling. Never upgrade a stale or session-unknown reading. */
export function quotaFreshness(quota: SavedProfileQuota, nowMs: number): SavedProfileQuota['freshness'] {
  if (quota.freshness !== 'fresh') return quota.freshness;
  const age = nowMs - Date.parse(quota.observedAtUtc);
  if (!Number.isFinite(age) || age < 0) return 'unknown';
  return age >= 600_000 ? 'stale' : 'fresh';
}

export function resetLabel(window: SavedQuotaWindow, nowSec: number): string {
  if (window.resetState === 'unconfirmed') return 'Unconfirmed';
  if (window.resetState === 'due') return 'Reset due';
  if (window.resetsAtUnix === null) return 'Unknown';
  return formatDurationShort(window.resetsAtUnix - nowSec);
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
  if (!Number.isFinite(atMs) || atMs > nowMs) return null;
  const mins = Math.max(0, Math.floor((nowMs - atMs) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / (24 * 60))}d ago`;
}

export function formatDurationShort(seconds: number): string {
  if (seconds <= 0) return 'Reset due';
  const totalMinutes = Math.max(1, Math.ceil(seconds / 60));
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
  gapBefore: boolean;
};

function extractSeries(entries: QuotaHistoryEntry[] | undefined, quota: SavedProfileQuota | null | undefined) {
  const sorted = [...(entries ?? [])].sort((a, b) => Date.parse(a.observedAtUtc) - Date.parse(b.observedAtUtc));
  const reference = quota ?? sorted.at(-1);
  const limit = quota ? quotaLimitWindows(quota).limit : reference?.limits.find(item => item.primary || item.secondary);
  const points: HistorySeriesPoint[] = [];
  let gapBefore = false;
  if (reference && limit) {
    for (const entry of sorted) {
      const timeMs = Date.parse(entry.observedAtUtc);
      const reading = entry.limits.find(item => item.limitId === limit.limitId);
      if (!Number.isFinite(timeMs) || entry.profileId !== reference.profileId || entry.bindingId !== reference.bindingId
        || entry.sourceKind !== reference.sourceKind || entry.providerVersion !== reference.providerVersion || !reading) {
        gapBefore = true;
        continue;
      }
      const value = (role: 'primary' | 'secondary') => {
        const duration = limit[role]?.windowDurationMins;
        const sample = reading[role];
        return duration != null && sample?.windowDurationMins === duration ? sample.derivedRemainingPercent : null;
      };
      const primary = value('primary'), secondary = value('secondary');
      if (primary === null && secondary === null) { gapBefore = true; continue; }
      points.push({ timeMs, entry, primary, secondary, gapBefore });
      gapBefore = false;
    }
  }
  return { points, primaryLabel: limit?.primary?.label, secondaryLabel: limit?.secondary?.label };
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
    if (point.gapBefore || lastTime === null || point.timeMs - lastTime > silenceMs) {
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
  const { points } = useMemo(() => extractSeries(history, quota), [history, quota]);
  const recent = points.filter(point => point.timeMs >= fromMs && point.timeMs <= nowMs);
  const silenceMs = medianSilenceMs(recent);
  const width = 1000;
  const xAt = (timeMs: number) => timelineX((timeMs - nowMs) / 3600_000) * width;
  const yAt = (pct: number) => 6 + (100 - pct) * 0.72;
  const primarySteps = recent.length >= 2 ? stepPath(recent, p => p.primary, xAt, yAt, silenceMs) : { line: '', fills: [] };
  const secondarySteps = recent.length >= 2 ? stepPath(recent, p => p.secondary, xAt, yAt, silenceMs) : { line: '', fills: [] };
  const { primary, secondary } = quotaLimitWindows(quota);

  const observed = Date.parse(quota?.observedAtUtc ?? '');
  return <span className="accounts-runway" data-tint={tintSlot} aria-hidden="true">
    <svg viewBox={`0 0 ${width} 84`} preserveAspectRatio="none">
      {FUTURE_LINES.map(h => {
        const x = timelineX(h) * width;
        return <line key={h} className={h === 0 ? 'accounts-runway-now' : 'accounts-runway-grid'} x1={x} x2={x} y1={0} y2={84} vectorEffect="non-scaling-stroke" />;
      })}
      {primarySteps.fills.map((d, index) => <path key={index} className="accounts-runway-fill" d={d} />)}
      {secondarySteps.line && <path className="accounts-runway-secondary" d={secondarySteps.line} vectorEffect="non-scaling-stroke" />}
      {primarySteps.line && <path className="accounts-runway-primary" d={primarySteps.line} vectorEffect="non-scaling-stroke" />}
    </svg>
    {[primary, secondary].map((window, index) => {
      if (!window) return null;
      const reset = window.resetsAtUnix;
      const validReset = connected && reset !== null && reset > nowSec && reset <= nowSec + 168 * HOUR
        && window.resetState !== 'unconfirmed' && window.resetState !== 'due';
      return <span key={index} data-role={index === 0 ? 'primary' : 'secondary'}>
        {observed >= fromMs && observed <= nowMs && <i className="accounts-runway-point" style={{
          left: `${xAt(observed) / width * 100}%`, top: `${yAt(window.derivedRemainingPercent) / 84 * 100}%`,
        }} />}
        {validReset && <i className="accounts-reset-pin" style={{ left: `${timelineX((reset - nowSec) / HOUR) * 100}%` }} />}
      </span>;
    })}
  </span>;
}

type SpanMode = 'day' | 'week' | 'saved';

/** Interactive "Left over time" step-chart rendered from real saved quota history for the selected account. */
export function LeftOverTimeChart({
  profile,
  quota,
  entries,
  tintSlot,
  loading,
  error,
}: {
  profile: ProfileRecord;
  quota: SavedProfileQuota | null | undefined;
  entries: QuotaHistoryEntry[] | undefined;
  tintSlot: number;
  loading: boolean;
  error: boolean;
}) {
  const [chosenSpan, setChosenSpan] = useState<SpanMode | null>(null);
  const [readingId, setReadingId] = useState<string | null>(null);
  const [frameRef, measured] = useWidth<HTMLDivElement>(340);
  const openDetail = useOpenDetail();
  const keyId = useId();
  const dates = useDateFormat();
  const day = useDateFormat({ year: undefined, hour: undefined, minute: undefined, timeZoneName: undefined });
  const { points, primaryLabel, secondaryLabel } = useMemo(() => extractSeries(entries, quota), [entries, quota]);
  const nowMs = Date.now();
  const dayPoints = points.filter(point => point.timeMs >= nowMs - 24 * 3600_000 && point.timeMs <= nowMs);
  const weekPoints = points.filter(point => point.timeMs >= nowMs - 7 * 24 * 3600_000 && point.timeMs <= nowMs);
  const extent = (points.at(-1)?.timeMs ?? 0) - (points[0]?.timeMs ?? 0);
  const autoSpan: SpanMode = extent < 6 * 3600_000 ? 'saved' : dayPoints.length >= 2 ? 'day' : weekPoints.length >= 2 ? 'week' : 'saved';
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

  const time = useDateFormat({ year: undefined, month: undefined, day: undefined, timeZoneName: undefined });
  const label = span === 'saved' && day.format(fromMs) === day.format(toMs) ? time : day;
  const leftAxisLabel = span === 'day' ? '24h ago' : label.format(fromMs);
  const rightAxisLabel = span === 'saved' ? label.format(toMs) : 'Now';
  const selected = shown.findIndex(point => point.entry.collectionRunId === readingId);
  const index = selected < 0 ? shown.length - 1 : selected;
  const current = shown[index];

  const spanOptions = [['day', 'Day'], ['week', 'Week'], ['saved', 'Saved']] as const;

  const inspectPoint = (index: number) => {
    const point = shown[index];
    if (!point) return;
    setReadingId(point.entry.collectionRunId);
    openDetail({
      label: 'Saved reading',
      title: dates.format(new Date(point.timeMs)),
      content: <dl className="detail-rows">
        {primaryLabel && <><dt>{primaryLabel} left</dt><dd>{point.primary !== null ? `${point.primary}%` : 'Not available'}</dd></>}
        {secondaryLabel && <><dt>{secondaryLabel} left</dt><dd>{point.secondary !== null ? `${point.secondary}%` : 'Not available'}</dd></>}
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
      <Segmented label="History range" value={span} options={spanOptions} onChange={next => { setReadingId(null); setChosenSpan(next); }} />
    </div>
    {loading && !entries ? <p className="accounts-muted" role="status">Loading saved readings…</p>
      : error && !entries ? <p className="accounts-muted">Not available</p>
      : !current || shown.length < 2 ? <p className="accounts-muted">{entries && entries.length > 0 ? 'Need two matching readings in this range.' : 'No saved quota history yet.'}</p>
      : <>
      <div className="inspector-chart-key" id={keyId}>
        {primaryLabel && <span><i aria-hidden="true" />{primaryLabel} <b>{current.primary === null ? 'Not available' : `${current.primary}%`}</b></span>}
        {secondaryLabel && <span><i aria-hidden="true" className="secondary" />{secondaryLabel} <b>{current.secondary === null ? 'Not available' : `${current.secondary}%`}</b></span>}
      </div>
      <div ref={frameRef} className="inspector-chart-frame"
        onMouseMove={event => setReadingId(shown[nearestIndex(event.clientX, event.currentTarget.getBoundingClientRect())]!.entry.collectionRunId)}
        onMouseLeave={event => { if (!event.currentTarget.contains(document.activeElement) && !document.querySelector('[data-detail-panel][open]')) setReadingId(null); }}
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
          {shown.map(point => <g key={point.entry.collectionRunId}>
            {point.primary !== null && <circle cx={xAt(point.timeMs)} cy={yAt(point.primary)} r={2.25} className="inspector-chart-dot" />}
            {point.secondary !== null && <circle cx={xAt(point.timeMs)} cy={yAt(point.secondary)} r={2.25} className="inspector-chart-dot secondary" />}
          </g>)}
          <line x1={xAt(current.timeMs)} x2={xAt(current.timeMs)} y1={top} y2={height - bottom} className="inspector-chart-crosshair" />
          {current.primary !== null && <circle cx={xAt(current.timeMs)} cy={yAt(current.primary)} r={4} className="inspector-chart-dot" />}
          {current.secondary !== null && <circle cx={xAt(current.timeMs)} cy={yAt(current.secondary)} r={4} className="inspector-chart-dot secondary" />}
          <text x={left} y={height - 5} className="inspector-chart-axis">{leftAxisLabel}</text>
          <text x={width - right} y={height - 5} textAnchor="end" className="inspector-chart-axis">{rightAxisLabel}</text>
        </svg>
        <button
          type="button"
          className="inspector-chart-hit"
          aria-label={`Inspect saved reading for ${profile.label} · ${dates.format(current.timeMs)}`}
          aria-keyshortcuts="ArrowLeft ArrowRight Home End"
          aria-describedby={keyId}
          aria-haspopup="dialog"
          onKeyDown={event => {
            let next = index;
            if (event.key === 'ArrowLeft') next = Math.max(0, index - 1);
            else if (event.key === 'ArrowRight') next = Math.min(shown.length - 1, index + 1);
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = shown.length - 1;
            else return;
            event.preventDefault();
            setReadingId(shown[next]!.entry.collectionRunId);
          }}
          onClick={event => inspectPoint(event.detail ? nearestIndex(event.clientX, event.currentTarget.getBoundingClientRect()) : index)}
        />
      </div>
      <div className="inspector-chart-cursor">
        <time dateTime={current.entry.observedAtUtc}>{dates.format(current.timeMs)}</time>
        <span className="inspector-chart-nav">
          <button type="button" aria-label="Previous reading" aria-disabled={index === 0}
            onClick={() => setReadingId(shown[Math.max(0, index - 1)]!.entry.collectionRunId)}>←</button>
          <button type="button" aria-label="Inspect saved reading" onClick={() => inspectPoint(index)}>Inspect</button>
          <button type="button" aria-label="Next reading" aria-disabled={index === shown.length - 1}
            onClick={() => setReadingId(shown[Math.min(shown.length - 1, index + 1)]!.entry.collectionRunId)}>→</button>
        </span>
      </div>
    </>}
  </section>;
}
