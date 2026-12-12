import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../usage-format';
import { fingerprint, type Day, type Milestone } from './calendar';
import type { Layout } from './scenes';
import { pixels } from './glyphs';

const exact = new Intl.NumberFormat('en-US');
const total = (day: Day) => day.total === null ? 'Not available' : exact.format(day.total) + ' tokens' + (day.retained ? ' · Retained' : '');
export const recordName = (m: Milestone) => Object.hasOwn(localLogToolNames, m.name)
  ? 'First ' + localLogToolNames[m.name as LocalLogTool] : m.name;

export function radial(w: number, h: number, days: Day[], focus: number, unfold: (day: Day) => void): Layout {
  const cx = w / 2, cy = h / 2, radius = Math.max(1, Math.min(cx - 22, cy - 96));
  const active = days[focus];
  const hits = days.map(day => ({
    tip: <><b>{day.date}</b><div>{total(day)}</div>{[...day.tools].map(([tool, value]) =>
      <div key={tool}>{localLogToolNames[tool]} {exact.format(value)}</div>)}</>,
    run: () => unfold(day),
  }));
  const targets = fingerprint(days).map(m => ({
    x: cx + m.x * radius, y: cy + m.y * radius, s: Math.max(1.25, m.size * radius),
    rot: m.tool ? m.rotation : 0, hit: m.index, a: active && focus !== m.index ? .48 : 1,
    ink: m.tool ? localLogToolTints[m.tool] + ':0' : days[m.index]?.total === null ? 'edge' : 'strong',
    hollow: days[m.index]?.total === null, key: m.tool ? 'tool:' + m.tool : null, tool: m.tool,
  }));
  const center = active ? (active.total === null ? '—' : compactCount(active.total)) : days.filter(day => day.total).length;
  return { targets, hits, lines: [.34, 1.03].map(scale => ({ kind: 'ring', a: [cx, cy], b: [radius * scale, 0] })),
    labels: radius < 98 ? [] : [{ id: 'fingerprint', x: cx, y: cy - 26, anchor: .5, look: 'center',
      node: <><b>{center}</b><span>{active ? 'tokens' : 'active days'}</span></> }],
    caption: active ? <><b>{active.date}</b> {total(active)}</> : <><b>{days.length} days</b> {days.filter(d => d.total === null).length} missing</>,
    square: false, summary: 'Usage fingerprint', head: ['Day', 'Recorded tokens'],
    rows: days.map(day => [day.date, total(day)]) };
}

export function recordPicture(w: number, h: number, records: Milestone[], index: number): Layout {
  const record = records[index];
  const { out, columns } = pixels(record ? String(record.count) : '');
  const unit = Math.min(w * .64 / Math.max(columns, 1), (h - 180) / 8, 42);
  return { targets: out.filter(p => p.on).map(p => ({
    x: w / 2 + (p.x + .5 - columns / 2) * unit, y: h / 2 + (p.y - 3) * unit,
    s: unit * .84, ink: '2:0',
  })), hits: [], lines: [], labels: [],
  caption: !record ? 'No recorded activity' : <><b>{recordName(record)}</b> {record.date}</>,
  square: false, summary: 'Personal records in this period', head: ['Day', 'Milestone'],
  rows: records.map(m => [m.date, recordName(m) + ' · ' + m.count]) };
}
