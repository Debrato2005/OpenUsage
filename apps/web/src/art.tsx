import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { localLogToolTints } from '../../../desktop/src/local-tools';
import { calendar, fingerprint, milestones, recordName, type Bucket, type Day, type Milestone } from '../../../desktop/src/stage/calendar';
import { Field, type Picture } from '../../../desktop/src/stage/field';
import { resolver } from '../../../desktop/src/stage/inks';
import { spelled } from '../../../desktop/src/machine/board';
import { Frame } from '../../../desktop/src/machine/parts';
import { compactCount } from '../../../desktop/src/usage-format';
import { whole } from '../../../desktop/src/rank/field';

type Layout = Picture & { center?: ReactNode; caption: ReactNode; summary: string; head: string[]; rows: [string, string][] };
const total = (day: Day) => day.total === null ? 'Not available' : `${whole(String(day.total))} tokens${day.retained ? ' · Retained' : ''}`;
/** The days around a circle, the first at the top. A day without saved usage is an outline and never a zero. */
function radial(w: number, h: number, days: Day[], focus: number): Layout {
  const cx = w / 2, cy = h / 2, radius = Math.max(1, Math.min(cx, cy) - 22), active = days[focus];
  return {
    targets: fingerprint(days).map(m => {
      const missing = days[m.index]!.total === null;
      return { x: cx + m.x * radius, y: cy + m.y * radius, s: Math.max(1.25, m.size * radius), rot: m.tool ? m.rotation : 0, hit: m.index, a: active && focus !== m.index ? .48 : 1,
        ink: m.tool ? `${localLogToolTints[m.tool]}:0` : missing ? 'edge' : 'strong', hollow: missing };
    }),
    lines: [.34, 1.03].map(scale => ({ kind: 'ring', a: [cx, cy], b: [radius * scale, 0] })),
    center: radius >= 98 && <><b>{active ? active.total === null ? '—' : compactCount(active.total) : days.filter(day => day.total).length}</b><span>{active ? 'tokens' : 'active days'}</span></>,
    caption: <><b>{days.length} days</b> {days.filter(day => day.total === null).length} missing</>,
    summary: 'Usage fingerprint', head: ['Day', 'Recorded tokens'], rows: days.map(day => [day.date, total(day)]),
  };
}
function recordPicture(w: number, h: number, records: Milestone[], record: Milestone | undefined): Layout {
  return {
    ...spelled(record ? String(record.count) : '--', () => '2', w, h, record ? 1 : .4),
    caption: record ? null : 'No recorded activity',
    summary: 'Personal records in this period', head: ['Day', 'Milestone'], rows: records.map(m => [m.date, `${recordName(m)} · ${m.count}`]),
  };
}

export function Art({ from, to, rows, mode, open }: {
  from: string; to: string; rows: Bucket[]; mode: 'Fingerprint' | 'Records'; open: (from: string, to: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dark = useRef<HTMLDivElement>(null);
  const engine = useRef<Field | null>(null);
  const [index, select] = useState(-1);
  const [hover, point] = useState(-1);
  const [size, resize] = useState([0, 0]);
  const days = useMemo(() => calendar(from, to, rows), [from, to, rows]);
  const timeline = useMemo(() => milestones(days), [days]);
  const records = mode === 'Records';
  const selected = records && index < 0 ? timeline.length - 1 : index;
  const record = timeline[selected];
  const day = days[hover < 0 ? selected : hover];
  useEffect(() => {
    const node = canvas.current!;
    const field = new Field(node, resolver(), dark.current);
    engine.current = field;
    const observer = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = node;
      field.size(w, h);
      resize([w, h]);
    });
    observer.observe(node);
    return () => { observer.disconnect(); field.destroy(); engine.current = null; };
  }, []);
  const layout = useMemo(() => records
    ? recordPicture(size[0]!, size[1]!, timeline, record)
    : radial(size[0]!, size[1]!, days, selected), [size, days, selected, timeline, record, records]);
  // Another record is another number, so its keys fly. Another day only changes which keys are bright.
  useEffect(() => { engine.current?.show(layout, records ? 'view' : 'same'); }, [layout, records]);
  const dayAt = (event: MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect(), x = event.clientX - rect.left, y = event.clientY - rect.top;
    let best = -1, distance = 15;
    for (const target of layout.targets) {
      const d = target ? Math.hypot(target.x - x, target.y - y) : Infinity;
      if (d < distance && target?.hit !== undefined) { best = target.hit; distance = d; }
    }
    return best;
  };
  const jump = () => {
    if (records && record) open(record.from, record.date);
    else if (day) open(day.date, day.date);
  };
  return <>
    <Frame rim={<><span>{!records && day
      ? <>{day.date} · {day.total === null ? 'Not available' : whole(String(day.total))}{day.retained && ' · Retained'}</> : layout.caption}</span>
      <span className="art-actions">
        <select aria-label={records ? 'Personal record' : 'Fingerprint day'} value={selected} onChange={e => select(Number(e.target.value))}>
          {records ? timeline.map((m, i) => <option key={i} value={i}>{recordName(m)} · {m.date}</option>)
            : <><option value="-1">All days</option>{days.map((d, i) => <option key={d.date} value={i}>{d.date}</option>)}</>}
        </select>
        <button type="button" disabled={records ? !record : !day} onClick={jump} className="key">{records ? 'Open days' : 'Open day'}</button>
      </span></>}>
      <div className="key-well stage-board art" data-view={mode}>
        <div className="key-well-bed" ref={dark} aria-hidden="true" />
        <canvas ref={canvas} role="img" aria-label={layout.summary}
          onPointerMove={event => point(dayAt(event))} onPointerLeave={() => point(-1)}
          onClick={event => { const found = days[dayAt(event)]; if (found) open(found.date, found.date); }} />
        {layout.center && <div className="art-center">{layout.center}</div>}
      </div>
    </Frame>
    <details className="plate rack"><summary>Exact values</summary><table><caption>{layout.summary}</caption>
      <thead><tr>{layout.head.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{layout.rows.map(([key, value], i) => <tr key={i}><th scope="row">{key}</th><td>{value}</td></tr>)}</tbody>
    </table></details>
  </>;
}
