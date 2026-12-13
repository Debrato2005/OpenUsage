import { useState } from 'react';
import type { Report, WindowReport } from './contract';
import { minute, nameOf, signed, stamp, na, type Capacity } from './use-capacity';
import { useOpenDetail } from '../detail-panel';
import { Evidence } from './comparison';
import type { SavedProfileQuota } from '../contracts';

export const keyOf = (row: WindowReport) => JSON.stringify(row.window);
export const labelOf = (row: WindowReport) => row.window.limitId + ' · ' + nameOf(row.window.minutes);
type Props = { report: Report; state: Capacity; quota: SavedProfileQuota | null; now: number };
function Rule({ report, state, row, quota, inside }: Omit<Props, 'now'> & { row: WindowReport; inside: boolean }) {
  const open = useOpenDetail();
  const sample = row.current;
  const [draft, edit] = useState(row.reserve?.toString() ?? '');
  const [alerts, warn] = useState(row.alerts);
  const changed = draft !== (row.reserve?.toString() ?? '') || alerts !== row.alerts;
  const name = labelOf(row);
  const duration = nameOf(row.window.minutes);
  return <section className="quota-rule" aria-label={name}>
    <button type="button" className="rule-name" disabled={!sample || !quota} onClick={() => {
      if (sample && quota) open({ title: name, label: 'Current capacity', content: <Evidence sample={sample} quota={quota} /> });
    }}><strong>{sample ? sample.remaining + '%' : '—'}</strong>
      <span>{duration} left<small>{row.window.limitId} · {row.available ? 'Current' : 'Unconfirmed'}</small></span></button>
    <div className="margin" data-low={row.margin !== null && row.margin <= 0 || undefined}>
      <strong>{row.margin === null ? '—' : signed(row.margin)}</strong><span>Margin<small>Percentage points</small></span>
    </div>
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
    <div className="capacity-pair"><span>{inside ? 'Reset in block' : 'Scheduled reset'}</span>
      <b>{sample?.reset ? stamp(sample.reset) : na}</b></div>
    <div className="capacity-pair"><span>Past blocks above {row.reserve ?? 0}%</span>
      <b>{row.history.above === null || state.minutes !== state.length ? na : row.history.above + ' of ' + row.history.eligible}</b></div>
    <div className="capacity-pair"><span>Excluded blocks</span><b>{row.history.excluded}</b></div>
  </section>;
}

export function Planner({ state, report, quota, now }: Props) {
  const [offset, move] = useState(0);
  const [chosen, choose] = useState<string[] | null>(null);
  const windows = report.windows;
  const eligible = windows.filter(w => w.reserve !== null && w.available);
  const watching = windows.some(w => w.watched);
  const selected = eligible.filter(w => chosen === null || chosen.includes(keyOf(w)));
  const start = now + offset * minute, end = start + state.minutes * minute;
  const inside = (row: WindowReport) => row.current?.reset != null && row.current.reset >= start && row.current.reset < end;
  const horizon = 24 * 60;
  const width = 1000;
  const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const x = (minutes: number) => minutes * width / horizon;
  const presets = [60, 120, 240, 480];
  return <div className="capacity-planner">
    <div className="work-row">
      <h2>Work block planner</h2>
      <output aria-live="polite">{clock(start)} – {clock(end)} · {state.minutes} min</output>
    </div>
    <div className="reset-ruler">
      <svg aria-hidden="true" viewBox="0 0 1000 70" preserveAspectRatio="none">
        <rect x={x(offset)} y="2" width={x(state.minutes)} height="64" fill="var(--text-strong)" opacity=".13" />
        {Array.from({ length: 97 }, (_, i) => <path key={i} d={'M' + (width * i / 96) + ' 62v-' + (i % 4 ? 6 : 18)} stroke="var(--control-border)" />)}
        {windows.map(w => w.current?.reset && <path key={keyOf(w)} d={'M' + x((w.current.reset - now) / minute) + ' 4v58'}
          stroke={inside(w) ? 'var(--warning-chart)' : 'var(--text-strong)'} strokeWidth="3" />)}
      </svg>
      <input type="range" aria-label="Block start" min={0} max={horizon - state.minutes} step={5} value={offset}
        aria-valuetext={stamp(start)} onChange={e => move(Number(e.target.value))} />
    </div>
    <div className="work-row ruler-legend"><span>Now</span><span>+6h</span><span>+12h</span><span>+18h</span><span>+24h</span></div>
    <div className="work-row block-controls">
      <div className="work-presets" role="group" aria-label="Block duration presets">
        {presets.map(mins => <button key={mins} type="button" aria-pressed={state.minutes === mins}
          onClick={() => { state.duration(mins); move(Math.min(offset, horizon - mins)); }}>{mins / 60}h</button>)}
      </div>
      <label className="block-length">Length<input type="range" aria-label="Duration" min={15} max={480} step={15} value={state.minutes}
        aria-valuetext={state.minutes + ' minutes'} onChange={e => {
          const length = Number(e.target.value); state.duration(length); move(Math.min(offset, horizon - length));
        }} /></label>
    </div>
    <div className="work-grid">{windows.map(row => <Rule key={keyOf(row) + ':' + row.reserve + ':' + row.alerts}
      row={row} report={report} state={state} quota={quota} inside={inside(row)} />)}</div>
    {!windows.length && <p role="status">No measured limits</p>}
    <div className="work-row">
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
  </div>;
}
