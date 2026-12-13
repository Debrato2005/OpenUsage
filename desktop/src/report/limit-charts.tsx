import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { invoke, type ProfileRecord, type QuotaHistoryEntry, type SavedProfileQuota } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { useWidth } from '../local-usage';
import { ResetCountdown } from '../reset-countdown';
import { useDateFormat } from '../time-display';
import { TipRow, TipTitle, usePin, useTooltip } from '../viz';
import { Evidence } from '../workbench/comparison';
import type { Report, Sample } from '../workbench/contract';
import { unavailable, type SavedLimit } from '../workbench/limits';
import { minute, nameOf, useLimitTimes } from '../workbench/use-capacity';
import './limit-charts.css';

type Point = { at: number; remaining: number; sample?: Sample; source?: string; used?: number };
type Series = { key: string; name: string; label: string; points: Map<number, Point> };
const stamp = (limit: string, role: string, length: number | null) => JSON.stringify([limit, role, length]);

/** Reset times and percentages use independent encodings. No double-scaled bars. */
export function ResetTrack({ limits, now }: { limits: SavedLimit[]; now: number }) {
  const { pin, toggle } = usePin();
  const { when } = useLimitTimes();
  const sorted = [...limits].sort((a, b) => (a.window.resetsAtUnix ?? Infinity) - (b.window.resetsAtUnix ?? Infinity));
  if (!sorted.length) return null;
  return <section className="schedule-list" aria-label="Next resets" data-reset-track>
    <h3>Next resets</h3>
    <ol>{sorted.map(row => {
      const { window, profile, key } = row;
      const left = window.derivedRemainingPercent, reset = window.resetsAtUnix;
      const status = unavailable(row, now);
      return <li key={key}><button type="button" data-reset-row={key} data-attention={left <= 10 ? 'low' : undefined}
        aria-pressed={pin === key} onClick={() => toggle(key)}>
        <span><bdi>{profile.label}</bdi> {window.label}</span><b>{left}%</b>
        <small>{status ?? (reset === null ? 'Reset unknown' : <ResetCountdown phrase resetsAtUnix={reset} />)}</small>
        {reset !== null && <time dateTime={new Date(reset * 1000).toISOString()}>{when(reset * 1000, now * 1000)}</time>}
      </button></li>;
    })}</ol>
  </section>;
}

const pages = 6;
async function loadHistory(id: string, binding: string | null, active: () => boolean) {
  const entries: QuotaHistoryEntry[] = [];
  const seen = new Set<string>();
  let before: string | null = null;
  for (let page = 0; page < pages; page++) {
    const read: Awaited<ReturnType<typeof invoke<'load_profile_quota_history'>>> =
      await invoke('load_profile_quota_history', { profileId: id, beforeRunId: before });
    if (!active()) return null;
    if (read.profileId !== id) throw new Error('Wrong profile');
    for (const entry of read.entries) {
      binding ??= entry.bindingId;
      if (entry.profileId !== id || entry.bindingId !== binding) throw new Error('Unmatched history');
      entries.push(entry);
    }
    before = read.nextBeforeRunId;
    if (!before) break;
    if (seen.has(before)) throw new Error('Repeated cursor');
    seen.add(before);
  }
  return { entries, partial: before !== null };
}

function historical(entries: QuotaHistoryEntry[]) {
  const names = new Map<string, Series>();
  for (const e of entries) for (const limit of e.limits) for (const role of ['primary', 'secondary'] as const) {
    const value = limit[role];
    if (!value) continue;
    const key = stamp(limit.limitId, role, value.windowDurationMins);
    const series = names.get(key) ?? { key, name: limit.limitName ?? limit.limitId, label: value.label, points: new Map<number, Point>() };
    const at = Date.parse(e.observedAtUtc);
    series.points.set(at, { at, remaining: value.derivedRemainingPercent, used: value.usedPercent, source: e.providerVersion });
    names.set(key, series);
  }
  return [...names.values()];
}

/** Use the already accepted workbench timeline until the user asks for the
 * separately paginated provider history. Never mix revisions or manufacture a gap. */
function measured(report: Report | undefined) {
  return report?.windows.flatMap(({ changes, window }) => {
    const points = new Map<number, Point>();
    changes.forEach(sample => points.set(sample.at, { at: sample.at, remaining: sample.remaining, sample }));
    return points.size ? [{ key: stamp(window.limitId, window.role, window.minutes), name: window.limitId, label: nameOf(window.minutes), points }] : [];
  }) ?? [];
}

function timeline(series: Series[]) {
  const times = [...new Set(series.flatMap(s => [...s.points.keys()]))].sort((a, b) => a - b);
  const gaps = times.slice(1).map((t, i) => t - times[i]!).sort((a, b) => a - b);
  const silence = Math.max(30 * minute, (gaps[Math.floor(gaps.length / 2)] ?? 0) * 4);
  const traces = series.map(s => {
    const samples = times.map(t => s.points.get(t));
    const gaps = samples.map((p, i) => {
      const prev = samples[i - 1];
      if (!p || !prev) return true;
      if (!p.sample || !prev.sample) return p.at - prev.at > silence;
      return !p.sample.eligible || !prev.sample.eligible || p.at - prev.at >= 10 * minute ||
        p.sample.generation !== prev.sample.generation || p.sample.confirmedReset || p.remaining > prev.remaining;
    });
    return { ...s, samples, gaps };
  });
  return { times, traces };
}

type Trace = ReturnType<typeof timeline>['traces'][number];
function movement(trace: Trace, index: number, when: ReturnType<typeof useLimitTimes>['when']) {
  const current = trace.samples[index];
  if (!current) return 'Not available';
  if (current.sample?.confirmedReset) return 'Reset confirmed';
  if (current.sample && !current.sample.eligible) return 'Unconfirmed';
  if (index === 0 || trace.gaps[index]) return index ? 'After a gap' : 'First reading';
  const prev = trace.samples[index - 1]!;
  const change = current.remaining - prev.remaining;
  const delta = change === 0 ? 'Unchanged' : (change < 0 ? 'Down ' : 'Up ') + Math.abs(change) + (Math.abs(change) === 1 ? ' point' : ' points');
  return delta + ' since ' + when(prev.at, current.at);
}

function Chart({ series, profile, quota }: { series: Series[]; profile: ProfileRecord; quota: SavedProfileQuota | null }) {
  const { when, calendar } = useLimitTimes();
  const { times, traces } = useMemo(() => timeline(series), [series]);
  const [frame, width] = useWidth<HTMLDivElement>(540);
  const [cursor, move] = useState<number | null>(null);
  const plot = useRef<HTMLButtonElement>(null);
  const open = useOpenDetail(), tip = useTooltip(), dates = useDateFormat();
  const index = cursor === null ? times.length - 1 : Math.min(cursor, times.length - 1);
  const from = times[0]!, end = times.at(-1)!, at = times[index]!;
  const left = 39, right = 10, top = 12;
  const h = Math.min(160, Math.max(90, width * .17));
  const x = (t: number) => left + (t - from) / Math.max(1, end - from) * (width - left - right);
  const y = (n: number) => top + (100 - n) / 100 * h;
  const path = (t: Trace) => t.samples.map((p, i) => !p ? '' : t.gaps[i] ? `M${x(p.at)} ${y(p.remaining)}` : `H${x(p.at)}V${y(p.remaining)}`).join('');
  const pointAt = (clientX: number) => {
    const box = plot.current!.getBoundingClientRect();
    const t = from + (clientX - box.left - left) / (box.width - left - right) * (end - from);
    return times.reduce((best, p, i) => Math.abs(p - t) < Math.abs(times[best]! - t) ? i : best, 0);
  };
  const inspect = (i: number) => {
    const time = times[i]!;
    open({ label: 'Saved reading', title: dates.format(new Date(time)), content: <>
      <dl className="detail-rows"><dt>Account</dt><dd>{profile.label}</dd>
        {traces.map(t => {
          const p = t.samples[i];
          return <span className="detail-row-pair" key={t.key}><dt>{t.name} · {t.label} left</dt>
            <dd>{p ? p.remaining + '%' + (p.used === undefined ? '' : `, derived from ${p.used}% used`) : 'Not available'}</dd></span>;
        })}
      </dl>
      {traces.map(t => {
        const p = t.samples[i];
        return quota && p?.sample && <section key={t.key}><h3>{t.label}</h3><Evidence quota={quota} sample={p.sample} /></section>;
      })}
      {traces[0]?.samples[i]?.source && <p>Saved provider reading · Codex {traces[0].samples[i]!.source}</p>}
    </> });
  };
  const choose = (i: number) => {
    move(i);
    const box = plot.current!.getBoundingClientRect();
    tip.show(<><TipTitle>{dates.format(new Date(times[i]!))}</TipTitle>{traces.map(t => {
      const sample = t.samples[i];
      return <TipRow key={t.key} name={t.label + ' left'} value={sample ? sample.remaining + '%' : 'Not available'} />;
    })}</>, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };
  return <>
    <div className="observed-position">
      <button type="button" disabled={!index} aria-label="Previous reading" onClick={() => move(index - 1)}>←</button>
      <button type="button" aria-haspopup="dialog" onClick={() => inspect(index)}>{calendar.format(at)} ↗</button>
      <button type="button" disabled={index === times.length - 1} aria-label="Next reading" onClick={() => move(index + 1)}>→</button>
      <button type="button" disabled={cursor === null} onClick={() => move(null)}>Latest</button>
    </div>
    <div className="observed-lines" ref={frame}>
      {traces.map(t => {
        const current = t.samples[index];
        return <div className="observed-line" key={t.key}>
          <div className="observed-label">
            <span>{t.label}{traces.some(other => other.key !== t.key && other.label === t.label) && ' · ' + t.name}</span>
            <strong>{current ? current.remaining + '%' : '—'}</strong>
            <small>{movement(t, index, when)}</small>
          </div>
          <svg role="img" aria-label={`${t.label} percent left for ${profile.label}`} viewBox={`0 0 ${width} ${h + 2 * top}`}>
            {[0, 50, 100].map(value => <g key={value}>
              <text x={left - 8} textAnchor="end" y={y(value) + 4}>{value}%</text>
              <line x1={left} x2={width - right} y1={y(value)} y2={y(value)} />
            </g>)}
            <path className="quota-lines-path" d={path(t)} />
            {t.samples.map((p, i) => p && (p.sample?.confirmedReset || (t.gaps[i] && (i === times.length - 1 || t.gaps[i + 1]))) &&
              <circle key={p.at} cx={x(p.at)} cy={y(p.remaining)} r="3" />)}
            <line className="observed-cursor" x1={x(at)} x2={x(at)} y1={y(100)} y2={y(0)} />
            {current && <circle className="observed-point" cx={x(at)} cy={y(current.remaining)} r="5" />}
          </svg>
        </div>;
      })}
      <button type="button" className="quota-lines-hit" ref={plot} aria-label={`Saved readings of ${profile.label}. Use the arrow keys.`}
        aria-haspopup="dialog" onMouseMove={e => { tip.hide(); move(pointAt(e.clientX)); }} onMouseLeave={() => tip.hide()}
        onClick={e => { tip.hide(); inspect(e.detail ? pointAt(e.clientX) : index); }} onBlur={() => tip.hide()}
        onKeyDown={e => {
          const i = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: times.length - 1 }[e.key];
          if (i !== undefined) { e.preventDefault(); choose(Math.min(times.length - 1, Math.max(i, 0))); }
        }} />
    </div>
    <div className="observed-axis"><span>{calendar.format(from)}</span><span>{when(end, from)}</span></div>
    <span role="status" className="sr-only">{calendar.format(at)} {traces.map(t =>
      t.label + ' left: ' + (t.samples[index]?.remaining == null ? 'Not available' : t.samples[index]!.remaining + '%')).join(', ')}</span>
    <div className="sr-only"><table><caption>Percent left, {profile.label}</caption>
      <thead><tr><th scope="col">Reading</th>{traces.map(t => <th key={t.key} scope="col">{t.label}</th>)}</tr></thead>
      <tbody>{times.map((time, i) => <tr key={time}><th scope="row">{dates.format(new Date(time))}</th>
        {traces.map(t => <td key={t.key}>{t.samples[i]?.remaining ?? 'Not available'}</td>)}</tr>)}</tbody>
    </table></div>
  </>;
}

export function QuotaLines({ profiles, profile, quota, revision, active, report, choose }: {
  profiles: ProfileRecord[]; profile: ProfileRecord; quota: SavedProfileQuota | null; revision: number; active: boolean;
  report: Report | undefined; choose: (id: string) => void;
}) {
  const { calendar } = useLimitTimes();
  const id = profile.id, binding = quota?.bindingId ?? null;
  const [asked, ask] = useState(0);
  const [loaded, set] = useState<Awaited<ReturnType<typeof loadHistory>>>();
  const heading = useId();
  useEffect(() => {
    if (!active || !asked) return;
    let current = true;
    set(undefined);
    void loadHistory(id, binding, () => current).then(data => { if (current) set(data); }, () => { if (current) set(null); });
    return () => { current = false; };
  }, [asked, active, id, revision, binding]);
  const series = useMemo(() => loaded ? historical(loaded.entries) : measured(report), [loaded, report]);
  const partial = loaded?.partial ?? report?.truncated;
  return <section className="measured-limits" data-quota-lines={id} aria-labelledby={heading}>
    <div className="measured-header">
      <h2 id={heading}>Remaining over time</h2>
      {profiles.length > 1 && <select aria-label="History account" value={id} onChange={e => choose(e.target.value)}>
        {profiles.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
      </select>}
    </div>
    {series.length ? <Chart key={id + ':' + !!loaded} series={series} profile={profile} quota={quota} />
      : !loaded && quota?.limits.length ? <div className="observed-current">
        <p>Saved {calendar.format(Date.parse(quota.observedAtUtc))}</p>
        {quota.limits.flatMap(limit => [limit.primary, limit.secondary].map((value, i) => value &&
          <div key={limit.limitId + i}><strong>{value.derivedRemainingPercent}%</strong> {value.label} left</div>))}
      </div> : <p className="overview-meta" role="status">{asked && loaded === undefined ? 'Loading…' : 'No saved observations'}</p>}
    <div className="measured-actions">
      {!asked || loaded === null ? <button type="button" data-quota-lines-load onClick={() => { ask(n => n + 1); set(undefined); }}>
        {loaded === null ? 'Retry history' : 'Show history'}
      </button> : loaded === undefined ? <span>Loading history…</span> : <button type="button" onClick={() => { ask(0); set(undefined); }}>Recent observations</button>}
      {loaded === null && <span role="status">Saved history unavailable</span>}
      {partial && <span>Partial history</span>}
    </div>
  </section>;
}
