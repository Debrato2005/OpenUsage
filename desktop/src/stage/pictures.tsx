import type { ReactNode } from 'react';
import type { LocalSession } from '../contracts';
import { Mark } from '../detail-panel';
import { dollars, monthDay } from '../local-usage';
import { allTools, localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../usage-format';
import { typeGroups } from '../report/flow-map';
import { apportion, groupsOf, isOther, tokensOf, type Group } from '../report/groups';
import { duration, minutesOf, sessionKey } from '../report/session-field';
import { TipRow, TipTitle, percentText } from '../viz';
import { addDays, at, span, toolOf, weekdayOf, type Facts } from './facts';
import type { Line, Place, Target } from './field';
import { around, biggest, columns, dayName, exact, hourName, inZone, laneText, leader, monthName, nameOf, peakOf, plainInk, rampOf, ratio, short, type Bar } from './kit';
import { keysFor, larger, level, px, rack, side, unitFor } from './keys';
import type { Unit } from './measure';
import { amountsOf, lastDay, na, none, noUsage, oneKey, partsOf, phone, range, source, sum, tint, toolRows, unitOf, type Hit, type Label, type Layout, type Part, type Scope } from './scenes';
import { shared } from './side';

export type By = 'model' | 'tool' | 'project' | 'type' | 'weekday';
/** The exact count of the picture and its days, for the display under the board. */
export const shown = (s: Scope, all: bigint, u: Unit) => <><b>{u.exact(all)}</b> {u.word}, {range(s.view.startDate, s.cut ?? s.view.endDate)}</>;

/** The groups of a cut. A selection that the logs do not split stays one group and says so. */
function groupsBy({ view, pin }: Scope, by: By, most: number): Group[] {
  const kind = pin?.split(':')[0], split = !(kind === 'model' && (by === 'project' || by === 'type') || kind === 'project' && (by === 'model' || by === 'type'));
  if (!split) return view.tools.map(t => ({ key: `unit:other:${by}`, name: `${{ project: 'Project', type: 'Token type', model: 'Model', tool: 'Tool', weekday: 'Weekday' }[by]} not available`, tool: null, parts: new Map([[t.tool, BigInt(t.totalTokens)]]), members: [] }));
  return (by === 'type' ? typeGroups(view) : groupsOf(view, by, most)).filter(g => tokensOf(g) > 0n);
}
const pinnable = (g: Pick<Group, 'key'>) => !g.key.startsWith('unit:') && g.key !== 'type:unknown' && !g.key.endsWith(':') && !g.key.startsWith('weekday:none');
/** The same part in the days before, on the same scale. */
function priorOf(s: Scope, by: By): Map<string, bigint> | null {
  const p = s.previous;
  if (!p?.available || s.pin && s.pin.split(':')[0] !== 'tool') return null;
  if (by === 'model') return new Map(p.models.filter(m => m.totalTokens !== null).map(m => [`model:${m.tool}:${m.model}`, BigInt(m.totalTokens!)]));
  if (by === 'tool') return new Map(p.tools.map(t => [`tool:${t.tool}`, BigInt(t.totalTokens)]));
  if (by === 'project') return new Map(p.projects.map(x => [`project:${x.tool}:${x.project}`, BigInt(x.totalTokens)]));
  return null;
}
type Lane = { id: string; key: string; name: string; tokens: bigint; parts: Part[]; prior?: bigint; dim?: boolean; note?: string };
/** Lanes of keys on one scale. The white line shows the days before. */
function lanes(s: Scope, u: Unit, name: string, list: Lane[], caption: ReactNode, summary: string): Layout {
  const { w, h } = s, ph = phone(w), n = list.length, l = ph ? 126 : 152, right = 16, W = w - l - right, H = h - 32, all = sum(list.map(g => g.tokens)), most = s.hold(`lanes:${name}`, biggest(list.flatMap(g => [g.tokens, g.prior ?? 0n])) || 1n);
  let unit = s.hold(`lanes:${name}:unit`, unitFor(name === 'race' ? most : all || 1n, ph ? 520 : 580)), best = { deep: 1, pitch: 0 };
  for (let round = 0; round < 40; round++, unit = larger(unit)) {
    best = { deep: 1, pitch: 0 };
    for (let deep = 1; deep <= 12; deep++) { const pitch = px(Math.min(H / (n * deep + (n - 1) * Math.min(1.8, .5 + deep * .3)), W / Math.ceil(ratio(most, unit) / deep || 1), 36)); if (pitch > best.pitch) best = { deep, pitch }; }
    if (best.pitch >= (ph ? 6 : 8)) break;
  }
  const { deep, pitch } = best, size = side(pitch), across = Math.max(1, Math.floor(W / pitch)), high = deep * pitch, gap = n > 1 ? Math.min((H - n * high) / (n - 1), high * .9 + 14) : 0, y0 = 16 + (H - n * high - (n - 1) * gap) / 2;
  const targets: Target[] = [], bed: Place[] = [], lines: Line[] = [], labels: Label[] = [], hits: Hit[] = [], days = span(s.view.startDate, s.view.endDate);
  list.forEach((g, k) => {
    const y = y0 + k * (high + gap), own = apportion(g.parts.map(p => p.tokens), keysFor(g.tokens, unit)), run = pinnable(g) ? () => s.toggle(g.key) : undefined; let i = 0;
    rack(bed, l, y, across, deep, pitch);
    g.parts.forEach((p, j) => { for (let e = 0; e < own[j]!; e++, i++) targets.push({ id: `${g.key}${i}`, x: l + (Math.floor(i / deep) + .5) * pitch, y: y + (deep - i % deep - .5) * pitch, s: size, ink: p.ink, a: g.dim ? .54 : 1, key: p.key, tool: p.tool }); });
    if (g.prior && g.prior > 0n) { const x = l + Math.ceil(keysFor(g.prior, unit) / deep) * pitch; lines.push({ kind: 'line', a: [x, y - 3], b: [x, y + high + 3], ink: 'strong', width: 2 }); }
    hits.push({ area: { x: l - 2, y: y - 3, w: across * pitch + 4, h: high + 6 }, quiet: true, run, tip: () => <><TipTitle><bdi>{g.name}</bdi></TipTitle>{g.note ? <TipRow name={g.note} value="" /> : <>{g.parts.length > 1 || name === 'race' ? [...g.parts].sort((a, b) => b.tokens > a.tokens ? 1 : -1).slice(0, 8).map(p => <TipRow key={p.key} ink={p.ink} name={<bdi>{p.name}</bdi>} value={u.exact(p.tokens)} />) : null}<TipRow strong={g.parts.length > 1} name={u.Word} value={u.exact(g.tokens)} />{name !== 'race' && <TipRow name="Share" value={percentText(g.tokens, all)} />}{g.prior !== undefined && <TipRow name={`Prior ${days} ${days === 1 ? 'day' : 'days'}`} value={u.exact(g.prior)} />}</>}</> });
    labels.push({ id: g.id, x: 14, y: y + high / 2, ay: .5, look: 'lane', width: l - 24, ...(run ? { focus: g.key, pin: g.key } : {}), node: laneText(g.name, g.note ?? (name === 'race' ? u.compact(g.tokens) : `${u.compact(g.tokens)}, ${percentText(g.tokens, all)}`), high + gap, g.note ?? u.compact(g.tokens)) });
  });
  return { targets, bed, lines, labels, hits, sort: name, caption, summary, head: ['Group', u.Word], rows: list.map(g => [g.name, g.note ?? u.exact(g.tokens)]), unit: <>{oneKey(unit, u)}{list.some(g => g.prior) && <><i className="unit-mark" />Prior {days} {days === 1 ? 'day' : 'days'}</>}</> };
}
export function parts(s: Scope, by: By): Layout {
  const { w, h, view } = s, u = unitOf(s), all = sum(view.tools.map(t => BigInt(t.totalTokens)));
  if (all === 0n && s.cut === undefined) return none(w, h, noUsage);
  const room = Math.max(4, Math.min(12, Math.floor((h - 32) / 30))), found = groupsBy(s, by, room), prior = priorOf(s, by), short = by === 'project' ? shared(view.projects.map(p => p.project)) : 0;
  // A replay keeps every lane, so a part that has not started yet has an empty one.
  const list = s.hold(`groups:${by}`, found).map(g => found.find(f => f.key === g.key) ?? { ...g, parts: new Map() });
  for (const g of found) if (!list.some(x => x.key === g.key)) list.push(g);
  const lane = (g: Group): Lane => {
    const ink = by === 'model' ? isOther(g) || g.key.startsWith('unit:') ? 'other' : s.ink(g.key) : null, before = prior?.get(g.key), plain = by === 'project' && !g.key.startsWith('unit:') && !g.key.endsWith(':') ? g.name.slice(short) : g.name;
    return { id: `${by}:${g.key}`, key: g.key, name: plain, tokens: tokensOf(g), parts: allTools.flatMap(tool => { const v = g.parts.get(tool); return v ? [{ key: g.key, name: localLogToolNames[tool], tool, tokens: v, ink: ink ?? (s.pin?.startsWith('model:') ? s.ink(s.pin) : tint(tool)) }] : []; }), ...(before !== undefined && pinnable(g) ? { prior: before } : {}) };
  };
  const rows = list.map(lane);
  if (by !== 'weekday') rows.sort((a, b) => Number(a.key.startsWith('unit:')) - Number(b.key.startsWith('unit:')) || (b.tokens > a.tokens ? 1 : b.tokens < a.tokens ? -1 : 0));
  return lanes(s, u, by, rows, shown(s, all, u), `${u.Word} by ${by}`);
}
/** This period against the days before it, on one scale. */
export function race(s: Scope): Layout {
  const { w, h, view, previous } = s, u = unitOf(s), own = partsOf(view, s.ink), now = sum(own.map(p => p.tokens)), length = span(view.startDate, view.endDate), days = `${length} ${length === 1 ? 'day' : 'days'}`, day = s.cut ? Math.max(1, span(view.startDate, s.cut)) : length;
  if (!own.length && s.cut === undefined) return none(w, h, noUsage);
  const before = previous?.available && previous.tools.length ? partsOf(previous, s.ink) : null, then = before && sum(before.map(p => p.tokens));
  return { ...lanes(s, u, 'race', [{ id: 'race:now', key: 'unit:now', name: 'This period', tokens: now, parts: own }, { id: 'race:before', key: 'unit:before', name: `${days} before`, tokens: then ?? 0n, parts: before ?? [], dim: true, ...(then === null ? { note: na } : {}) }],
    then === null ? <>{na}</> : <>{now === then ? 'Level' : <>{now > then ? 'Ahead' : 'Behind'} by <b>{u.exact(now > then ? now - then : then - now)}</b> {u.word}</>}, day {day} of {length}</>, `${u.Word} in this period and in the ${days} before`), sort: 'race' };
}

/** The parts of each saved day: its models where the day is read, and one part for the rest of each tool. */
function dayParts(s: Scope) {
  const { view, facts, pin } = s, kind = pin?.split(':')[0], out = new Map<string, Part[]>();
  for (const b of view.buckets) {
    if (b.startDate < view.startDate || b.startDate > view.endDate) continue;
    const fact = facts.days.get(b.startDate), models = kind === 'project' || !fact ? [] : fact.models.filter(m => m.tool === b.tool && m.tokens > 0n && (kind !== 'model' || m.key === pin)), rest = BigInt(b.totalTokens) - sum(models.map(m => m.tokens)), own = out.get(b.startDate) ?? [];
    own.push(...models.map((m): Part => ({ key: m.key, name: nameOf(m.key), tool: b.tool, tokens: m.tokens, ink: s.ink(m.key) })), ...(rest > 0n ? [{ key: `tool:${b.tool}`, name: models.length ? `${localLogToolNames[b.tool]}, no model` : localLogToolNames[b.tool], tool: b.tool, tokens: rest, ink: models.length ? 'other' : tint(b.tool) }] : []));
    out.set(b.startDate, own);
  }
  return out;
}
const joined = (lists: Part[][]) => { const out = new Map<string, Part>(); for (const p of lists.flat()) { const seen = out.get(p.key); if (seen) seen.tokens += p.tokens; else out.set(p.key, { ...p }); } return [...out.values()].sort((a, b) => allTools.indexOf(a.tool) - allTools.indexOf(b.tool) || a.ink.localeCompare(b.ink) || (a.key < b.key ? -1 : 1)); };
export function days(s: Scope, shape: 'columns' | 'ring'): Layout {
  const { w, h, view, facts } = s, u = unitOf(s), all = sum(view.tools.map(t => BigInt(t.totalTokens)));
  if (u.value && !facts.daysReady) return none(w, h, facts.failed ? na : 'Loading…');
  if (all === 0n && s.cut === undefined) return none(w, h, u.value && s.missing ? na : noUsage);
  const length = span(view.startDate, view.endDate), step = length > 100 ? 7 : 1, n = Math.ceil(length / step), own = dayParts(s), unit = step === 1 ? 'day' : 'week';
  const bars = Array.from({ length: n }, (_, k): Bar => {
    const from = addDays(view.startDate, k * step), to = lastDay(from, step, view.endDate), dates = Array.from({ length: span(from, to) }, (_, i) => addDays(from, i)), list = joined(dates.map(d => own.get(d) ?? []));
    return { id: from, name: step === 1 ? `${dayName(from)}${from === s.today ? ', so far' : ''}` : range(from, to), axis: n <= 9 ? new Date(at(from)).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }) : monthDay(from), parts: list, total: sum(list.map(p => p.tokens)), run: () => s.select(from, to), ...(dates.some(d => s.gaps?.has(d)) ? { note: na } : {}) };
  });
  const open = (bar: Bar) => () => s.open({ label: `${bar.name} details`, title: bar.name, content: <dl className="detail-rows"><dt>{u.Word}</dt><dd>{u.exact(bar.total)}</dd>{bar.parts.map(p => <span className="detail-row-pair" key={p.key}><dt><bdi>{p.name}</bdi></dt><dd>{u.exact(p.tokens)}</dd></span>)}{source(view)}</dl> });
  const picture = shape === 'ring' ? around(s, u, bars, { hub: { id: 'hub', text: [u.compact(all), `${length} ${length === 1 ? 'day' : 'days'}`] } }) : columns(s, u, bars, { average: unit, peak: open });
  return { ...picture, sort: shape, caption: shown(s, all, u), summary: `${u.Word} per ${unit}, ${view.startDate} to ${view.endDate}`, head: [step === 1 ? 'Day' : 'Week', u.Word], rows: bars.map(b => [step === 1 ? b.id : `${b.id} to ${lastDay(b.id, step, view.endDate)}`, b.parts.length ? u.exact(b.total) : na]) };
}

export type MapRow = 'model' | 'project' | 'tool';
/** Two real questions at once: which row, and when. Each cell has its own rack, so a fuller one holds more. */
export function map(s: Scope, row: MapRow): Layout {
  const { w, h, view, facts, column } = s, u = unitOf(s);
  if (!view.tools.some(t => BigInt(t.totalTokens) > 0n) && s.cut === undefined) return none(w, h, noUsage);
  if ((row !== 'tool' || u.value) && !facts.daysReady) return none(w, h, facts.failed ? na : 'Loading…');
  // The own days of each tool come from the view. The models and the projects come from the day facts.
  const cells = new Map<string, Map<string, bigint>>(), names = s.hold(`map:${row}`, new Map<string, { name: string; tool: LocalLogTool }>()), end = at(view.endDate), week = 7 * 86_400_000;
  const weeks = Math.max(1, Math.ceil((end - at(view.startDate) + 86_400_000) / week)), keyOf = (date: string) => column === 'weekday' ? String(weekdayOf(date)) : column === 'month' ? date.slice(0, 7) : String(Math.floor((end - at(date)) / week));
  const add = (key: string, name: string, tool: LocalLogTool, date: string, tokens: bigint) => { if (tokens <= 0n) return; names.set(key, { name, tool }); const own = cells.get(key) ?? new Map<string, bigint>(), k = keyOf(date); own.set(k, (own.get(k) ?? 0n) + tokens); cells.set(key, own); };
  for (const b of view.buckets) {
    const total = BigInt(b.totalTokens);
    if (row === 'tool') { add(`tool:${b.tool}`, localLogToolNames[b.tool], b.tool, b.startDate, total); continue; }
    const fact = facts.days.get(b.startDate), own = (row === 'model' ? fact?.models : fact?.projects)?.filter(p => p.tool === b.tool && (!s.pin?.startsWith('model:') && !s.pin?.startsWith('project:') || s.pin === p.key)) ?? [];
    let rest = total;
    for (const p of own) { add(p.key, nameOf(p.key), p.tool, b.startDate, p.tokens); rest -= p.tokens; }
    // A tool that reports no model or project for these tokens has its own row, so no token is lost.
    add(`unit:unknown:${b.tool}`, localLogToolNames[b.tool], b.tool, b.startDate, rest);
  }
  const totalOf = (key: string) => sum(cells.get(key)?.values() ?? []), tools = allTools.filter(t => view.tools.some(v => v.tool === t));
  const order = s.hold(`map:${row}:order`, [...names.keys()].sort((a, b) => Number(a.startsWith('unit:')) - Number(b.startsWith('unit:')) || (row === 'model' ? tools.indexOf(names.get(a)!.tool) - tools.indexOf(names.get(b)!.tool) : 0) || (totalOf(b) > totalOf(a) ? 1 : totalOf(b) < totalOf(a) ? -1 : a < b ? -1 : 1)));
  const keys = column === 'weekday' ? short.map((_, i) => String(i)) : column === 'week' ? Array.from({ length: weeks }, (_, i) => String(weeks - 1 - i)) : [...new Set(Array.from({ length: span(view.startDate, view.endDate) }, (_, i) => addDays(view.startDate, i).slice(0, 7)))];
  if (!order.length || !keys.length) return none(w, h, na);
  const ph = phone(w), l = ph ? 126 : 152, top = 16, foot = ph ? 28 : 44, W = w - l - 16, H = h - top - foot, room = Math.max(2, Math.floor(H / (ph ? 26 : 30))), listed = order.length > room ? order.slice(0, room - 1) : order, rest = order.slice(listed.length), rows = listed.length + (rest.length ? 1 : 0);
  const merged = (list: string[]) => { const out = new Map<string, bigint>(); for (const key of list) for (const [k, v] of cells.get(key) ?? []) out.set(k, (out.get(k) ?? 0n) + v); return out; }, table = Array.from({ length: rows }, (_, i) => merged(i < listed.length ? [listed[i]!] : rest));
  const all = sum(table.flatMap(line => [...line.values()])), most = s.hold(`map:${row}:most`, biggest(table.flatMap(line => [...line.values()])) || 1n), cw = W / keys.length, ch = H / rows, gx = Math.min(16, cw * .16), gy = Math.min(16, ch * .16);
  let unit = s.hold(`map:${row}:unit`, unitFor(all || most, ph ? 520 : 1180)), best = { wide: 1, deep: 1, pitch: 0 };
  for (let round = 0; round < 40; round++, unit = larger(unit)) {
    const need = keysFor(most, unit); best = { wide: 1, deep: 1, pitch: 0 };
    for (let wide = 1; wide <= 30; wide++) { const deep = Math.ceil(need / wide), pitch = px(Math.min((cw - gx) / wide, (ch - gy) / deep, 34)); if (pitch > best.pitch) best = { wide, deep, pitch }; }
    if (best.pitch >= (ph ? 5 : 7.5)) break;
  }
  const { pitch } = best, size = side(pitch), wide = Math.max(best.wide, Math.floor((cw - gx) / pitch)), deep = Math.max(best.deep, Math.floor((ch - gy) / pitch)), absent = row === 'model' ? 'Model not available' : 'Project not available', cut = row === 'project' ? shared([...names].filter(([key]) => !key.startsWith('unit:')).map(([, n]) => n.name)) : 0;
  const cellName = (k: string) => column === 'weekday' ? short[Number(k)]! : column === 'month' ? new Date(at(`${k}-01`)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC', ...(keys.length > 12 ? { year: '2-digit' } : {}) }) : monthDay(new Date(Math.max(at(view.startDate), end - Number(k) * week - 6 * 86_400_000)).toISOString().slice(0, 10));
  const targets: Target[] = [], bed: Place[] = [], labels: Label[] = [], hits: Hit[] = [];
  table.forEach((line, i) => {
    const key = listed[i] ?? 'unit:other', about = listed[i] ? names.get(key)! : null, known = !key.startsWith('unit:'), name = about ? known ? about.name.slice(cut) : about.name : `${rest.length} more`, ink = !known ? 'other' : row === 'model' ? s.ink(key) : tint(about!.tool), y = top + ch * i + (ch - deep * pitch) / 2, total = sum(line.values()), unknown = key.startsWith('unit:unknown');
    labels.push({ id: `${row}:${key}`, x: 14, y: y + deep * pitch / 2, ay: .5, look: 'lane', width: l - 24, ...(known ? { focus: key, pin: key } : {}), name: `${about?.name ?? name}${unknown ? `, ${absent.toLowerCase()}` : ''}: ${u.exact(total)} ${u.word}`, node: laneText(name, unknown ? absent : u.compact(total), ch, u.compact(total)) });
    keys.forEach((k, j) => {
      const x = l + cw * j + (cw - wide * pitch) / 2, v = line.get(k) ?? 0n, count = keysFor(v, unit);
      rack(bed, x, y, wide, deep, pitch);
      for (let q = 0; q < count; q++) targets.push({ id: `${key}:${k}:${q}`, x: x + (q % wide + .5) * pitch, y: y + (deep - Math.floor(q / wide) - .5) * pitch, s: size, ink, ...(known ? { key, tool: about!.tool } : {}) });
      hits.push({ area: { x: x - 2, y: y - 2, w: wide * pitch + 4, h: deep * pitch + 4 }, run: known ? () => s.toggle(key) : undefined, tip: () => <><TipTitle>{about?.name ?? name}, {cellName(k)}</TipTitle>{unknown && <TipRow name={absent} value="" />}<TipRow {...(about ? { ink } : {})} name={u.Word} value={line.has(k) ? u.exact(v) : u.value ? na : 'No saved usage'} />{line.has(k) && <TipRow name="Share of row" value={percentText(v, total)} />}</> });
    });
  });
  const stride = Math.max(1, Math.ceil((column === 'weekday' ? 28 : 46) / cw));
  keys.forEach((k, j) => {
    if (j % stride) return;
    const v = sum(table.map(line => line.get(k) ?? 0n)), x = l + cw * (j + .5), two = !ph && cw >= 58;
    labels.push({ id: `c:${column}:${k}`, x, y: h - foot + 6, ax: .5, look: 'axis', ...(column === 'weekday' ? { focus: `weekday:${k}` } : {}), node: cellName(k) });
    if (two && v > 0n) labels.push({ id: `t:${column}:${k}`, x, y: h - foot + 22, ax: .5, look: 'axis', node: u.compact(v) });
  });
  return { targets, bed, lines: [], labels, hits, sort: `${row}:${column}`, caption: shown(s, all, u), unit: oneKey(unit, u), summary: `${u.Word} by ${row} and ${column}`, head: ['Row and column', u.Word], rows: table.flatMap((line, i) => keys.flatMap((k): [string, string][] => line.has(k) ? [[`${listed[i] ? names.get(listed[i]!)!.name : 'Other'}, ${cellName(k)}`, u.exact(line.get(k)!)]] : [])) };
}

type Cell = Map<LocalLogTool, bigint>;
/** Hours by tool. Only some tools report hours, and the logs do not split an hour by model or project. */
export function hoursOf(s: Scope, slots: number, slot: (h: Facts['hours'][number]) => number) {
  const u = unitOf(s), { facts, pin } = s, tools = s.view.tools.map(t => t.tool), only = pin && ['tool', 'model', 'project'].includes(pin.split(':')[0]!) ? toolOf(pin) : null;
  const own = facts.hours.filter(h => tools.includes(h.tool) && (!only || h.tool === only) && h.tokens > 0n && (!s.cut || h.date <= s.cut)), all = sum(own.map(h => h.tokens)), cells: Cell[] = Array.from({ length: slots }, () => new Map());
  for (const h of own) { const cell = cells[slot(h)]!; cell.set(h.tool, (cell.get(h.tool) ?? 0n) + h.tokens); }
  const reported = new Set(own.map(h => h.tool)), silent = tools.filter(t => (!only || t === only) && !reported.has(t)), mixed = pin !== null && pin.split(':')[0] !== 'tool' && only !== null;
  const caption = <>{all > 0n && shown(s, all, u)}{!facts.hoursReady && !facts.failed && <Mark>Incomplete</Mark>}{facts.failed && <Mark>Not available</Mark>}{mixed && reported.size > 0 && <span className="stage-note">All of {localLogToolNames[only!]}</span>}{facts.hoursReady && s.cut === undefined && silent.length > 0 && <span className="stage-note">{silent.map(t => localLogToolNames[t]).join(', ')}: {na}</span>}</>;
  return { all, cells, caption, tools: allTools.filter(t => reported.has(t)) };
}
const cellParts = (cell: Cell): Part[] => allTools.flatMap(tool => { const v = cell.get(tool); return v ? [{ key: `tool:${tool}`, name: localLogToolNames[tool], tool, tokens: v, ink: tint(tool) }] : []; });
const cellTotal = (cell: Cell) => sum(cell.values());
const cellTip = (title: string, cell: Cell, all: bigint, u: Unit) => <><TipTitle>{title}</TipTitle>{cell.size ? <>{toolRows(cell, u)}{cell.size > 1 && <TipRow strong name="Total" value={u.exact(cellTotal(cell))} />}<TipRow name="Share" value={percentText(cellTotal(cell), all)} /></> : <TipRow name="No saved usage" value="" />}</>;

export function clock(s: Scope): Layout {
  const { w, h } = s, u = unitOf(s), { all, cells, caption } = hoursOf(s, 24, x => x.hour);
  if (all === 0n && s.cut === undefined) return none(w, h, caption);
  const bars = cells.map((cell, k): Bar => ({ id: String(k), name: `${hourName(k)} to ${hourName((k + 1) % 24)}`, axis: hourName(k), parts: cellParts(cell), total: cellTotal(cell) })), peak = bars[peakOf(bars)]!;
  const open = () => s.open({ label: 'Busiest hour details', title: peak.axis, content: <dl className="detail-rows"><dt>{u.Word}</dt><dd>{u.exact(peak.total)}, {percentText(peak.total, all)} of the hours reported</dd>{peak.parts.map(p => <span className="detail-row-pair" key={p.key}><dt>{p.name}</dt><dd>{u.exact(p.tokens)}</dd></span>)}{source(s.view)}</dl> });
  const picture = around(s, u, bars, { clock: true, hub: { id: 'peak', name: `Busiest hour ${peak.axis}: ${u.exact(peak.total)} ${u.word}`, run: open } }), ph = phone(w), edge = ph ? 10 : 22;
  const quads = ([['Night', 0, 1, 0], ['Morning', 6, 1, 1], ['Afternoon', 12, 0, 1], ['Evening', 18, 0, 0]] as const).map(([name, from, ax, ay]): Label => { const v = sum(bars.slice(from, from + 6).map(b => b.total)); return { id: `q:${name}`, x: ax ? w - edge : edge, y: ay ? h - edge : edge, ax, ay, look: 'quad', node: <><b>{name}</b><small>{v > 0n ? `${ph ? '' : `${u.compact(v)}, `}${percentText(v, all)}` : na}</small></> }; });
  return { ...picture, labels: [...picture.labels, ...quads], amounts: amountsOf(cells), caption, summary: `${u.Word} by hour of the day`, head: ['Hour', u.Word], rows: bars.map(b => [b.axis, b.total > 0n ? u.exact(b.total) : na]) };
}
/** The hours of the week as a grid, with the sum of each hour above it. */
export function week(s: Scope): Layout {
  const { w, h } = s, u = unitOf(s), { all, cells, caption, tools } = hoursOf(s, 168, x => x.weekday * 24 + x.hour);
  if (all === 0n && s.cut === undefined) return none(w, h, caption);
  const ph = phone(w), most = s.hold('week', biggest(cells.map(cellTotal)) || 1n), l = ph ? 34 : 48, right = ph ? 10 : 64, foot = 24, pitch = px(Math.min((w - l - right) / 24, (h - foot) * .5 / 7)), x0 = l + (w - l - right - 24 * pitch) / 2, below = h - foot - 7 * pitch, size = side(pitch);
  const hours = Array.from({ length: 24 }, (_, k) => { const out: Cell = new Map(); for (let d = 0; d < 7; d++) for (const [tool, v] of cells[d * 24 + k]!) out.set(tool, (out.get(tool) ?? 0n) + v); return out; }), high = s.hold('week:hours', biggest(hours.map(cellTotal)) || 1n), top = ph ? 22 : 32, room = Math.max(12, below - top - (ph ? 12 : 20));
  const fit = (k: number) => { const p = px(pitch / k), rows = Math.max(1, Math.floor(room / p)); let unit = unitFor(high, k * rows); while (Math.ceil(keysFor(high, unit) / k) > rows) unit = larger(unit); const used = Math.ceil(keysFor(high, unit) / k); return { k, p, rows, unit, score: used / rows - .45 * Math.abs(Math.log(p / (ph ? 6 : 12))) }; };
  const { k: m, p, rows: most1, unit } = s.hold('week:fit', [1, 2, 3, 4].map(fit).filter(f => f.rows > 2).sort((a, b) => b.score - a.score)[0] ?? fit(1)), rows = Math.min(most1, Math.ceil(keysFor(high, unit) / m) + 3), up = (most1 - rows) * p / 2, base = top + room - up, y0 = below - up;
  const targets: Target[] = [], bed: Place[] = [], labels: Label[] = [], hits: Hit[] = [], plain = s.colour === 'tokens', one = plainInk(s), own = side(p), pinned = s.pin?.startsWith('model:') ? one : null, busiest = biggest(hours.map(cellTotal));
  hours.forEach((cell, k) => {
    const x = x0 + k * pitch + (pitch - m * p) / 2, v = cellTotal(cell), list = cellParts(cell), count = keysFor(v, unit), split = apportion(list.map(q => q.tokens), count); let i = 0;
    rack(bed, x, base - rows * p, m, rows, p);
    list.forEach((q, j) => { for (let e = 0; e < split[j]!; e++, i++) targets.push({ id: `h${k},${i}`, x: x + (i % m + .5) * p, y: base - (Math.floor(i / m) + .5) * p, s: own, ink: plain ? one : pinned ?? q.ink, key: q.key, tool: q.tool }); });
    hits.push({ area: { x: x - 1, y: base - rows * p, w: m * p + 2, h: rows * p }, tip: () => cellTip(`All days, ${hourName(k)}`, cell, all, u) });
    if (v === busiest && v > 0n && !labels.some(q => q.id === 'peak')) { const text = u.compact(v), half = text.length * 3.4 + 6; labels.push({ id: 'peak', x: Math.max(half, Math.min(x + m * p / 2, w - half - 2)), y: base - Math.ceil(count / m) * p - 18, ax: .5, look: 'tag', node: <b>{text}</b> }); }
  });
  rack(bed, x0, y0, 24, 7, pitch);
  const daily = short.map((_, d) => sum(cells.slice(d * 24, d * 24 + 24).map(cellTotal)));
  short.forEach((day, d) => {
    // Where a row is lower than a line of text, only every second or third row has its words.
    const named = d % Math.max(1, Math.ceil(11.5 / pitch)) === 0;
    if (named) labels.push({ id: `w${d}`, x: x0 - 9, y: y0 + (d + .5) * pitch, ax: 1, ay: .5, look: 'axis', node: day, focus: `weekday:${d}` });
    if (!ph && named && daily[d]! > 0n) labels.push({ id: `s${d}`, x: x0 + 24 * pitch + 10, y: y0 + (d + .5) * pitch, ay: .5, look: 'axis', node: u.compact(daily[d]!) });
    for (let k = 0; k < 24; k++) {
      const cell = cells[d * 24 + k]!, v = cellTotal(cell), x = x0 + k * pitch, y = y0 + d * pitch, lead = leader(cell);
      if (lead) targets.push({ id: `${d},${k}`, x: x + pitch / 2, y: y + pitch / 2, s: size, ink: plain ? one : pinned ?? tint(lead), a: level(ratio(v, most)), ...(v === most ? { outline: 'peak' } : {}), ...(plain ? { key: 'day' } : { key: `tool:${lead}`, tool: lead }) });
      hits.push({ area: { x, y, w: pitch, h: pitch }, tip: () => cellTip(`${day}, ${hourName(k)}`, cell, all, u) });
    }
  });
  for (let k = 0; k < 24; k += pitch * 3 < 33 ? 6 : 3) labels.push({ id: `x${k}`, x: x0 + (k + .5) * pitch, y: y0 + 7 * pitch + 6, ax: .5, look: 'axis', node: hourName(k) });
  return { targets, bed, lines: [], labels, hits, caption, amounts: amountsOf(cells), unit: <>{rampOf(s, tools, most, u)}<i className="unit-key" />{u.compact(unit)} above</>, summary: `${u.Word} by weekday and hour`, head: ['Weekday', u.Word], rows: short.map((d, i) => [d, daily[i]! > 0n ? u.exact(daily[i]!) : na]) };
}

/** The totals of each day of the year after the tool filter and the pin. A pinned model or project comes from the day facts. */
export function yearDays(s: Scope) {
  const { year: all, facts, pin } = s, kind = pin?.split(':')[0], only = pin && ['tool', 'model', 'project'].includes(kind!) ? toolOf(pin) : s.tool, deep = kind === 'model' || kind === 'project', out = new Map<string, Cell>();
  for (const b of all?.buckets ?? []) {
    if (only && b.tool !== only || s.cut && b.startDate > s.cut) continue;
    let tokens = BigInt(b.totalTokens);
    if (deep) { const fact = facts.days.get(b.startDate); if (!fact) continue; tokens = kind === 'model' ? sum(fact.models.filter(m => m.key === pin).map(m => m.tokens)) : sum(fact.projects.filter(p => p.key === pin).map(p => p.tokens)); }
    if (tokens > 0n) { const cell = out.get(b.startDate) ?? new Map<LocalLogTool, bigint>(); cell.set(b.tool, (cell.get(b.tool) ?? 0n) + tokens); out.set(b.startDate, cell); }
  }
  return { cells: out, partial: deep && !facts.daysReady };
}
export function year(s: Scope): Layout {
  const { w, h, year: from } = s, u = unitOf(s);
  if (!from?.available || !from.buckets.length) return none(w, h, noUsage);
  const { cells, partial } = yearDays(s), start = from.startDate, n = Math.min(366, span(start, from.endDate)), first = weekdayOf(start), cols = Math.ceil((n + first) / 7), ph = phone(w), l = ph ? 32 : 46, head = ph ? 18 : 22, W = w - l - 14, H = h - 16, gap = ph ? 6 : 16;
  let best = { bands: 1, across: cols, pitch: 0 };
  for (let bands = 1; bands <= 5; bands++) { const across = Math.ceil(cols / bands), pitch = px(Math.min(W / across, (H - bands * head - (bands - 1) * gap) / (7 * bands))); if (pitch > best.pitch) best = { bands, across, pitch }; }
  const { bands, across, pitch } = best, size = side(pitch), x0 = l + (W - across * pitch) / 2, high = 7 * pitch + head + gap, y0 = 8 + (H - bands * high + gap) / 2, totals = new Map([...cells].map(([date, cell]) => [date, cellTotal(cell)])), all = sum(totals.values()), most = s.hold('year', biggest([...totals.values()]) || 1n), plain = s.colour === 'tokens', one = plainInk(s), pinned = s.pin?.startsWith('model:') ? one : null;
  const targets: Target[] = [], bed: Place[] = [], labels: Label[] = [], hits: Hit[] = [], rows: [string, string][] = []; let seen = '', clear = -1;
  for (let i = 0; i < n; i++) {
    const date = addDays(start, i), z = i + first, column = Math.floor(z / 7), band = Math.floor(column / across), x = x0 + column % across * pitch, y = y0 + band * high + head + z % 7 * pitch, cell = cells.get(date), v = totals.get(date) ?? 0n, lead = cell ? leader(cell) : null, unknown = partial && !s.facts.days.has(date) || s.gaps?.has(date);
    bed.push({ x: x + pitch / 2, y: y + pitch / 2, s: size });
    if (lead) { targets.push({ id: date, x: x + pitch / 2, y: y + pitch / 2, s: size, ink: plain ? one : pinned ?? tint(lead), a: level(ratio(v, most)), ...(v === most ? { outline: 'peak' } : {}), hit: i, ...(plain ? { key: 'day' } : { key: `tool:${lead}`, tool: lead }) }); rows.push([date, u.exact(v)]); }
    hits.push({ area: { x, y, w: pitch, h: pitch }, run: () => { s.select(date, date); s.go('days'); }, tip: () => <><TipTitle>{dayName(date)}</TipTitle>{cell && cell.size > 1 && toolRows(cell, u)}<TipRow strong={!!cell && cell.size > 1} name={u.Word} value={v > 0n ? u.exact(v) : unknown ? na : 'No saved usage'} /></> });
    const month = date.slice(0, 7), left = x + (z % 7 ? pitch : 0) + 1, place = band * 10_000 + left;
    if (month !== seen && (date.endsWith('-01') || i === 0 && Number(date.slice(8)) < 20)) { seen = month; if (place > clear && left < w - 24) { labels.push({ id: `x${month}`, x: left, y: y0 + band * high + 1, look: 'axis', node: monthName(date) }); clear = place + 26; } }
  }
  for (let band = 0; band < bands; band++) for (const d of [0, 2, 4, 6]) labels.push({ id: `w${band}${d}`, x: x0 - 9, y: y0 + band * high + head + (d + .5) * pitch, ax: 1, ay: .5, look: 'axis', node: short[d] });
  const tools = allTools.filter(t => [...cells.values()].some(cell => cell.has(t)));
  return { targets, bed, lines: [], labels, hits, rows, caption: <><b>{u.exact(all)}</b> {u.word}, {n > 360 ? '1 year' : `${n} days`}{partial && <Mark>{s.facts.failed ? na : 'Incomplete'}</Mark>}</>, unit: rampOf(s, tools, most, u), amounts: amountsOf(cells.values()), summary: `${u.Word} per day, ${from.startDate} to ${from.endDate}`, head: ['Day', u.Word] };
}

const sessionTip = (x: LocalSession, when: string, u: (v: bigint) => string) => <><TipTitle>{when}</TipTitle><TipRow tint={localLogToolTints[x.tool]} name={localLogToolNames[x.tool]} value={u(BigInt(x.totalTokens))} /><TipRow name="Project" value={x.project === null ? na : <bdi>{x.project}</bdi>} /><TipRow name="Duration" value={duration(minutesOf(x))} /><TipRow name="Estimated value" value={x.estimatedValueUsdMicros === null ? na : dollars(x.estimatedValueUsdMicros)} /></>;
/** The saved sessions of the selection. The day reads have all of them, and the view has only the newest. The value view names no tool without an estimate, so the tools of its models and projects count too. */
export function sessionsOf(s: Scope): LocalSession[] {
  const { view, facts, pin } = s, kind = pin?.split(':')[0], tools = new Set([...view.tools, ...view.models, ...view.projects].map(t => t.tool)), list = facts.daysReady && facts.days.size ? [...new Map([...facts.days.values()].flatMap(d => d.sessions).map(x => [sessionKey(x), x])).values()] : view.sessions;
  return list.filter(x => kind === 'project' ? pin === `project:${x.tool}:${x.project ?? ''}` : kind === 'model' ? x.tool === toolOf(pin!) : tools.has(x.tool));
}
const most = 1200;
/** One mark for each session, by its end and its size. */
export function points(s: Scope): Layout {
  const { w, h, view, measure } = s, list = s.records ? s.records.list.filter(x => x.endUtc !== null && Date.parse(x.endUtc) >= s.records!.from && Date.parse(x.endUtc) <= s.records!.to) : sessionsOf(s);
  const read = (x: LocalSession) => measure === 'tokens' ? Number(BigInt(x.totalTokens)) : measure === 'value' ? x.estimatedValueUsdMicros === null ? null : Number(BigInt(x.estimatedValueUsdMicros)) : minutesOf(x);
  const found = [...new Map(list.filter(x => x.endUtc !== null).map(x => [sessionKey(x), x])).values()].map(x => ({ x, v: read(x) })).filter((p): p is { x: LocalSession; v: number } => p.v !== null && p.v > 0).sort((a, b) => Number(BigInt(b.x.totalTokens) - BigInt(a.x.totalTokens))).slice(0, most);
  const hidden = list.length - found.length, caption = <><b>{found.length}</b> {found.length === 1 ? 'session' : 'sessions'}{hidden > 0 && <span className="stage-note">{hidden}: {measure === 'duration' ? 'duration' : measure === 'value' ? 'value' : 'end time'} not available</span>}</>;
  if (!found.length) return none(w, h, caption);
  const x0 = 64, top = 24, base = h - 40, times = found.map(p => Date.parse(p.x.endUtc!)), t0 = Math.min(...times), t1 = Math.max(...times), reach = Math.max(3_600_000, t1 - t0), logs = found.map(p => Math.log10(p.v)), low = Math.floor(Math.min(...logs) * 2) / 2 - .1, high = Math.max(low + 1, Math.ceil(Math.max(...logs) * 2) / 2) + .05, X = (t: number) => x0 + 16 + (t - t0) / reach * Math.max(1, w - x0 - 60), Y = (v: number) => base - 10 - (Math.log10(v) - low) / (high - low) * Math.max(1, base - top - 20);
  // A large session is a cluster of circles. Each session has at least one.
  const all = sum(found.map(p => BigInt(p.x.totalTokens))), spare = most - found.length, text = (v: number) => measure === 'tokens' ? compactCount(BigInt(Math.round(v))) : measure === 'value' ? dollars(BigInt(Math.round(v))) : duration(Math.round(v)), targets: Target[] = [], hits: Hit[] = [];
  const when = (utc: string, o: Intl.DateTimeFormatOptions) => inZone(view.timeZone, o).format(Date.parse(utc)), size = found.length > 260 ? 5 : 7.5;
  for (const p of found) {
    const key = sessionKey(p.x), extra = Math.min(24, Math.floor(ratio(BigInt(p.x.totalTokens), all) * Math.min(spare, 360))), px = X(Date.parse(p.x.endUtc!)), py = Y(p.v), hit = hits.push({ run: () => s.toggle(key), tip: () => sessionTip(p.x, when(p.x.endUtc!, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), v => exact.format(v)) }) - 1;
    for (let j = 0; j <= extra && targets.length < most; j++) { const a = j * 2.39996, r = size * .66 * Math.sqrt(j); targets.push({ id: `${key}:${j}`, x: px + Math.cos(a) * r, y: py + Math.sin(a) * r, s: size, round: true, ink: tint(p.x.tool), hit, key, tool: p.x.tool }); }
  }
  const lines: Line[] = [], labels: Label[] = [], marks = measure === 'duration' ? [1, 5, 15, 60, 240, 960] : Array.from({ length: 24 }, (_, i) => 10 ** i);
  for (const v of marks) if (Math.log10(v) >= low && Math.log10(v) <= high) { lines.push({ kind: 'line', a: [x0, Y(v)], b: [w - 24, Y(v)] }); labels.push({ id: `y${v}`, x: x0 - 12, y: Y(v), ax: 1, ay: .5, look: 'axis', node: text(v) }); }
  const ticks = Math.max(2, Math.min(6, Math.floor(w / 170))); for (let i = 0; i < ticks; i++) labels.push({ id: `x${i}`, x: X(t0 + reach * i / (ticks - 1)), y: base + 9, ax: i / (ticks - 1), look: 'axis', node: when(new Date(t0 + reach * i / (ticks - 1)).toISOString(), reach > 4 * 86_400_000 ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', hour: 'numeric' }) });
  return { targets, hits, labels, lines, caption, summary: `${found.length} sessions by end time and ${measure}`, head: ['Session', measure === 'tokens' ? 'Tokens' : measure === 'value' ? 'Estimated value' : 'Duration'], rows: found.slice(0, 100).map(p => [`${localLogToolNames[p.x.tool]}, ${when(p.x.endUtc!, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`, text(p.v)]) };
}

/** Gives each session a square and keeps it while the window moves, so a zoom stretches the same squares. */
function slotsFor(records: NonNullable<Scope['records']>, shown: LocalSession[]) {
  const keep = new Map<string, number>(), used = new Set<number>(), fresh: string[] = [];
  for (const x of shown) { const key = sessionKey(x), old = records.slots.get(key); if (old === undefined || used.has(old)) fresh.push(key); else { keep.set(key, old); used.add(old); } }
  let next = 0; for (const key of fresh) { while (used.has(next)) next++; keep.set(key, next); used.add(next); }
  records.slots.clear(); for (const [key, i] of keep) records.slots.set(key, i);
  return keep;
}
const steps = [1, 2, 3, 6, 12, 24, 48, 168, 336, 720, 1464].map(h => h * 3_600_000);
/** Every session in its lane. A session with a start is a bar of its real length, and one without a start is a circle at its end. */
export function timeline(s: Scope): Layout {
  const { w, h, view } = s, records = s.records, u = unitOf(s);
  if (!records) return none(w, h, 'No saved sessions');
  const { from, to, list, pool } = records, begin = (x: LocalSession) => Date.parse(x.startUtc ?? x.endUtc!), end = (x: LocalSession) => Date.parse(x.endUtc!), inView = list.filter(x => x.endUtc !== null && end(x) >= from && begin(x) <= to), seen = u.value ? inView.filter(x => x.estimatedValueUsdMicros !== null) : inView, unpriced = inView.length - seen.length;
  if (!list.some(x => x.endUtc !== null)) return none(w, h, 'No saved sessions');
  const size = (x: LocalSession) => u.value ? BigInt(x.estimatedValueUsdMicros ?? 0) : BigInt(x.totalTokens), drawn = seen.length > pool ? [...seen].sort((a, b) => size(b) > size(a) ? 1 : -1).slice(0, pool) : seen;
  // A lane is a project. A tool that reports no project has its own lane. The lanes keep their order while the window moves.
  const lane = (x: LocalSession) => x.project === null ? `tool:${x.tool}` : `project:${x.tool}:${x.project}`, weight = new Map<string, bigint>(); for (const x of list) weight.set(lane(x), (weight.get(lane(x)) ?? 0n) + size(x));
  const top = 46, bottom = w < 560 ? 92 : 58, x0 = w < 700 ? 104 : 150, room = Math.max(40, h - top - bottom), fits = Math.max(2, Math.floor(room / 26)), ranked = [...weight].sort((a, b) => b[1] > a[1] ? 1 : -1).map(([key]) => key), named = ranked.length > fits ? ranked.slice(0, fits - 1) : ranked, rows = ranked.length > named.length ? [...named, 'other'] : named, height = room / rows.length, row = new Map(rows.map((key, i) => [key, i]));
  const X = (time: number) => x0 + (time - from) / Math.max(1, to - from) * (w - x0 - 24), largest = drawn.reduce((m, x) => size(x) > m ? size(x) : m, 1n), slots = slotsFor(records, drawn), targets: Target[] = [], hits: Hit[] = [], local = (time: number, o: Intl.DateTimeFormatOptions) => inZone(view.timeZone, o).format(time), full: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  for (const x of drawn) {
    const key = sessionKey(x), s1 = Math.max(4, Math.min(height * .62, 4 + Math.sqrt(ratio(size(x), largest)) * height * .55)), at1 = row.get(lane(x)) ?? rows.length - 1, spread = [...key].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) / 4294967296, left = x.startUtc === null ? X(end(x)) : Math.max(x0, X(begin(x))), wide = x.startUtc === null ? 0 : Math.min(w - 24, X(end(x))) - left;
    const hit = hits.push({ run: () => s.toggle(key), tip: () => sessionTip(x, x.startUtc ? `${local(begin(x), full)} – ${local(end(x), { hour: 'numeric', minute: '2-digit' })}` : local(end(x), full), v => exact.format(v)) }) - 1;
    targets[slots.get(key)!] = { id: key, x: left + (wide > s1 ? s1 / 2 : 0), y: top + height * (at1 + .5) + (spread - .5) * Math.max(0, height - s1 - 5), s: s1, ...(wide > s1 ? { w: wide } : {}), round: true, ink: tint(x.tool), a: .92, hit, key, group: lane(x), tool: x.tool };
  }
  const labels: Label[] = rows.map((key, i): Label => { const name = key === 'other' ? 'Other' : key.startsWith('tool:') ? localLogToolNames[toolOf(key)] : records.names(key); return { id: `lane:${key}`, x: 20, y: top + height * (i + .5) - 10, width: x0 - 34, ...(key === 'other' ? {} : { focus: key, pin: key }), node: <b><bdi>{name}</bdi></b> }; });
  const stride = steps.find(v => v / (to - from) * (w - x0) > 92) ?? steps.at(-1)!, zone = new Date(from).toLocaleString('sv-SE', { timeZone: view.timeZone }), shift = Date.parse(`${zone.replace(' ', 'T')}Z`) - Math.floor(from / 1000) * 1000;
  for (let time = Math.ceil((from + shift) / stride) * stride - shift; time < to; time += stride) { const x = X(time); if (x < w - 60) labels.push({ id: `x:${stride}:${time}`, x, y: h - bottom + 4, look: 'axis', node: stride < 86_400_000 && local(time, { hour: 'numeric', hourCycle: 'h23' }) !== '00' && local(time, { hour: '2-digit', hourCycle: 'h23' }) !== '00' ? local(time, { hour: 'numeric' }) : local(time, { month: 'short', day: 'numeric' }) }); }
  const lines = rows.map((_, i): Line => ({ kind: 'line', a: [x0, top + height * (i + 1)], b: [w - 24, top + height * (i + 1)] })), untimed = drawn.filter(x => x.startUtc === null).length;
  return { targets, lines, labels, hits, caption: <><b>{drawn.length < seen.length ? `${exact.format(drawn.length)} largest of ${exact.format(seen.length)}` : exact.format(seen.length)}</b> {seen.length === 1 ? 'session' : 'sessions'}{untimed > 0 && <span className="stage-note">{exact.format(untimed)}: start not available</span>}{unpriced > 0 && <span className="stage-note">{exact.format(unpriced)}: value not available</span>}</>, summary: 'Sessions by time and project', head: ['Session', u.Word], rows: seen.slice(0, 100).map(x => [`${localLogToolNames[x.tool]}, ${local(end(x), full)}`, u.exact(size(x))]) };
}
