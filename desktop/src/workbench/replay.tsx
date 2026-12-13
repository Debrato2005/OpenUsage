import { useEffect, useMemo, useState } from 'react';
import type { Report, Sample } from './contract';
import type { LocalUsageView, SavedProfileQuota } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { nameOf, signed, stamp, day, minute, na, type Capacity } from './use-capacity';
import { keyOf, labelOf } from './planner';
import { Evidence } from './comparison';
import { localLogToolNames } from '../local-tools';

type Frame = { sample: Sample; name: string; previous: Sample | undefined; gap: boolean };
function frames(report: Report) {
  return report.windows.flatMap(row => row.changes.map((sample, index) => {
    const previous = row.changes[index - 1];
    const gap = !sample.eligible || !!previous && (!previous.eligible || sample.at - previous.at >= 10 * minute
      || (!sample.confirmedReset && (sample.generation !== previous.generation || sample.remaining > previous.remaining)));
    return { sample, name: labelOf(row), previous, gap };
  })).sort((a, b) => a.sample.at - b.sample.at);
}

function describe({ sample, gap, previous }: Frame) {
  if (sample.confirmedReset) return gap ? 'Gap · Reset confirmed' : 'Reset confirmed';
  if (gap) return 'Evidence gap';
  if (!previous) return 'Observation';
  const change = sample.remaining - previous.remaining;
  return change === 0 ? 'Unchanged' : signed(change) + ' points left';
}

function LocalDays({ usage, start, end, inspect }: {
  usage: LocalUsageView | null; start: number; end: number; inspect: (day: string) => void;
}) {
  if (!usage?.dated) return <p>{na}</p>;
  const civil = new Intl.DateTimeFormat('en-CA', { timeZone: usage.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  // Only whole local calendar days, even across a DST change.
  const first = civil.format(start - 1), last = civil.format(end);
  const rows = usage.buckets.filter(b => b.startDate > first && b.startDate < last);
  return <div className="work-list">{rows.length ? rows.map((b, i) =>
    <button key={i} type="button" onClick={() => inspect(b.startDate)}>
      <time>{b.startDate}</time><span>{localLogToolNames[b.tool]}{usage.tools.find(t => t.tool === b.tool)?.logsGone && ' · Retained'}</span>
      <b>{BigInt(b.totalTokens).toLocaleString()} tokens</b>
    </button>) : <p>No complete recorded days</p>}</div>;
}

type Props = { state: Capacity; report: Report; quota: SavedProfileQuota | null; now: number;
  usage: LocalUsageView | null; inspect: (date: string) => void };
export function Replay({ state, report, quota, now, usage, inspect }: Props) {
  const { blocks, profileId } = report;
  const open = useOpenDetail();
  const active = blocks.find(b => !b.end);
  const live = useMemo(() => frames(report), [report]);
  const [paused, pause] = useState<{ items: Frame[]; at: number } | null>(null);
  const [playing, play] = useState(false);
  const items = paused?.items ?? live;
  const index = paused?.at ?? items.length - 1;
  const frame = items[index];
  const seek = (at: number) => { play(false); pause({ items, at }); };
  useEffect(() => {
    if (!playing) return;
    if (!frame || index === items.length - 1) { play(false); return; }
    const id = window.setTimeout(() => pause({ items, at: index + 1 }), 850);
    return () => clearTimeout(id);
  }, [playing, frame, index, items]);
  const liveNow = () => { play(false); pause(null); };
  const range = (from: number, to: number) => { liveNow(); state.select({ from, to }); };
  const dates = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
  return <div className="work-replay">
    <div className="work-row">
      <h2>Sample replay</h2>
      <input type="date" aria-label="Replay date" max={dates.format(now)} value={dates.format(state.range.from)} onChange={e => {
        if (!e.target.value) return;
        const start = new Date(e.target.value + 'T00:00:00');
        const from = start.getTime();
        start.setDate(start.getDate() + 1);
        range(from, start.getTime());
      }} />
      <button type="button" onClick={() => range(now - 7 * day, now + 1)}>7 days</button>
      {report.visitedAt && <button type="button" onClick={() => range(report.visitedAt!, now + 1)}>Since visit</button>}
      <button type="button" onClick={() => { state.select(null); liveNow(); }}>Now</button>
    </div>
    {frame ? <>
      <button type="button" className="frame" disabled={!quota} onClick={() => {
        play(false);
        if (quota) open({ title: frame.name, label: 'Replay observation', content: <Evidence quota={quota} sample={frame.sample} /> });
      }}>
        <strong>{frame.sample.remaining}%</strong><span><b>{frame.name}</b>{describe(frame)}<time>{stamp(frame.sample.at)}</time></span>
        {quota && <small className="frame-action">Inspect reading</small>}
      </button>
      <div className="frame-strip" aria-hidden="true">
        <svg viewBox="0 0 1000 102" preserveAspectRatio="none">
          {items.map((f, i) => <rect key={i} x={i * 1000 / items.length} y={100 - f.sample.remaining}
            width={Math.max(.35, 850 / items.length)} height={Math.max(1, f.sample.remaining)}
            fill={f.gap ? 'var(--control-border)' : f.sample.confirmedReset ? 'var(--warning-chart)' : 'var(--text-strong)'}
            opacity={i <= index ? 1 : .16} />)}
        </svg>
      </div>
      <div className="work-row">
        <button type="button" onClick={() => {
          if (index === items.length - 1) pause({ items, at: 0 });
          play(!playing);
        }}>{playing ? 'Pause' : 'Play'}</button>
        <input type="range" aria-label="Replay observation" value={index} min={0} max={items.length - 1}
          aria-valuetext={stamp(frame.sample.at) + ', ' + frame.name + ', ' + frame.sample.remaining + '%'}
          onChange={e => seek(Number(e.target.value))} />
        <output>{index + 1} / {items.length}</output>
      </div>
      {report.truncated && <p role="status">Partial history</p>}
      <details><summary>Observed changes</summary>
        <div className="work-list">{items.map((f, i) => <button key={i} type="button" onClick={() => seek(i)}>
          <time>{stamp(f.sample.at)}</time><span>{f.name}</span><b>{describe(f)}</b></button>)}</div>
      </details>
    </> : <p role="status">No observations</p>}
    <div className="work-row">
      <h3>Work blocks</h3>
      <button type="button" disabled={state.pending || !report.bindingId} onClick={() => {
        if (active) void state.change(profileId, { kind: 'end', id: active.id });
        else if (report.bindingId) void state.change(profileId, { kind: 'start', bindingId: report.bindingId });
      }}>{active ? 'End block' : 'Start block'}</button>
    </div>
    {blocks.map(b => <div className="work-row" key={b.id}>
      <button type="button" onClick={() => range(b.start, b.end ?? now + 1)}>{stamp(b.start)} – {b.end ? stamp(b.end) : 'Now'}</button>
      <button type="button" onClick={() => void state.change(profileId, { kind: 'delete', id: b.id })}>Remove bookmark</button>
    </div>)}
    {state.block && <div className="work-grid">{report.windows.map(w => <div key={keyOf(w)}>
      <h3>{nameOf(w.window.minutes)} used</h3>
      {w.movement ? <><b>{signed(w.movement.points)} points</b><small>{stamp(w.movement.start)} – {stamp(w.movement.end)}</small></> : na}
    </div>)}</div>}
    <details><summary>Local usage · {usage?.timeZone}</summary>
      <LocalDays usage={usage} start={state.range.from} end={state.range.to} inspect={inspect} />
    </details>
  </div>;
}
