import { useRef, useState, type PointerEvent } from 'react';
import './planner.css';
import type { Report, WindowReport } from './contract';
import { minute, nameOf, signed, useLimitTimes, na, type Capacity } from './use-capacity';
import { useDateFormat } from '../time-display';
import { useOpenDetail } from '../detail-panel';
import { Evidence } from './comparison';
import type { SavedProfileQuota } from '../contracts';

export const keyOf = (row: WindowReport) => JSON.stringify(row.window);
export const labelOf = (row: WindowReport) => row.window.limitId + ' · ' + nameOf(row.window.minutes);
type Props = { report: Report; state: Capacity; quota: SavedProfileQuota | null; now: number };
function resetStateOf(quota: SavedProfileQuota | null, report: Report, row: WindowReport) {
  if (!quota || quota.profileId !== report.profileId || quota.bindingId !== report.bindingId || quota.collectionRunId !== report.runId) return null;
  return quota.limits.find(l => l.limitId === row.window.limitId)?.[row.window.role]?.resetState ?? null;
}
function Rule({ report, state, row, quota, inside }: Omit<Props, 'now'> & { row: WindowReport; inside: boolean }) {
  const open = useOpenDetail();
  const dates = useDateFormat({ hour: 'numeric', timeZoneName: undefined });
  const sample = row.current;
  const resetState = resetStateOf(quota, report, row);
  const pastDue = resetState === 'due' || resetState === 'unconfirmed';
  const current = row.available && !pastDue;
  const [draft, edit] = useState(row.reserve?.toString() ?? '');
  const [alerts, warn] = useState(row.alerts);
  const changed = draft !== (row.reserve?.toString() ?? '') || alerts !== row.alerts;
  const name = labelOf(row);
  const ready = state.data[report.profileId]?.minutes === state.minutes;
  const direction = row.margin === null ? 'No margin' : row.margin === 0 ? 'At reserve' : row.margin > 0 ? 'Above reserve' : 'Below reserve';
  const duration = nameOf(row.window.minutes);
  return <section className="quota-rule" data-reset-inside={inside || undefined} aria-label={name}>
    <button type="button" className="rule-name" disabled={!sample || !quota} onClick={() => {
      if (sample && quota) open({ title: name, label: 'Current capacity', content: <Evidence sample={sample} quota={quota} /> });
    }}><strong>{sample ? sample.remaining + '%' : '—'}</strong>
      <span>{duration} left now<small>{row.window.limitId} · {resetState === 'due' ? 'Reset due' : resetState === 'unconfirmed' ? 'Reset unconfirmed' : current ? 'Current' : 'Unconfirmed'}</small></span></button>
    <div className="margin" data-low={row.margin !== null && row.margin <= 0 || undefined}>
      <strong>{row.margin === null ? '—' : signed(row.margin)}</strong><span>{direction}<small>Percentage points</small></span>
    </div>
    <div className="capacity-pair rule-reset"><span>{resetState === 'due' ? 'Reset due' : resetState === 'unconfirmed' ? 'Reset unconfirmed' : inside ? 'Reset in block' : current ? 'Scheduled reset' : 'Last schedule'}</span>
      <b>{sample?.reset != null ? dates.format(sample.reset) : na}</b></div>
    <div className="capacity-meter" aria-hidden="true">
      {Array.from({ length: 100 }, (_, i) => <i key={i} data-on={i < (sample?.remaining ?? 0) || undefined} data-reserve={i === row.reserve || undefined} />)}
    </div>
    <form onSubmit={event => {
      event.preventDefault();
      if (!report.runId || !changed) return;
      void state.change(report.profileId, { kind: 'reserve', runId: report.runId, window: row.window,
        reserve: draft === '' ? null : Number(draft), alerts: draft !== '' && alerts });
    }}>
      <label>Reserve <input type="number" inputMode="numeric" aria-label={duration + ' reserve'} min={0} max={99} step={1}
        value={draft} disabled={!row.available && row.reserve === null} placeholder="—" onChange={e => edit(e.target.value)} />%</label>
      <label><input type="checkbox" checked={alerts} disabled={!draft} onChange={e => warn(e.target.checked)} /> Alert</label>
      <button disabled={!changed || state.pending || (!row.available && !!draft)} type="submit">{draft || row.reserve === null ? 'Save' : 'Remove'}</button>
    </form>
    <div className="capacity-pair rule-history">
      <span>Past {lengthText(state.minutes)} blocks above {row.reserve === null ? 'the reserve' : `${row.reserve}%`}</span>
      <b>{!ready ? 'Updating…' : row.history.above === null ? na : row.history.above + ' of ' + row.history.eligible}
        {ready && row.history.excluded > 0 && ' · ' + row.history.excluded + ' excluded'}</b>
    </div>
  </section>;
}

const horizon = 24 * 60;
const pct = (minutes: number) => (100 * minutes / horizon) + '%';
const lengthText = (m: number) => [m >= 60 ? Math.floor(m / 60) + 'h' : '', m % 60 ? m % 60 + 'm' : ''].filter(Boolean).join(' ');

/** One linear 24-hour scale. Drag the whole block with a stable grab point.
 * The native slider owns keyboard steps and first/last valid starts. */
function Block({ now, report, quota, windows, offset, move, length, duration }: {
  now: number; report: Report; quota: SavedProfileQuota | null; windows: WindowReport[]; offset: number; move: (offset: number) => void;
  length: number; duration: (length: number) => void;
}) {
  const { clock, weekday, sameDay } = useLimitTimes();
  const dates = useDateFormat();
  const start = now + offset * minute, end = start + length * minute;
  const scheduled = windows.flatMap(w => {
    const reset = w.current?.reset;
    const state = resetStateOf(quota, report, w);
    return !w.available || state === 'due' || state === 'unconfirmed' || reset == null || reset <= now ? [] : [{ w, reset, inside: reset >= start && reset < end }];
  }).sort((a, b) => a.reset - b.reset);
  const inBlock = scheduled.filter(event => event.inside);
  const unresolved = windows.length - scheduled.length;
  const tomorrow = (t: number) => sameDay(now, t) ? '' : weekday.format(t) + ' ';
  const first = inBlock[0];
  const answer = first ? `${nameOf(first.w.window.minutes)} reset expected ${tomorrow(first.reset)}${clock.format(first.reset)}`
    : !scheduled.length ? 'Reset schedule unavailable' : 'No scheduled reset in this block';
  const grip = useRef<number | null>(null);
  function drag(e: PointerEvent<HTMLInputElement>, start: boolean) {
    const rail = e.currentTarget.getBoundingClientRect();
    const at = (e.clientX - rail.left) / rail.width * horizon;
    if (start) {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      e.currentTarget.focus({ preventScroll: true });
      e.currentTarget.setPointerCapture(e.pointerId);
      grip.current = at >= offset && at <= offset + length ? at - offset : length / 2;
    }
    if (grip.current !== null && e.currentTarget.hasPointerCapture(e.pointerId)) {
      move(Math.min(horizon - length, Math.max(0, Math.round((at - grip.current) / 5) * 5)));
    }
  }
  const resize = (value: number) => { duration(value); move(Math.min(offset, horizon - value)); };
  return <div className="block-plan">
    <div className="block-heading">
      <div className="block-range">
        <h2>Block start → end · {lengthText(length)}</h2>
        <output aria-live="polite">{tomorrow(start)}{clock.format(start)} <span>→</span> {tomorrow(end)}{clock.format(end)}</output>
      </div>
      <div className="block-result" role="status">
        <span>{inBlock.length === 1 ? 'Reset in block' : inBlock.length + ' resets in block'}</span>
        <strong>{answer}{inBlock.length > 1 && ` +${inBlock.length - 1}`}</strong>
        {unresolved > 0 && <span>{unresolved} unconfirmed</span>}
      </div>
    </div>
    <div className="block-rail">
      <div className="block-track">
        <div className="block-band" aria-hidden="true" style={{ left: pct(offset), width: pct(length) }} />
        {scheduled.map(({ w, reset, inside }) => {
          const distance = (reset - now) / minute;
          return distance <= horizon && <i key={keyOf(w)} className="block-event" data-in-block={inside || undefined}
            aria-hidden="true" style={{ left: pct(distance) }} />;
        })}
        <input type="range" min={0} max={horizon - length} step={5} value={offset} aria-label="Block start"
          aria-valuetext={dates.format(start)} onChange={e => move(Number(e.target.value))}
          onPointerDown={e => drag(e, true)} onPointerMove={e => drag(e, false)}
          onLostPointerCapture={() => { grip.current = null; }} />
      </div>
      <div className="block-ticks" aria-hidden="true">{[0, 6, 12, 18, 24].map(hour =>
        <span key={hour} style={{ left: pct(hour * 60) }}>{hour ? '+' + hour + 'h' : 'Now'}</span>)}</div>
    </div>
    <div className="block-controls">
      <button type="button" onClick={() => move(0)} disabled={offset === 0}>Start now</button>
      <label>Duration<input type="range" min={15} max={480} step={15} value={length}
        aria-valuetext={lengthText(length)} onChange={e => resize(Number(e.target.value))} /></label>
      <div className="block-presets" aria-label="Block duration" role="group">
        {[60, 120, 240, 480].map(value => <button type="button" key={value} aria-pressed={length === value}
          onClick={() => resize(value)}>{lengthText(value)}</button>)}
      </div>
    </div>
  </div>;
}

export function Planner({ state, report, quota, now }: Props) {
  const [offset, move] = useState(0);
  const [chosen, choose] = useState<string[] | null>(null);
  const windows = report.windows;
  const eligible = windows.filter(w => w.reserve !== null && w.available);
  const watching = windows.some(w => w.watched);
  const selected = eligible.filter(w => chosen === null || chosen.includes(keyOf(w)));
  const start = now + offset * minute, end = start + state.minutes * minute;
  const inside = (row: WindowReport) => {
    const state = resetStateOf(quota, report, row);
    return row.available && state !== 'due' && state !== 'unconfirmed' && row.current?.reset != null && row.current.reset > now && row.current.reset >= start && row.current.reset < end;
  };
  return <div className="capacity-planner">
    <Block now={now} report={report} quota={quota} windows={windows} offset={offset} move={move} length={state.minutes} duration={state.duration} />
    <div className="work-grid">{windows.map(row => <Rule key={keyOf(row) + ':' + row.reserve + ':' + row.alerts}
      row={row} report={report} state={state} quota={quota} inside={inside(row)} />)}</div>
    {!windows.length && <p role="status">No measured limits</p>}
    <div className="work-row watch-controls">
      <h3>Alert when recovered</h3>
      {windows.filter(w => watching ? w.watched : eligible.includes(w)).map(w =>
        <label key={keyOf(w)}><input type="checkbox" checked={watching || selected.includes(w)} disabled={watching}
          onChange={() => choose(selected.includes(w) ? selected.filter(s => s !== w).map(keyOf) : [...selected, w].map(keyOf))} /> {nameOf(w.window.minutes)}</label>)}
      <button type="button" disabled={state.pending || !watching && !selected.some(w => w.margin !== null && w.margin <= 0)}
        onClick={() => {
          if (watching) void state.change(report.profileId, { kind: 'cancel_watch' });
          else if (report.runId) void state.change(report.profileId, { kind: 'watch', runId: report.runId, windows: selected.map(w => w.window) });
        }}>{watching ? 'Cancel watch' : 'Notify once'}</button>
    </div>
    <label><input type="checkbox" checked={report.ghost} disabled={state.pending} onChange={e => void state.change(report.profileId, { kind: 'ghost', enabled: e.target.checked })} /> Ghost Mode</label>
  </div>;
}
