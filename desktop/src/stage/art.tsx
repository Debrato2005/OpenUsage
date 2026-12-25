import type { ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { monthDay } from '../local-usage';
import { allTools, localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { apportion } from '../report/groups';
import { compactCount } from '../usage-format';
import { TipRow, TipTitle } from '../viz';
import { calendar, milestones, type Day, type Milestone } from './calendar';
import { addDays, at, span, weekdayOf } from './facts';
import type { Place, Target } from './field';
import { pixels } from './glyphs';
import { Hub, biggest, dayName, exact, leader, monthName, ratio } from './kit';
import { px, rack, side } from './keys';
import { letters } from './letters';
import { yearDays } from './pictures';
import { bests } from './records';
import { na, none, noUsage, phone, range, sum, tint, toolRows, unitOf, type Hit, type Label, type Layout, type Scope } from './scenes';

const daysOf = ({ view }: Scope) => { const retained = new Set(view.tools.filter(t => t.logsGone).map(t => t.tool)); return calendar(view.startDate, view.endDate, view.buckets.map(row => ({ ...row, retained: retained.has(row.tool) }))); };
const said = (day: Day) => day.total === null ? na : `${exact.format(day.total)} tokens${day.retained ? ' · Retained' : ''}`;
const bright = [.4, .58, .76, .9, 1];
/** The days of the period as a spiral. Each arm is a day, the first at the top, and time runs clockwise. Its length is its use, and its bands are the tools. */
export function finger(s: Scope): Layout {
  const { w, h } = s, days = daysOf(s), moment = s.spot?.moment ?? '', focus = days.findIndex(d => d.date === moment);
  if (!days.length) return none(w, h, noUsage);
  const ph = phone(w), cx = w / 2, cy = h / 2, R = Math.max(40, Math.min(w, h) / 2 - (ph ? 8 : 14)), slots = ph ? 66 : 98, per = Math.max(1, Math.ceil(days.length / slots)), arms = Math.ceil(days.length / per), wide = per > 1 ? 1 : [1, 2, 3, 4, 6, 8, 12].filter(x => x * arms <= slots).at(-1) ?? 1, n = arms * wide, A = Math.PI * 2 / (n + Math.max(1, Math.round(n * .03))), twist = .62, r0 = R * (ph ? .33 : .3), rings: [number, number][] = [];
  for (let r = r0 * (1 + A * .6); r * (1 + A * .5) <= R; r *= 1 + A) rings.push([r, r * A]);
  const groups = Array.from({ length: arms }, (_, g) => { const own = days.slice(g * per, g * per + per), tools = new Map<LocalLogTool, bigint>(); for (const d of own) for (const [tool, v] of d.tools) tools.set(tool, (tools.get(tool) ?? 0n) + v); return { own, tools, total: sum(tools.values()), from: own[0]!.date, to: own.at(-1)!.date }; }), most = s.hold('finger', biggest(groups.map(g => g.total)) || 1n), quarter = Math.PI / 2;
  const turn = (a: number) => { let t = a % quarter; if (t > quarter / 2) t -= quarter; if (t < -quarter / 2) t += quarter; return t; }, pinned = s.pin?.startsWith('model:') ? s.ink(s.pin) : null, targets: Target[] = [], bed: Place[] = [], hits: Hit[] = [];
  groups.forEach((g, j) => {
    const order = allTools.filter(t => (g.tools.get(t) ?? 0n) > 0n), full = g.total > 0n ? Math.max(1, Math.round(ratio(g.total, most) ** .62 * rings.length)) : 0, own = apportion(order.map(t => g.tools.get(t)!), full), band = order.flatMap((tool, i) => Array.from({ length: own[i]! }, () => tool)), dim = focus >= 0 && !g.own.some(d => d.date === moment);
    // The last line of a wide arm stays dark, so each day stands apart.
    for (let k = j * wide; k < (j + 1) * wide; k++) rings.forEach(([r, room], i) => {
      const a = (k + .5) * A - quarter + twist * Math.log(r / r0), spot = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, s: side(room * .98), rot: turn(a) }, tool = wide > 2 && k === (j + 1) * wide - 1 ? undefined : band[i];
      bed.push(spot);
      if (tool) targets.push({ id: `${k},${i}`, ...spot, ink: pinned ?? tint(tool), a: (dim ? .4 : 1) * bright[Math.min(4, Math.floor((i + 1) / full * 4.999))]!, key: `tool:${tool}`, tool });
    });
    const name = g.from === g.to ? dayName(g.from) : range(g.from, g.to);
    hits.push({ area: { cx, cy, r0, r1: R + 4, a0: j * wide * A - quarter, a1: (j + 1) * wide * A - quarter, twist }, quiet: true, hub: [compactCount(g.total), g.from === g.to ? monthDay(g.from) : range(g.from, g.to), (j + .5) * wide * A], run: () => s.unfold?.(g.from, g.to), tip: () => <><TipTitle>{name}</TipTitle>{g.tools.size ? toolRows(g.tools, unitOf(s)) : null}<TipRow strong={g.tools.size > 1} name="Tokens" value={g.own.every(d => d.total === null) ? na : exact.format(g.total)} /></> });
  });
  const all = sum(days.map(d => d.total ?? 0n)), day = days[focus], knob = Math.max(40, (r0 - (ph ? 6 : 10)) * 2), rest: [string, string, number] = day ? [day.total === null ? '—' : compactCount(day.total), monthDay(day.date), (Math.floor(focus / per) + .5) * wide * A] : [compactCount(all), `${days.length} days`, 0], absent = days.filter(d => d.total === null).length;
  return { targets, bed, lines: [], hits, sort: 'finger', labels: [{ id: 'hub', x: cx, y: cy, ax: .5, ay: .5, look: 'hub', width: knob, height: knob, node: over => <Hub size={knob} show={over?.hub ?? rest} /> }],
    caption: day ? <><b>{monthDay(day.date)}</b>, {said(day)}</> : <><b>{exact.format(all)}</b> tokens, {range(s.view.startDate, s.view.endDate)}{absent > 0 && <span className="stage-note">{absent} {absent === 1 ? 'day' : 'days'} without usage</span>}</>, unit: <><i className="unit-key" />One arm, {per > 1 ? `${per} days` : '1 day'}</>,
    extra: <div className="stage-pick"><select aria-label="Fingerprint day" value={focus < 0 ? '' : moment} onChange={event => s.put?.({ moment: event.target.value })}><option value="">All days</option>{days.map(d => <option key={d.date} value={d.date}>{d.date} · {d.total?.toLocaleString('en-US') ?? na}</option>)}</select><Button variant="outline" disabled={focus < 0} onClick={() => s.unfold?.(moment, moment)}>Open day</Button></div>,
    summary: 'Usage fingerprint', head: ['Day', 'Recorded tokens'], rows: days.map(d => [d.date, said(d)]) };
}

type Entry = { group: string; name: string; /** What the keys spell. */ big: string; from: string; to: string; note: string };
/** One record in large keys, over the calendar that shows its days. */
function board(s: Scope, first: string, last: string, cells: Map<string, Map<LocalLogTool, bigint>>, entry: Entry, more: Pick<Layout, 'side' | 'extra' | 'summary' | 'rows'>): Layout {
  const { w, h } = s, ph = phone(w), l = ph || !more.side ? 0 : 246, W = w - l, n = span(first, last), lead = weekdayOf(first), cols = Math.ceil((n + lead) / 7), bands = ph && cols > 30 ? 3 : 1, across = Math.ceil(cols / bands), p = px(Math.min((W - (ph ? 22 : 44)) / across, ph ? 14 : 20, h * .42 / 7 / bands)), head = ph ? 16 : 20, calendarHigh = bands * (7 * p + head) + (bands - 1) * 4, own = new Map<LocalLogTool, bigint>();
  for (let d = entry.from; d <= entry.to; d = addDays(d, 1)) for (const [tool, v] of cells.get(d) ?? []) own.set(tool, (own.get(tool) ?? 0n) + v);
  const { out, columns } = pixels(entry.big, letters), on = out.filter(q => q.on).sort((a, b) => a.x - b.x || a.y - b.y), room = h - calendarHigh - (ph ? 50 : 88); let best = { pitch: 1, across: columns + 4 };
  for (let c = Math.max(ph ? 22 : 26, columns + 4); c < Math.max(columns + 22, ph ? 23 : 27); c++) { const pitch = px(Math.min((W - (ph ? 16 : 36)) / c, room / 9)); if (pitch > best.pitch) best = { pitch, across: c }; }
  const { pitch } = best, size = side(pitch), x0 = l + (W - best.across * pitch) / 2, free = h - calendarHigh - 9 * pitch, y0 = ph ? 30 : Math.max(40, (free - 14) / 2 + 10), ox = Math.floor((best.across - columns) / 2), targets: Target[] = [], bed: Place[] = [], labels: Label[] = [{ id: 'record', x: l + W / 2, y: y0 - (ph ? 22 : 27), ax: .5, look: 'title', node: <><b>{entry.name}</b> <small>{entry.note}</small></> }], hits: Hit[] = [];
  rack(bed, x0, y0, best.across, 9, pitch);
  const order = allTools.filter(t => (own.get(t) ?? 0n) > 0n), split = apportion(order.map(t => own.get(t)!), on.length), inks = order.flatMap((t, i) => Array.from({ length: split[i]! }, () => tint(t)));
  on.forEach((q, i) => targets.push({ id: `n${i}`, x: x0 + (q.x + ox + .5) * pitch, y: y0 + (q.y + 1.5) * pitch, s: size, ink: inks[i] ?? 'other' }));
  const totals = new Map([...cells].map(([d, c]) => [d, sum(c.values())])), most = biggest([...totals.values()]) || 1n, small = side(p), cx = l + (W - across * p) / 2, cy = h - calendarHigh - (ph ? 6 : 14); let seen = '', clear = -1;
  for (let i = 0; i < n; i++) {
    const date = addDays(first, i), z = i + lead, column = Math.floor(z / 7), band = Math.floor(column / across), x = cx + column % across * p, y = cy + band * (7 * p + head + 4) + head + z % 7 * p, cell = cells.get(date), v = totals.get(date) ?? 0n, inside = date >= entry.from && date <= entry.to, tool = cell ? leader(cell) : null;
    bed.push({ x: x + p / 2, y: y + p / 2, s: small });
    if (tool) targets.push({ id: date, x: x + p / 2, y: y + p / 2, s: small, ink: tint(tool), a: inside ? 1 : .1 + .24 * ratio(v, most), ...(inside && entry.from === entry.to ? { outline: 'peak' } : {}), key: `tool:${tool}`, tool });
    hits.push({ area: { x, y, w: p, h: p }, run: () => s.unfold?.(inside ? entry.from : date, inside ? entry.to : date), tip: () => <><TipTitle>{dayName(date)}</TipTitle>{cell && cell.size > 1 && toolRows(cell, unitOf(s))}<TipRow strong={!!cell && cell.size > 1} name="Tokens" value={v > 0n ? exact.format(v) : 'No saved usage'} /></> });
    const month = date.slice(0, 7), left = x + (z % 7 ? p : 0) + 1, spot = band * 10_000 + left;
    if (month !== seen && (date.endsWith('-01') || i === 0 && Number(date.slice(8)) < 20)) { seen = month; if (spot > clear && left < w - 24) { labels.push({ id: `x${month}`, x: left, y: cy + band * (7 * p + head + 4) + 1, look: 'axis', node: monthName(date) }); clear = spot + 26; } }
  }
  return { targets, bed, lines: [], labels, hits, sort: 'records', need: ph ? 300 : 330, amounts: own, caption: <><b>{entry.name}</b>, {entry.note}</>, head: ['Record', 'Days'], ...more };
}
const upper = (date: string) => monthDay(date).toUpperCase(), days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
const longMonth = (date: string) => new Date(at(date)).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
/** The best days and the first days of the year. */
export function yearRecords(s: Scope): Layout {
  const { w, h, year } = s, { cells } = yearDays(s);
  if (!year?.available || !cells.size) return none(w, h, noUsage);
  const first = year.startDate, last = year.endDate, totals = new Map([...cells].map(([d, c]) => [d, sum(c.values())])), dates = [...totals.keys()].sort(), list: Entry[] = bests(totals, first, last).map(b => ({ group: 'Bests', name: b.name, big: b.name === 'Longest streak' ? `${b.days} ${b.days === 1 ? 'DAY' : 'DAYS'}` : compactCount(b.tokens), from: b.from, to: b.to, note: range(b.from, b.to) }));
  const months = new Map<string, bigint>(); for (const [d, v] of totals) months.set(d.slice(0, 7), (months.get(d.slice(0, 7)) ?? 0n) + v);
  const [month, v] = [...months].reduce((a, b) => b[1] > a[1] ? b : a), from = `${month}-01` < first ? first : `${month}-01`, end = addDays(`${month}-28`, 4).slice(0, 8), to = addDays(`${end}01`, -1) > last ? last : addDays(`${end}01`, -1);
  list.push({ group: 'Bests', name: 'Busiest month', big: compactCount(v), from, to, note: longMonth(from) });
  const add = (name: string, date: string | undefined) => { if (date) list.push({ group: 'Firsts', name, big: upper(date), from: date, to: date, note: monthDay(date) }); };
  // The saved year may start in the middle of older usage. A first day at its start proves nothing.
  if (dates[0]! > first) { add('First recorded day', dates[0]); for (const tool of allTools) { const own = dates.find(d => cells.get(d)!.has(tool)); if (own && own !== dates[0]) add(`First day with ${localLogToolNames[tool]}`, own); } }
  add('First day over 100M', dates.find(d => totals.get(d)! >= 100_000_000n));
  for (const [name, goal] of [['1B tokens', 10n ** 9n], ['10B tokens', 10n ** 10n]] as const) { let all = 0n; add(name, dates.find(d => (all += totals.get(d)!) >= goal)); }
  const index = Math.min(s.spot?.record ?? 0, list.length - 1), entry = list[index]!;
  return board(s, first, last, cells, entry, { summary: 'Records of the year', rows: list.map(e => [e.name, `${e.big}, ${e.note}`]), extra: <Button className="stage-key" variant="outline" onClick={() => s.unfold?.(entry.from, entry.to)}>Open {entry.from === entry.to ? 'day' : 'days'}</Button>,
    side: { kind: 'list', at: 'start', width: 222, node: <>{['Bests', 'Firsts'].map(group => { const own = list.filter(e => e.group === group); return own.length ? <div key={group}><h2>{group}</h2><div className="side-list">{own.map(e => <button key={e.name} type="button" aria-pressed={e === entry} onClick={() => s.put?.({ record: list.indexOf(e) })}><span>{e.name}</span><b>{e.name === 'Longest streak' ? days(span(e.from, e.to)) : e.group === 'Firsts' ? e.note : e.big}</b></button>)}</div></div> : null; })}</> } });
}
export const recordName = (m: Milestone) => Object.hasOwn(localLogToolNames, m.name) ? `First ${localLogToolNames[m.name as LocalLogTool]}` : m.name;
/** The steps that the shown period reached, one after the other. */
export function periodRecords(s: Scope): Layout {
  const { w, h, view } = s, all = daysOf(s), list = milestones(all), found = list.findIndex(m => m.name + m.date === s.spot?.moment), index = found < 0 ? list.length - 1 : found, m = list[index];
  if (!m) return none(w, h, 'No recorded activity');
  const first = Object.hasOwn(localLogToolTints, m.name), cells = new Map(all.filter(d => d.total).map(d => [d.date, d.tools])), entry: Entry = { group: '', name: recordName(m), big: first ? upper(m.date) : `${m.count} ${m.count === 1 ? 'DAY' : 'DAYS'}`, from: m.from, to: m.date, note: range(m.from, m.date) }, ties: ReactNode = m.ties.length > 0 && <Button variant="outline" onClick={() => s.open({ title: recordName(m), label: 'Tied dates', content: <ul>{[m.date, ...m.ties].map(date => <li key={date}>{date}</li>)}</ul> })}>Ties</Button>;
  return board(s, view.startDate, view.endDate, cells, entry, { summary: 'Personal records in this period', rows: list.map(x => [x.date, `${recordName(x)} · ${x.count}`]),
    extra: <div className="stage-pick"><select aria-label="Personal record" value={m.name + m.date} onChange={event => s.put?.({ moment: event.target.value })}>{list.map(x => <option key={x.name + x.date} value={x.name + x.date}>{recordName(x)} · {x.date}</option>)}</select><Button variant="outline" onClick={() => s.unfold?.(m.from, m.date)}>Open days</Button>{ties}</div> });
}
