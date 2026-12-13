import { useEffect, useMemo, useRef, useState } from 'react';
import { radial, recordName, recordPicture } from '../../../desktop/src/stage/art';
import { calendar, milestones, type Bucket } from '../../../desktop/src/stage/calendar';
import { Field } from '../../../desktop/src/stage/field';
import { whole } from '../../../desktop/src/rank/field';

const inks = ['#b8893f', '#4d86c4', '#cc6a3a', '#8478d0', '#9a9a3a', '#b0688a', '#53bd87'];
function rgb(ink: string): [number, number, number] {
  const value = inks[Number(ink.split(':')[0])] ?? (ink === 'line' ? '#393836' : ink === 'strong' ? '#ece6da' : '#898581');
  return [1, 3, 5].map(start => parseInt(value.slice(start, start + 2), 16)) as [number, number, number];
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
    const field = new Field(node, rgb, point);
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
    ? recordPicture(size[0]!, size[1]!, timeline, selected)
    : radial(size[0]!, size[1]!, days, selected, d => open(d.date, d.date)), [size, days, selected, timeline, records, open]);
  useEffect(() => { engine.current?.show(layout, 180, true); }, [layout]);
  const jump = () => {
    if (records && record) open(record.from, record.date);
    else if (day) open(day.date, day.date);
  };
  return <>
    <div className="web-art">
      <canvas ref={canvas} role="img" aria-label={layout.summary} onPointerMove={e => {
        const rect = e.currentTarget.getBoundingClientRect();
        engine.current?.pointer([e.clientX - rect.left, e.clientY - rect.top]);
      }} onPointerLeave={() => { engine.current?.pointer(null); point(-1); }}
      onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - rect.left, y = event.clientY - rect.top;
        let best = -1, distance = 15;
        for (const target of layout.targets) {
          const d = Math.hypot(target.x - x, target.y - y);
          if (d < distance && target.hit !== undefined) { best = target.hit; distance = d; }
        }
        if (best >= 0) layout.hits[best]?.run?.();
      }} />
      {!records && <div className="web-art-center">{layout.labels[0]?.node}</div>}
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
