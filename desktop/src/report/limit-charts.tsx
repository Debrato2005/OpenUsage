import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type ProfileRecord, type QuotaHistoryEntry, type SavedProfileQuota } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { useWidth } from '../local-usage';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { ResetCountdown } from '../reset-countdown';
import { useDateFormat } from '../time-display';
import { Segmented, TipRow, TipTitle, relates, step, useHighlight, usePin, useTall, useTooltip } from '../viz';
import { windowKey, windowsOf } from './flow-map';
import './charts.css';
import './explore.css';

type Quotas = Record<string, SavedProfileQuota | null | undefined>;
const HOUR = 3600;
const marks = [[0, 'Now'], [HOUR, '1h'], [5 * HOUR, '5h'], [24 * HOUR, '1d'], [3 * 24 * HOUR, '3d'], [7 * 24 * HOUR, '7d']] as const;
// A square-root scale: the next hours get room, and a week still fits.
const place = (seconds: number) => Math.sqrt(Math.min(1, Math.max(0, seconds / (7.5 * 24 * HOUR)))) * 100;

/** What comes back, and when. Each bar runs from now to the reported reset, and its fill is what is left. */
export function ResetTrack({ profiles, quotas, tool }: { profiles: ProfileRecord[]; quotas: Quotas; tool: LocalLogTool | null }) {
  const { focus, setFocus } = useHighlight();
  const { pin, toggle } = usePin();
  const tip = useTooltip();
  const dates = useDateFormat();
  const heading = useId();
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now() / 1000), 30_000); return () => window.clearInterval(timer); }, []);
  const rows = profiles.flatMap(profile => windowsOf(quotas[profile.id]).map(({ limit, name, window }) => ({ profile, name, window, key: windowKey(tool, profile.id, limit, window.label), reset: window.resetsAtUnix })))
    .sort((a, b) => (a.reset ?? Infinity) - (b.reset ?? Infinity));
  if (rows.length === 0) return null;
  return <section className="explore-card reset-track" aria-labelledby={heading} data-reset-track>
    <div className="charts-chart-head"><h2 id={heading}>Next resets</h2></div>
    <div className="reset-track-axis" aria-hidden="true">{marks.map(([at, text]) => <span key={text} style={{ left: `${place(at)}%` }}>{text}</span>)}</div>
    <ul>{rows.map((row, index) => { const left = row.window.derivedRemainingPercent, ahead = row.reset === null ? null : row.reset - now, clear = () => { setFocus(null); tip.hide(); };
      const content = <><TipTitle><bdi>{row.profile.label}</bdi></TipTitle><TipRow name="Limit" value={<bdi>{row.name}</bdi>} /><TipRow name="Window" value={row.window.label} /><TipRow name="Left" value={`${left}%`} /><TipRow name="Resets" value={row.reset === null ? 'Not available' : dates.format(new Date(row.reset * 1000))} /></>;
      return <li key={`${row.key}:${index}`}><button type="button" className="reset-track-row viz-dimmable" data-attention={left <= 10 ? 'low' : left <= 25 ? 'warn' : undefined} data-dim={relates(focus, row.key, tool) ? undefined : ''} aria-pressed={pin === row.key} data-reset-row={row.key} onClick={() => toggle(row.key)}
        onMouseMove={event => { setFocus(row.key); tip.show(content, { x: event.clientX, y: event.clientY }); }} onMouseLeave={clear} onFocus={event => { setFocus(row.key); tip.show(content, event.currentTarget.getBoundingClientRect()); }} onBlur={clear}>
        <span className="reset-track-name"><b><bdi>{row.profile.label}</bdi></b> {row.window.label}</span><span className="reset-track-left">{left}%</span>
        <span className="reset-track-when">{ahead === null ? 'Not available' : <ResetCountdown phrase resetsAtUnix={row.reset} />}</span>
        {ahead !== null && <span className="reset-track-bar" style={{ width: `${Math.max(1.5, place(ahead))}%` }} aria-hidden="true"><i style={{ width: `${left}%` }} /></span>}
      </button></li>; })}</ul>
  </section>;
}

const PAGES = 6;
/** What was left over time. Every step is a saved reading, and the line claims nothing between two readings. */
export function QuotaLines({ profiles, revision, active, tool, autoLoad = false }: { profiles: ProfileRecord[]; revision: number; active: boolean; tool: LocalLogTool | null; autoLoad?: boolean }) {
  // Saved history loads only on request (opening History or pressing Show history).
  const [asked, setAsked] = useState(autoLoad);
  const [chosen, setChosen] = useState<string | null>(null);
  const profile = profiles.find(p => p.id === chosen) ?? profiles[0];
  const [pages, setPages] = useState<{ id: string; entries: QuotaHistoryEntry[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [frame, measured] = useWidth<HTMLDivElement>(560);
  const [hover, setHover] = useState<number | null>(null);
  const tip = useTooltip();
  const open = useOpenDetail();
  const dates = useDateFormat();
  const heading = useId();
  const plotRef = useRef<HTMLButtonElement>(null);
  const id = profile?.id;
  useEffect(() => {
    if (!active || !asked || !id) return;
    let current = true;
    const load = async () => {
      const entries: QuotaHistoryEntry[] = [];
      let before: string | null = null;
      for (let page = 0; page < PAGES; page++) {
        const read: Awaited<ReturnType<typeof invoke<'load_profile_quota_history'>>> = await invoke('load_profile_quota_history', { profileId: id, beforeRunId: before });
        entries.push(...read.entries);
        before = read.nextBeforeRunId;
        if (!current || !before) break;
      }
      if (current) { setPages({ id, entries: entries.reverse() }); setFailed(false); }
    };
    // Defer initial fetch so development StrictMode mount probes do not issue extra history reads.
    const timer = window.setTimeout(() => { void load().catch(() => { if (current) setFailed(true); }); }, 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [id, revision, active, asked]);
  if (!profile) return null;
  const entries = pages?.id === id ? pages!.entries : null;
  const names = [...new Map((entries ?? []).flatMap(e => e.limits.flatMap(l => [l.primary, l.secondary].flatMap(w => w ? [[`${l.limitId}:${w.label}`, { limit: l.limitId, name: l.limitName ?? l.limitId, label: w.label }] as const] : [])))).values()].slice(0, 3);
  const value = (entry: QuotaHistoryEntry, n: (typeof names)[number]) => entry.limits.filter(l => l.limitId === n.limit).flatMap(l => [l.primary, l.secondary]).find(w => w?.label === n.label) ?? null;
  const width = Math.max(260, measured), height = useTall(240, 60), left = 40, right = 8, top = 12, bottom = 24;
  const times = (entries ?? []).map(e => Date.parse(e.observedAtUtc)), from = times[0] ?? 0, until = times.at(-1) ?? 1, span = Math.max(60_000, until - from);
  const x = (t: number) => left + (t - from) / span * (width - left - right), y = (v: number) => height - bottom - v / 100 * (height - top - bottom);
  // A long silence breaks the line. OpenUsage did not see what happened there.
  const gaps = times.slice(1).map((t, i) => t - times[i]!).sort((a, b) => a - b), silence = Math.max(30 * 60_000, (gaps[Math.floor(gaps.length / 2)] ?? 0) * 4);
  const path = (n: (typeof names)[number]) => { let d = '', last: number | null = null; (entries ?? []).forEach((e, i) => { const w = value(e, n); if (!w) { last = null; return; } const px = x(times[i]!), py = y(w.derivedRemainingPercent); d += last === null || times[i]! - last > silence ? `M${px},${py}` : `H${px}V${py}`; last = times[i]!; }); return d; };
  const nearest = (clientX: number) => { const box = plotRef.current!.getBoundingClientRect(), t = from + (clientX - box.left) / Math.max(1, box.width) * span; return times.reduce((best, at, i) => Math.abs(at - t) < Math.abs(times[best]! - t) ? i : best, 0); };
  const tipFor = (i: number) => <><TipTitle>{dates.format(new Date(times[i]!))}</TipTitle>{names.map(n => { const w = value(entries![i]!, n); return <TipRow key={`${n.limit}:${n.label}`} name={`${n.label} left`} value={w ? `${w.derivedRemainingPercent}%` : 'Not available'} />; })}</>;
  const details = () => { const i = hover ?? times.length - 1; open({ label: 'Saved reading', title: dates.format(new Date(times[i]!)), content: <dl className="detail-rows">{names.map(n => { const w = value(entries![i]!, n); return <span className="detail-row-pair" key={`${n.limit}:${n.label}`}><dt><bdi>{n.name}</bdi>, {n.label} left</dt><dd>{w ? `${w.derivedRemainingPercent}%, derived from ${w.usedPercent}% used` : 'Not available'}</dd></span>; })}<dt>Source</dt><dd>Saved provider reading, {localLogToolNames[profile.provider ?? 'codex']} {entries![i]!.providerVersion}</dd></dl> }); };
  const at = (i: number) => { const box = plotRef.current!.getBoundingClientRect(); setHover(i); tip.show(tipFor(i), { x: box.left + x(times[i]!) - left, y: box.top + 40 }); };
  return <section className="explore-card quota-lines" aria-labelledby={heading} data-quota-lines={id}>
    <div className="charts-chart-head"><h2 id={heading}>Left over time</h2>{asked && profiles.length > 1 && profiles.length < 5 && <Segmented label="Account" value={profile.id} options={profiles.map(p => [p.id, <bdi>{p.label}</bdi>] as const)} onChange={value => { tip.hide(); setHover(null); setChosen(value); }} />}</div>
    {!asked ? <div className="quota-lines-ask"><Button variant="outline" onClick={() => setAsked(true)} data-quota-lines-load>Show history</Button></div> : failed && !entries ? <p className="overview-meta">Not available</p> : !entries ? <p className="overview-dim" role="status">Loading…</p> : entries.length < 2 || names.length === 0 ? <p className="overview-meta">Not available</p> : <>
      <ul className="explore-key" aria-label="Windows">{names.map((n, i) => <li key={`${n.limit}:${n.label}`} data-tint={tool ? localLogToolTints[tool] : undefined} data-step={step(i)}><i aria-hidden="true" />{n.label}</li>)}</ul>
      <div className="viz-plot" ref={frame}><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Percent left for ${profile.label}`}>
        {[0, 25, 50, 75, 100].map(v => <g key={v}><line x1={left} x2={width - right} y1={y(v)} y2={y(v)} className="overview-grid" /><text x={left - 8} y={y(v) + 4} textAnchor="end" className="overview-axis">{v}%</text></g>)}
        <line x1={left} x2={width - right} y1={y(10)} y2={y(10)} className="quota-lines-low" />
        {names.map((n, i) => <path key={`${n.limit}:${n.label}`} d={path(n)} className="quota-lines-path" data-tint={tool ? localLogToolTints[tool] : undefined} data-step={step(i)} />)}
        {hover !== null && times[hover] !== undefined && <g><line className="explore-crosshair" x1={x(times[hover]!)} x2={x(times[hover]!)} y1={top} y2={height - bottom} />{names.map((n, i) => { const w = value(entries[hover]!, n); return w && <circle key={`${n.limit}:${n.label}`} className="quota-lines-dot" data-tint={tool ? localLogToolTints[tool] : undefined} data-step={step(i)} cx={x(times[hover]!)} cy={y(w.derivedRemainingPercent)} r="5" />; })}</g>}
        <text x={left} y={height - 6} className="overview-axis">{dates.format(new Date(from))}</text><text x={width - right} y={height - 6} textAnchor="end" className="overview-axis">{dates.format(new Date(until))}</text>
      </svg><button ref={plotRef} type="button" className="quota-lines-hit" aria-haspopup="dialog" aria-label={`Saved readings of ${profile.label}. Use the arrow keys.`} style={{ left, width: width - left - right, top, height: height - top - bottom }} onClick={details}
        onMouseMove={event => at(nearest(event.clientX))} onMouseLeave={() => { setHover(null); tip.hide(); }} onBlur={() => { setHover(null); tip.hide(); }}
        onKeyDown={event => { const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (move === undefined) return; event.preventDefault(); at(Math.max(0, Math.min(times.length - 1, (hover ?? times.length - 1) + move))); }} /></div>
      <div className="sr-only"><table><caption>Percent left, {profile.label}</caption><thead><tr><th scope="col">Reading</th>{names.map(n => <th key={`${n.limit}:${n.label}`} scope="col">{n.label}</th>)}</tr></thead><tbody>{entries.map((e, i) => <tr key={e.collectionRunId}><th scope="row">{dates.format(new Date(times[i]!))}</th>{names.map(n => <td key={`${n.limit}:${n.label}`}>{value(e, n)?.derivedRemainingPercent ?? 'Not available'}</td>)}</tr>)}</tbody></table></div></>}
  </section>;
}
