import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { localLogToolTints } from '../../../desktop/src/local-tools';
import { calendar, fingerprint, milestones, recordName, type Bucket, type Day, type Milestone } from '../../../desktop/src/stage/calendar';
import { Field, type Picture, type Rgb, type Target } from '../../../desktop/src/stage/field';
import { pixels } from '../../../desktop/src/stage/glyphs';
import { compactCount } from '../../../desktop/src/usage-format';
import { whole } from '../../../desktop/src/rank/field';

const inks = ['#b8893f', '#4d86c4', '#cc6a3a', '#8478d0', '#9a9a3a', '#b0688a', '#53bd87'];
const named: Record<string, string> = { tick: '#393836', strong: '#ece6da', shine: '#fffaf0', gap: '#080808' };
function rgb(ink: string): Rgb {
  const value = named[ink] ?? inks[Number(ink.split(':')[0])] ?? '#898581';
  return [1, 3, 5].map(start => parseInt(value.slice(start, start + 2), 16)) as Rgb;
}

type Layout = Picture & { targets: Target[]; center?: ReactNode; caption: ReactNode; summary: string; head: string[]; rows: [string, string][] };
const total = (day: Day) => day.total === null ? 'Not available' : `${whole(String(day.total))} tokens${day.retained ? ' · Retained' : ''}`;
/** The days around a circle, the first at the top. A day without saved usage is an outline and never a zero. */
function radial(w: number, h: number, days: Day[], focus: number): Layout {
  const cx = w / 2, cy = h / 2, radius = Math.max(1, Math.min(cx - 22, cy - 96)), active = days[focus];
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
  const { out, columns } = pixels(record ? String(record.count) : ''), unit = Math.min(w * .64 / Math.max(columns, 1), (h - 180) / 8, 42);
  return {
    targets: out.filter(p => p.on).map(p => ({ x: w / 2 + (p.x + .5 - columns / 2) * unit, y: h / 2 + (p.y - 3) * unit, s: unit * .84, ink: '2:0' })), lines: [],
    caption: record ? <><b>{recordName(record)}</b> {record.date}</> : 'No recorded activity',
    summary: 'Personal records in this period', head: ['Day', 'Milestone'], rows: records.map(m => [m.date, `${recordName(m)} · ${m.count}`]),
  };
}

export function Art({ from, to, rows, mode, open }: {
  from: string; to: string; rows: Bucket[]; mode: 'Fingerprint' | 'Records'; open: (from: string, to: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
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
    const field = new Field(node, rgb);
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
      const d = Math.hypot(target.x - x, target.y - y);
      if (d < distance && target.hit !== undefined) { best = target.hit; distance = d; }
    }
    return best;
  };
  const jump = () => {
    if (records && record) open(record.from, record.date);
    else if (day) open(day.date, day.date);
  };
  return <>
    <div className="web-art">
      <canvas ref={canvas} role="img" aria-label={layout.summary}
        onPointerMove={event => point(dayAt(event))} onPointerLeave={() => point(-1)}
        onClick={event => { const found = days[dayAt(event)]; if (found) open(found.date, found.date); }} />
      {layout.center && <div className="web-art-center">{layout.center}</div>}
      <div className="web-art-caption">{!records && day
        ? <>{day.date} · {day.total === null ? 'Not available' : whole(String(day.total))}{day.retained && ' · Retained'}</> : layout.caption}</div>
      <div className="web-art-actions">
        <select aria-label={records ? 'Personal record' : 'Fingerprint day'} value={selected} onChange={e => select(Number(e.target.value))}>
          {records ? timeline.map((m, i) => <option key={i} value={i}>{recordName(m)} · {m.date}</option>)
            : <><option value="-1">All days</option>{days.map((d, i) => <option key={d.date} value={i}>{d.date}</option>)}</>}
        </select>
        <button type="button" disabled={records ? !record : !day} onClick={jump} className="outline">{records ? 'Open days' : 'Open day'}</button>
      </div>
    </div>
    <details><summary>Exact values</summary><table><caption>{layout.summary}</caption>
      <thead><tr>{layout.head.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{layout.rows.map(([key, value], i) => <tr key={i}><th scope="row">{key}</th><td>{value}</td></tr>)}</tbody>
    </table></details>
  </>;
}
