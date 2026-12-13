import type { ReactNode } from 'react';
import type { LocalSession, LocalUsageView, ProfileRecord, SavedProfileQuota } from '../contracts';
import { Mark } from '../detail-panel';
import { dollars, monthDay } from '../local-usage';
import { tokenUnit, valueUnit, type Unit as Fmt } from './measure';
import { allTools, localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { ReadingDetails } from '../overview-glance';
import { typeGroups, windowKey, windowsOf } from '../report/flow-map';
import { duration, minutesOf, sessionKey } from '../report/session-field';
import { apportion, groupsOf, isOther, squareUnit, tokensOf, type Group } from '../report/groups';
import { ResetCountdown } from '../reset-countdown';
import { TipRow, TipTitle, percentText, relates } from '../viz';
import { addDays, at, span, toolOf, weekdayOf, type Facts } from './facts';
import { pixels } from './glyphs';
import { POOL, type Line, type Picture, type Target } from './field';

export type SceneId = 'total' | 'parts' | 'days' | 'map' | 'clock' | 'week' | 'year' | 'timeline' | 'sessions' | 'left' | 'accounts' | 'table';
export type By = 'tool' | 'model' | 'project' | 'type' | 'weekday';
export type Measure = 'tokens' | 'duration' | 'value';
/** A tip that takes work to build is a function, so a drag does not build one for each mark. */
export type Hit = { tip: ReactNode | (() => ReactNode); run?: (() => void) | undefined };
const formats = new Map<string, Intl.DateTimeFormat>();
/** One formatter for each zone and shape. A new one for each mark is slow. */
export function inZone(zone: string, options: Intl.DateTimeFormatOptions) { const key = `${zone}${JSON.stringify(options)}`; let f = formats.get(key); if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }); formats.set(key, f); } return f; }
export type Label = { id: string; x: number; y: number; anchor?: number; look?: 'axis' | 'stack' | 'center' | 'cover'; width?: number; height?: number; node?: ReactNode; focus?: string; pin?: string; name?: string; exact?: string; low?: boolean; run?: () => void };
export type Layout = Picture & { minHeight?: number; labels: Label[]; hits: Hit[]; caption: ReactNode; square: boolean; summary: string; head: [string, string]; rows: [string, string][] };
type Detail = { label: string; title: ReactNode; content: ReactNode };
export type Scope = {
  comparison?: (quota: SavedProfileQuota, limit: string, role: 'primary' | 'secondary', minutes: number | null) =>
    { usual: number; difference: number; content: ReactNode } | null;
  w: number; h: number; view: LocalUsageView; year: LocalUsageView | null; facts: Facts; pin: string | null; tool: LocalLogTool | null; by: By; side: Exclude<By, 'tool'>; row?: MapRow; column?: MapColumn; measure: Measure; /** True when a part in view has tokens and no estimate. */ missing?: boolean; /** The days with tokens and no estimate. */ gaps?: Set<string>; today: string | null;
  ink: (model: string) => string; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>; gate: LocalLogTool | null; now: number; when: (time: Date) => string;
  /** The records of Usage: the sessions after the filters, the visible time and the square of each session. */
  records?: { list: LocalSession[]; from: number; to: number; slots: Map<string, number>; pool: number; names: (project: string) => string };
  toggle: (key: string) => void; select: (from: string, to: string) => void; open: (detail: Detail) => void;
};

const exact = new Intl.NumberFormat('en-US');
const unitOf = (s: Scope): Fmt => s.measure === 'value' ? valueUnit : tokenUnit;
const na = 'Not available';
const short = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hourName = (h: number) => `${String(h).padStart(2, '0')}:00`;
const GAP = .86;
export const tint = (tool: LocalLogTool) => `${localLogToolTints[tool]}:0`;
const dayName = (date: string) => new Date(at(date)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const monthName = (date: string) => new Date(at(date)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
const sum = (rows: Iterable<bigint>) => { let out = 0n; for (const v of rows) out += v; return out; };
const ratio = (part: bigint, whole: bigint) => whole > 0n ? Number(part * 1_000_000n / whole) / 1_000_000 : 0;
const source = (view: LocalUsageView) => <><dt>Dates</dt><dd>{view.startDate} to {view.endDate}, days in {view.timeZone}</dd><dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || na}</dd></>;
const rowsOf = (parts: Iterable<[LocalLogTool, bigint]>, u: Fmt) => [...parts].map(([tool, tokens]) => <TipRow key={tool} tint={localLogToolTints[tool]} name={localLogToolNames[tool]} value={u.exact(tokens)} />);
const none = (caption: ReactNode): Layout => ({ targets: [], lines: [], labels: [], hits: [], caption, square: false, summary: '', head: ['', ''], rows: [] });

type Unit = { tool: LocalLogTool; model: string | null; ink: string };
/** The squares of the selection: each tool first, then its models in a fixed order. Every token scene starts from this one list. */
function unitsOf({ view, ink }: Scope) {
  const tools = allTools.flatMap(tool => view.tools.filter(t => t.tool === tool && BigInt(t.totalTokens) > 0n)), totals = tools.map(t => BigInt(t.totalTokens)), total = sum(totals);
  const size = total > 0n ? squareUnit(total, 600n) : 1n, count = total > 0n ? Math.max(1, Number((total + size / 2n) / size)) : 0, counts = apportion(totals, count);
  const units: Unit[] = [], perTool = new Map<LocalLogTool, number>();
  tools.forEach((t, i) => {
    const models = view.models.filter(m => m.tool === t.tool && m.totalTokens !== null && BigInt(m.totalTokens) > 0n).map(m => ({ key: `model:${m.tool}:${m.model}`, tokens: BigInt(m.totalTokens!) })).sort((a, b) => ink(a.key).localeCompare(ink(b.key)) || (a.key < b.key ? -1 : 1));
    const rest = totals[i]! - sum(models.map(m => m.tokens)), parts = [...models, ...(rest > 0n ? [{ key: null, tokens: rest }] : [])], own = apportion(parts.map(p => p.tokens), counts[i]!);
    perTool.set(t.tool, counts[i]!);
    parts.forEach((p, j) => { for (let n = 0; n < own[j]!; n++) units.push({ tool: t.tool, model: p.key, ink: p.key ? ink(p.key) : view.models.length ? 'other' : tint(t.tool) }); });
  });
  return { units, size, total, perTool };
}
const square = (size: bigint, u: Fmt) => <>One square, <b>{u.compact(size)}</b> {u.word}</>;

/** The groups of a cut. A selection that the logs do not split stays one group and says so. */
function groupsBy({ view, pin }: Scope, by: By): Group[] {
  const kind = pin?.split(':')[0], split = !(kind === 'model' && (by === 'project' || by === 'type') || kind === 'project' && (by === 'model' || by === 'type'));
  if (!split) return view.tools.map(t => ({ key: `unit:other:${by}`, name: `${{ project: 'Project', type: 'Token type', model: 'Model', tool: 'Tool', weekday: 'Weekday' }[by]} not available`, tool: null, parts: new Map([[t.tool, BigInt(t.totalTokens)]]), members: [] }));
  return (by === 'type' ? typeGroups(view) : groupsOf(view, by)).filter(g => tokensOf(g) > 0n);
}
const pinnable = (g: Group) => !isOther(g) && g.key !== 'type:unknown' && !g.key.endsWith(':') && !g.key.startsWith('weekday:none');
/** Each tool shares its squares among the groups, so a square keeps its place in the pool. */
function place(units: Unit[], perTool: Map<LocalLogTool, number>, groups: Group[], by: By) {
  const members: number[][] = groups.map(() => []), names = new Map(groups.map((g, i) => [g.key, i])), other = groups.findIndex(isOther);
  if (by === 'model' || by === 'tool') { units.forEach((u, i) => { const g = (by === 'tool' ? names.get(`tool:${u.tool}`) : u.model ? names.get(u.model) : undefined) ?? other; if (g >= 0) members[g]!.push(i); }); return members; }
  let first = 0;
  for (const [tool, count] of perTool) { const own = groups.map((g, i) => ({ i, tokens: g.parts.get(tool) ?? 0n })).filter(g => g.tokens > 0n); let next = first; apportion(own.map(o => o.tokens), count).forEach((n, j) => { for (let k = 0; k < n; k++) members[own[j]!.i]!.push(next++); }); first += count; }
  return members;
}
// Colour means tool. Models have a step, and the logs do not split the other cuts by model.
const inkFor = (u: Unit, by: By) => by === 'model' || by === 'tool' ? u.ink : tint(u.tool);
const groupTip = (g: Group, total: bigint, u: Fmt) => <><TipTitle><bdi>{g.name}</bdi></TipTitle>{rowsOf(g.parts, u)}<TipRow strong name="Share" value={percentText(tokensOf(g), total)} /></>;

function total(s: Scope): Layout {
  const u = unitOf(s);
  const { w, h, view } = s, parts = allTools.flatMap(tool => view.tools.filter(t => t.tool === tool && BigInt(t.totalTokens) > 0n).map(t => [tool, BigInt(t.totalTokens)] as [LocalLogTool, bigint])), all = sum(parts.map(p => p[1]));
  if (!parts.length) return none('No saved local usage for these dates');
  const { out, columns } = pixels(u.compact(all)), lit = out.filter(p => p.on), pitch = Math.max(2, Math.min((w - Math.min(120, w * .12)) / columns, (h - 150) / 7)), k = lit.length * 4 <= POOL ? 2 : 1, x0 = (w - columns * pitch) / 2, y0 = (h - 7 * pitch) / 2 - 10;
  const dots = lit.flatMap(p => Array.from({ length: k * k }, (_, i) => [x0 + (p.x + (i % k + .5) / k) * pitch, y0 + (p.y + (Math.floor(i / k) + .5) / k) * pitch] as const)).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, POOL);
  const counts = apportion(parts.map(p => p[1]), dots.length), tip = <><TipTitle>{u.compact(all)} {u.word}</TipTitle>{rowsOf(parts, u)}<TipRow strong name="Total" value={u.exact(all)} /></>;
  const details = () => s.open({ label: `${u.Word} details`, title: u.Word, content: <dl className="detail-rows"><dt>Exact value</dt><dd>{u.exact(all)}</dd>{parts.map(([tool, tokens]) => <span className="detail-row-pair" key={tool}><dt>{localLogToolNames[tool]}</dt><dd>{u.exact(tokens)}, {percentText(tokens, all)}</dd></span>)}{source(view)}</dl> });
  let i = 0, part = 0, left = counts[0]!;
  const targets = dots.map(([x, y]): Target => { while (left === 0 && part < parts.length - 1) left = counts[++part]!; left--; const tool = parts[part]![0]; return { x, y, s: pitch / k * GAP, ink: tint(tool), hit: 0, key: `tool:${tool}`, tool }; });
  const wide = parts.length > 1 ? columns * pitch / (parts.length - 1) : 0, stacked = wide > 0 && wide < 170;
  return { targets, lines: [], hits: [{ tip, run: details }], square: false, caption: <><b>{u.exact(all)}</b> {u.word}, {monthDay(view.startDate)} to {monthDay(view.endDate)}</>, summary: `${u.exact(all)} ${u.word}`, head: ['Tool', u.Word], rows: parts.map(([tool, v]) => [localLogToolNames[tool], u.exact(v)]),
    labels: [{ id: 'number', x: x0, y: y0, look: 'cover', width: columns * pitch, height: 7 * pitch, name: `${u.exact(all)} ${u.word}`, exact: String(all), run: details },
      ...parts.map(([tool, v]): Label => { const n = i++; return { id: `tool:${tool}`, x: stacked ? x0 : x0 + wide * n, y: y0 + 7 * pitch + 18 + (stacked ? n * 22 : 0), anchor: stacked || parts.length === 1 ? 0 : n / (parts.length - 1), focus: `tool:${tool}`, pin: `tool:${tool}`, node: <><b>{localLogToolNames[tool]}</b> <span>{u.compact(v)}, {percentText(v, all)}</span></> }; })] };
}

function parts(s: Scope): Layout {
  const u = unitOf(s);
  const { w, h, by } = s, { units, size, total: all, perTool } = unitsOf(s);
  if (!units.length) return none('No saved local usage for these dates');
  const groups = groupsBy(s, by), members = place(units, perTool, groups, by), order = groups.map((g, i) => ({ g, own: members[i]! }));
  if (by !== 'weekday') order.sort((a, b) => Number(isOther(a.g)) - Number(isOther(b.g)) || (tokensOf(b.g) > tokensOf(a.g) ? 1 : -1));
  const n = order.length, top = 60, aw = w - 48, ah = h - top - 46;
  let best: { c: number; cols: number; cw: number; per: number; rows: number[] } | null = null;
  for (let cols = 1; cols <= n; cols++) {
    const cw = (aw - (cols - 1) * 26) / cols, rows = Array.from({ length: Math.ceil(n / cols) }, (_, r) => Math.max(1, ...order.slice(r * cols, r * cols + cols).map(o => o.own.length)));
    if (cw < 92 && cols > 1) break;
    for (let c = 34; c >= 3; c -= .5) { const per = Math.floor(cw / c); if (per < 1) continue; if (rows.reduce((sumH, m) => sumH + Math.ceil(m / per) * c + 46, 0) <= ah || c === 3) { if (!best || c > best.c) best = { c, cols, cw, per, rows }; break; } }
  }
  const { c, cols, cw, per, rows } = best!, targets: Target[] = [], labels: Label[] = [], hits: Hit[] = [];
  let y = top;
  rows.forEach((most, r) => {
    order.slice(r * cols, r * cols + cols).forEach(({ g, own }, i) => {
      const x = 24 + i * (cw + 26), tokens = tokensOf(g), run = pinnable(g) ? () => s.toggle(g.key) : undefined, hit = hits.push({ tip: groupTip(g, all, u), run }) - 1;
      labels.push({ id: `${by}:${g.key}`, x, y: y - 4, width: cw, focus: g.key, ...(run ? { pin: g.key } : {}), node: <><b><bdi>{g.name}</bdi></b> <span>{u.compact(tokens)}, {percentText(tokens, all)}</span></> });
      own.forEach((u, j) => { targets[u] = { x: x + (j % per + .5) * c, y: y + 24 + (Math.floor(j / per) + .5) * c, s: c * GAP, ink: inkFor(units[u]!, by), hit, key: g.key, tool: units[u]!.tool }; });
    });
    y += Math.ceil(most / per) * c + 46;
  });
  return { targets, lines: [], labels, hits, square: true, caption: square(size, u), summary: `${u.Word} by ${by}`, head: ['Group', u.Word], rows: order.map(({ g }) => [g.name, u.exact(tokensOf(g))]) };
}

function days(s: Scope): Layout {
  const u = unitOf(s);
  const { w, h, view, facts, pin } = s, all = sum(view.tools.map(t => BigInt(t.totalTokens)));
  if (u.value && !facts.daysReady) return none(facts.failed ? na : 'Loading…');
  if (all === 0n) return none(u.value && s.missing ? na : 'No saved local usage for these dates');
  const size = squareUnit(all, 600n), length = span(view.startDate, view.endDate), step = length > 100 ? 7 : 1, n = Math.ceil(length / step), column = (date: string) => Math.min(n - 1, Math.max(0, Math.floor((span(view.startDate, date) - 1) / step)));
  type Cell = { date: string; tool: LocalLogTool; key: string | null; tokens: bigint; ink: string };
  const cells: Cell[] = [], totals = Array.from({ length: n }, () => new Map<string, Cell>()), kind = pin?.split(':')[0];
  for (const b of view.buckets) {
    if (b.startDate < view.startDate || b.startDate > view.endDate) continue;
    const tokens = BigInt(b.totalTokens), fact = facts.days.get(b.startDate), models = kind === 'project' || !fact ? [] : fact.models.filter(m => m.tool === b.tool && m.tokens > 0n && (kind !== 'model' || m.key === pin)), rest = tokens - sum(models.map(m => m.tokens));
    for (const m of models) cells.push({ date: b.startDate, tool: b.tool, key: m.key, tokens: m.tokens, ink: s.ink(m.key) });
    if (rest > 0n) cells.push({ date: b.startDate, tool: b.tool, key: null, tokens: rest, ink: models.length ? 'other' : tint(b.tool) });
  }
  cells.sort((a, b) => allTools.indexOf(a.tool) - allTools.indexOf(b.tool) || a.ink.localeCompare(b.ink) || (a.key ?? '~').localeCompare(b.key ?? '~') || (a.date < b.date ? -1 : 1));
  for (const c of cells) { const own = totals[column(c.date)]!, id = `${c.tool}${c.key}`, seen = own.get(id); if (seen) seen.tokens += c.tokens; else own.set(id, { ...c }); }
  // A square stands where the running total passes the next unit, so each part keeps its share. Geometry only.
  const bins: { i: number; c: Cell }[][] = Array.from({ length: n }, () => []), step1 = Number(size);
  let run = 0, next = step1 / 2, i = 0;
  for (const c of cells) { run += Number(c.tokens); while (next < run && i < POOL) { bins[column(c.date)]!.push({ i: i++, c }); next += step1; } }
  const x0 = 58, pw = w - x0 - 24, top = 56, base = h - 72, ph = Math.max(20, base - top), cw = pw / n, most = Math.max(1, ...bins.map(b => b.length));
  let m = 1, c = 1, fit = 0;
  for (let k = 1; k <= 12; k++) { const rows = Math.ceil(most / k), cc = Math.min(cw * .88 / k, ph / rows), score = cc * Math.sqrt(rows * cc / ph); if (score > fit) { fit = score; c = cc; m = k; } }
  const starts = Array.from({ length: n }, (_, k) => addDays(view.startDate, k * step)), ends = starts.map(d => { const e = addDays(d, step - 1); return e > view.endDate ? view.endDate : e; }), name = (k: number) => step === 1 ? `${dayName(starts[k]!)}${starts[k] === s.today ? ', so far' : ''}` : `${monthDay(starts[k]!)} – ${monthDay(ends[k]!)}`, sums = totals.map(t => sum([...t.values()].map(v => v.tokens)));
  const targets: Target[] = [], hits: Hit[] = totals.map((t, k) => ({ run: () => s.select(starts[k]!, ends[k]!), tip: <><TipTitle>{name(k)}</TipTitle>{[...t.values()].sort((a, b) => b.tokens > a.tokens ? 1 : -1).slice(0, 8).map(v => <span key={`${v.tool}${v.key}`} className="viz-tip-step" data-tint={localLogToolTints[v.tool]} data-step={v.ink.split(':')[1]}><TipRow tint={localLogToolTints[v.tool]} name={<bdi>{v.key ? v.key.split(':').slice(2).join(':') : localLogToolNames[v.tool]}</bdi>} value={u.exact(v.tokens)} /></span>)}<TipRow strong name="Total" value={sums[k] === 0n && [...(s.gaps ?? [])].some(d => d >= starts[k]! && d <= ends[k]!) ? na : u.exact(sums[k]!)} /></> }));
  bins.forEach((b, k) => b.forEach(({ i: at1, c: cell }, j) => { targets[at1] = { x: x0 + (k + .5) * cw + (j % m - (m - 1) / 2) * c, y: base - (Math.floor(j / m) + .5) * c, s: c * .88, ink: cell.ink, hit: k, key: cell.key ?? `tool:${cell.tool}`, tool: cell.tool }; }));
  // The axis has round values. A square is a fixed number of tokens, so a value has an exact height.
  const scale = c / (step1 * m), reach = ph / scale, rough = reach / 5, power = 10 ** Math.floor(Math.log10(Math.max(1, rough))), tick = [1, 2, 2.5, 5, 10].map(f => f * power).find(v => v >= rough) ?? rough, marks: number[] = [], every = Math.max(1, Math.ceil(66 / cw));
  for (let v = 0; v <= reach * 1.001; v += tick) marks.push(v);
  const labels: Label[] = marks.map((v, k) => ({ id: `y${k}`, x: x0 - 12, y: base - v * scale - 9, anchor: 1, look: 'axis', node: v ? u.compact(BigInt(Math.round(v))) : '0' }));
  for (let k = 0; k < n; k += every) if (k === 0 || x0 + (k + .5) * cw < w - 40) labels.push({ id: `x${k}`, x: x0 + (k + .5) * cw, y: base + 9, anchor: .5, look: 'axis', node: monthDay(starts[k]!) });
  const peak = sums.reduce((b, v, k) => v > sums[b]! ? k : b, 0);
  labels.push({ id: 'peak', x: Math.min(w - 30, x0 + (peak + .5) * cw), y: Math.max(top - 24, base - Math.ceil(bins[peak]!.length / m) * c - 27), anchor: .5, node: <b>{u.compact(sums[peak]!)}</b>, name: `${name(peak)}: ${u.exact(sums[peak]!)} ${u.word}`, run: () => s.open({ label: `${name(peak)} details`, title: name(peak), content: <dl className="detail-rows"><dt>{u.Word}</dt><dd>{u.exact(sums[peak]!)}</dd>{[...totals[peak]!.values()].map(v => <span className="detail-row-pair" key={`${v.tool}${v.key}`}><dt><bdi>{v.key ? v.key.split(':').slice(2).join(':') : localLogToolNames[v.tool]}</bdi></dt><dd>{u.exact(v.tokens)}</dd></span>)}{source(view)}</dl> }) });
  return { targets, lines: marks.map((v): Line => ({ kind: 'line', a: [x0, base - v * scale], b: [w - 24, base - v * scale] })), labels, hits, square: true, caption: square(size, u), summary: `${u.Word} per ${step === 1 ? 'day' : 'week'}, ${view.startDate} to ${view.endDate}`, head: [step === 1 ? 'Day' : 'Week', u.Word], rows: starts.map((d, k) => [step === 1 ? d : `${d} to ${ends[k]}`, totals[k]!.size ? u.exact(sums[k]!) : na]) };
}

export type MapRow = 'model' | 'project' | 'tool';
export type MapColumn = 'weekday' | 'week' | 'month';
/** Two real questions at once: which row, and when. A cell packs the squares of its tokens, so a block that looks twice as large holds twice as many. */
function map(s: Scope): Layout {
  const u = unitOf(s);
  const { w, h, view, facts } = s, row = s.row ?? 'model', column = s.column ?? 'weekday';
  if (!view.tools.some(t => BigInt(t.totalTokens) > 0n)) return none('No saved local usage for these dates');
  if ((row !== 'tool' || u.value) && !facts.daysReady) return none(facts.failed ? na : 'Loading…');
  // The own days of each tool come from the view. The models and the projects come from the day facts.
  const tools = allTools.filter(t => view.tools.some(v => v.tool === t)), cells = new Map<string, Map<string, bigint>>(), names = new Map<string, { name: string; tool: LocalLogTool }>(), last = at(view.endDate);
  const weeks = Math.max(1, Math.ceil((last - at(view.startDate) + 86_400_000) / (7 * 86_400_000))), weekOf = (date: string) => Math.floor((last - at(date)) / (7 * 86_400_000)), keyOf = (date: string) => column === 'weekday' ? String(weekdayOf(date)) : column === 'month' ? date.slice(0, 7) : String(weekOf(date));
  const add = (key: string, name: string, tool: LocalLogTool, date: string, tokens: bigint) => { if (tokens <= 0n) return; names.set(key, { name, tool }); const own = cells.get(key) ?? new Map<string, bigint>(), k = keyOf(date); own.set(k, (own.get(k) ?? 0n) + tokens); cells.set(key, own); };
  for (const b of view.buckets) {
    const total = BigInt(b.totalTokens);
    if (row === 'tool') { add(`tool:${b.tool}`, localLogToolNames[b.tool], b.tool, b.startDate, total); continue; }
    const fact = facts.days.get(b.startDate), parts = (row === 'model' ? fact?.models : fact?.projects)?.filter(p => p.tool === b.tool && (!s.pin?.startsWith('model:') && !s.pin?.startsWith('project:') || s.pin === p.key)) ?? [];
    let rest = total;
    for (const p of parts) { add(p.key, p.key.split(':').slice(2).join(':'), p.tool, b.startDate, p.tokens); rest -= p.tokens; }
    // A tool that reports no model or project for these tokens has its own row, so no token is lost.
    add(`unit:unknown:${b.tool}`, localLogToolNames[b.tool], b.tool, b.startDate, rest);
  }
  const totalOf = (key: string) => sum(cells.get(key)!.values()), order = [...cells.keys()].sort((a, b) => Number(a.startsWith('unit:')) - Number(b.startsWith('unit:')) || (row === 'model' ? tools.indexOf(names.get(a)!.tool) - tools.indexOf(names.get(b)!.tool) : 0) || (totalOf(b) > totalOf(a) ? 1 : totalOf(b) < totalOf(a) ? -1 : a < b ? -1 : 1));
  const keys = column === 'weekday' ? short.map((_, i) => String(i)) : column === 'week' ? Array.from({ length: weeks }, (_, i) => String(weeks - 1 - i)) : [...new Set(Array.from({ length: span(view.startDate, view.endDate) }, (_, i) => addDays(view.startDate, i).slice(0, 7)))];
  if (!order.length || !keys.length) return none(na);
  const narrow = w < 720, x0 = w < 480 ? 132 : narrow ? 156 : 232, x1 = w - (narrow ? 12 : 28), top = 80, base = h - 84, most = Math.max(2, Math.floor((base - top) / 34)), shown = order.length > most ? order.slice(0, most - 1) : order, rest = order.slice(shown.length), rows = shown.length + (rest.length ? 1 : 0), cw = (x1 - x0) / keys.length, rh = Math.min(240, (base - top) / rows), absent = row === 'model' ? 'Model not available' : 'Project not available';
  const own = (i: number) => { if (i < shown.length) return cells.get(shown[i]!)!; const out = new Map<string, bigint>(); for (const key of rest) for (const [k, v] of cells.get(key)!) out.set(k, (out.get(k) ?? 0n) + v); return out; };
  const all = sum([...cells.keys()].map(totalOf)), size = squareUnit(all, 600n), table = Array.from({ length: rows }, (_, i) => own(i)), counts = table.map(line => keys.map(k => { const v = line.get(k) ?? 0n; return v === 0n ? 0 : Math.max(1, Number((v + size / 2n) / size)); })), biggest = Math.max(1, ...counts.flat());
  let c = 0, per = 1; for (let n = 1; n <= 24; n++) { const q = Math.min((cw - Math.min(12, cw / 4)) / n, (rh - 12) / Math.ceil(biggest / n)); if (q > c) { c = q; per = n; } } c = Math.min(22, c);
  const targets: Target[] = [], hits: Hit[] = [], labels: Label[] = [], lines: Line[] = [], cellName = (k: string) => column === 'weekday' ? short[Number(k)]! : column === 'month' ? new Date(at(`${k}-01`)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC', ...(keys.length > 12 ? { year: '2-digit' } : {}) }) : monthDay(new Date(Math.max(at(view.startDate), last - Number(k) * 7 * 86_400_000 - 6 * 86_400_000)).toISOString().slice(0, 10));
  table.forEach((line, i) => {
    const key = i < shown.length ? shown[i]! : 'unit:other', name = i < shown.length ? names.get(key)!.name : `${rest.length} more`, tool = i < shown.length ? names.get(key)!.tool : null, y = top + rh * (i + .5), total = sum(line.values()), pinned = !key.startsWith('unit:'), ink = key.startsWith('unit:') ? 'other' : row === 'model' ? s.ink(key) : tint(tool!);
    lines.push({ kind: 'line', a: [24, top + rh * i], b: [x1, top + rh * i] });
    labels.push({ id: `${row}:${key}`, x: 24, y: y - (rh < 40 ? 10 : 18), width: x0 - 36, look: 'stack', ...(pinned ? { focus: key, pin: key } : {}), name: `${name}${key.startsWith('unit:unknown') ? `, ${absent.toLowerCase()}` : ''}: ${u.exact(total)} ${u.word}`, node: rh < 40 ? <span><b><bdi>{name}</bdi></b> {u.compact(total)}</span> : <><b><bdi>{name}</bdi></b><span>{key.startsWith('unit:unknown') ? absent : `${u.compact(total)}, ${percentText(total, all)}`}</span></> });
    keys.forEach((k, j) => { const tokens = line.get(k) ?? 0n, n = counts[i]![j]!, deep = Math.ceil(n / per); if (!n) return; const hit = hits.push({ run: pinned ? () => s.toggle(key) : undefined, tip: () => <><TipTitle>{name}, {cellName(k)}</TipTitle>{key.startsWith('unit:unknown') && <TipRow name="Note" value={absent} />}<TipRow {...(tool ? { tint: localLogToolTints[tool] } : {})} name={u.Word} value={u.exact(tokens)} /><TipRow name="Share of row" value={percentText(tokens, total)} /></> }) - 1;
      for (let q = 0; q < n; q++) targets.push({ x: x0 + cw * j + (q % per + .5) * c, y: y + (Math.floor(q / per) - (deep - 1) / 2) * c, s: c * GAP, ink, hit, ...(pinned ? { key, tool: tool! } : {}) }); });
  });
  lines.push({ kind: 'line', a: [24, top + rh * rows], b: [x1, top + rh * rows] });
  keys.forEach((k, j) => { const total = sum(table.map(line => line.get(k) ?? 0n)); labels.push({ id: `c:${column}:${k}`, x: x0 + cw * j, y: top - 24, look: 'axis', ...(column === 'weekday' ? { focus: `weekday:${k}` } : {}), node: cellName(k) }, { id: `t:${column}:${k}`, x: x0 + cw * j, y: top + rh * rows + 6, look: 'axis', node: total === 0n || cw < 44 ? '' : u.compact(total) }); });
  return { targets: targets.slice(0, 1200), lines, labels, hits, square: true, caption: square(size, u), summary: `${u.Word} by ${row} and ${column}`, head: ['Row and column', u.Word], rows: table.flatMap((line, i) => keys.flatMap((k): [string, string][] => line.has(k) ? [[`${i < shown.length ? names.get(shown[i]!)!.name : 'Other'}, ${cellName(k)}`, u.exact(line.get(k)!)]] : [])) };
}

/** Hours by tool. Only some tools report hours, and the logs do not split an hour by model or project. */
function hoursOf(s: Scope, slots: number, slot: (h: Facts['hours'][number]) => number) {
  const u = unitOf(s);
  const tools = s.view.tools.map(t => t.tool), only = s.pin && ['tool', 'model', 'project'].includes(s.pin.split(':')[0]!) ? toolOf(s.pin) : null;
  const own = s.facts.hours.filter(h => tools.includes(h.tool) && (!only || h.tool === only) && h.tokens > 0n), all = sum(own.map(h => h.tokens)), size = all > 0n ? squareUnit(all, 600n) : 1n;
  const cells = Array.from({ length: slots }, () => new Map<LocalLogTool, bigint>()); for (const h of own) { const cell = cells[slot(h)]!; cell.set(h.tool, (cell.get(h.tool) ?? 0n) + h.tokens); }
  const flat = cells.flatMap((cell, k) => [...cell].map(([tool, tokens]) => ({ k, tool, tokens }))).sort((a, b) => allTools.indexOf(a.tool) - allTools.indexOf(b.tool) || a.k - b.k), bins: { i: number; tool: LocalLogTool }[][] = cells.map(() => []);
  const unit = Number(size); let run = 0, next = unit / 2, i = 0; for (const c of flat) { run += Number(c.tokens); while (next < run && i < POOL) { bins[c.k]!.push({ i: i++, tool: c.tool }); next += unit; } }
  const reported = new Set(own.map(h => h.tool)), silent = tools.filter(t => (!only || t === only) && !reported.has(t)), mixed = s.pin !== null && s.pin.split(':')[0] !== 'tool' && only !== null;
  const notes = <>{!s.facts.hoursReady && !s.facts.failed && <Mark>Incomplete</Mark>}{s.facts.failed && <Mark>Not available</Mark>}{s.facts.hoursReady && silent.length > 0 && <span className="stage-note">{silent.map(t => localLogToolNames[t]).join(', ')}: {na}</span>}{mixed && reported.size > 0 && <span className="stage-note">{localLogToolNames[only!]}</span>}</>;
  return { all, size, cells, bins, caption: <>{all > 0n && square(size, u)}{notes}</> };
}
function clock(s: Scope): Layout {
  const u = unitOf(s);
  const { w, h } = s, { all, size: _size, cells, bins, caption } = hoursOf(s, 24, x => x.hour);
  if (all === 0n) return none(caption);
  const cx = w / 2, cy = h / 2 - 6, R = Math.max(60, Math.min(w, h) / 2 - 46), r0 = R * .3, most = Math.max(1, ...bins.map(b => b.length));
  let c = 22, rings: [number, number][] = [];
  for (; c > 1.5; c -= .25) { rings = []; let k = 0; for (let r = r0 + c / 2; r < R - c / 2 && k < most; r += c) { const m = Math.max(1, Math.floor(r * Math.PI * 2 / 24 * .9 / c)); rings.push([r, m]); k += m; } if (k >= most) break; }
  const targets: Target[] = [], totals = cells.map(m => sum(m.values())), hits: Hit[] = cells.map((m, k) => ({ tip: <><TipTitle>{hourName(k)} – {hourName((k + 1) % 24)}</TipTitle>{rowsOf(m, u)}<TipRow strong name="Share" value={percentText(totals[k]!, all)} /></> }));
  bins.forEach((b, k) => { let j = 0; for (const [r, m] of rings) for (let q = 0; q < m && j < b.length; q++, j++) { const a = (k + .5) / 24 * Math.PI * 2 - Math.PI / 2 + (q - (m - 1) / 2) * c / r; targets[b[j]!.i] = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, s: c * .84, rot: a, ink: tint(b[j]!.tool), hit: k, key: `tool:${b[j]!.tool}`, tool: b[j]!.tool }; } });
  const peak = totals.reduce((b, v, k) => v > totals[b]! ? k : b, 0);
  return { targets, hits, square: true, caption, lines: [[R], [r0 - 6], [(R + r0) / 2]].map(([r]): Line => ({ kind: 'ring', a: [cx, cy], b: [r!, 0] })), summary: 'Tokens by hour of the day', head: ['Hour', u.Word], rows: totals.map((v, k) => [hourName(k), v > 0n ? u.exact(v) : na]),
    labels: [...[0, 6, 12, 18].map((k): Label => { const a = k / 24 * Math.PI * 2 - Math.PI / 2; return { id: `x${k}`, x: cx + Math.cos(a) * (R + 22), y: cy + Math.sin(a) * (R + 22) - 9, anchor: .5, look: 'axis', node: String(k).padStart(2, '0') }; }),
      { id: 'peak', x: cx, y: cy - 26, anchor: .5, look: 'center', node: <><b>{u.compact(totals[peak]!)}</b><span>{hourName(peak)}</span></>, name: `Busiest hour ${hourName(peak)}: ${u.exact(totals[peak]!)} ${u.word}`, run: () => s.open({ label: 'Busiest hour details', title: hourName(peak), content: <dl className="detail-rows"><dt>{u.Word}</dt><dd>{u.exact(totals[peak]!)}, {percentText(totals[peak]!, all)} of the hours reported</dd>{[...cells[peak]!].map(([t, v]) => <span className="detail-row-pair" key={t}><dt>{localLogToolNames[t]}</dt><dd>{u.exact(v)}</dd></span>)}{source(s.view)}</dl> }) }] };
}
function week(s: Scope): Layout {
  const u = unitOf(s);
  const { w, h } = s, { all, cells, bins, caption } = hoursOf(s, 168, x => x.weekday * 24 + x.hour);
  if (all === 0n) return none(caption);
  const x0 = 64, y0 = 56, cw = (w - x0 - 24) / 24, ch = Math.max(10, (h - y0 - 74) / 7), most = Math.max(1, ...bins.map(b => b.length));
  let c = 0, m = 1; for (let k = 1; k <= 8; k++) { const q = Math.min(cw * .86 / k, ch * .86 / Math.ceil(most / k)); if (q > c) { c = q; m = k; } }
  const targets: Target[] = [], hits: Hit[] = cells.map((cell, k) => ({ tip: <><TipTitle>{short[Math.floor(k / 24)]} {hourName(k % 24)}</TipTitle>{rowsOf(cell, u)}<TipRow strong name="Share" value={percentText(sum(cell.values()), all)} /></> }));
  bins.forEach((b, k) => { const rows = Math.ceil(b.length / m); b.forEach((p, j) => { targets[p.i] = { x: x0 + (k % 24 + .5) * cw + (j % m - (Math.min(m, b.length) - 1) / 2) * c, y: y0 + (Math.floor(k / 24) + .5) * ch + (Math.floor(j / m) - (rows - 1) / 2) * c, s: c * GAP, ink: tint(p.tool), hit: k, key: `tool:${p.tool}`, tool: p.tool }; }); });
  return { targets, hits, square: true, caption, lines: Array.from({ length: 8 }, (_, i): Line => ({ kind: 'line', a: [x0, y0 + i * ch], b: [w - 24, y0 + i * ch] })), summary: 'Tokens by weekday and hour', head: ['Weekday', u.Word], rows: short.map((d, i) => [d, u.exact(sum(cells.slice(i * 24, i * 24 + 24).flatMap(x => [...x.values()])))]),
    labels: [...short.map((d, i): Label => ({ id: `w${i}`, x: 22, y: y0 + (i + .5) * ch - 10, node: <b>{d}</b>, focus: `weekday:${i}` })), ...[0, 6, 12, 18].map((k): Label => ({ id: `x${k}`, x: x0 + (k + .5) * cw, y: y0 + 7 * ch + 8, anchor: .5, look: 'axis', node: String(k).padStart(2, '0') }))] };
}

function year(s: Scope): Layout {
  const u = unitOf(s);
  const { w, h, year: all, facts, pin, view } = s;
  if (!all?.available || !all.buckets.length) return none('No saved local usage for these dates');
  const kind = pin?.split(':')[0], only = pin && ['tool', 'model', 'project'].includes(kind!) ? toolOf(pin) : s.tool, deep = kind === 'model' || kind === 'project', totals = new Map<string, bigint>();
  for (const b of all.buckets) { if (only && b.tool !== only) continue; let tokens = BigInt(b.totalTokens); if (deep) { const fact = facts.days.get(b.startDate); if (!fact) continue; tokens = kind === 'model' ? sum(fact.models.filter(m => m.key === pin).map(m => m.tokens)) : sum(fact.projects.filter(p => p.key === pin).map(p => p.tokens)); } totals.set(b.startDate, (totals.get(b.startDate) ?? 0n) + tokens); }
  const start = all.startDate, n = Math.min(366, span(start, all.endDate)), first = weekdayOf(start), cols = Math.ceil((n + first) / 7), bands = w / h > 2.6 || cols < 20 ? 1 : 2, half = Math.ceil(cols / bands), gap = 42, x0 = 60, c = Math.max(3, Math.min((w - x0 - 24) / half, (h - 150 - (bands - 1) * gap) / (7 * bands), 44)), x = (w - half * c + (x0 - 24)) / 2, y0 = (h - (7 * c * bands + (bands - 1) * gap)) / 2, max = [...totals.values()].reduce((m, v) => v > m ? v : m, 1n);
  const targets: Target[] = [], hits: Hit[] = [], labels: Label[] = [], rows: [string, string][] = []; let seen = '';
  for (let i = 0; i < n; i++) {
    const date = addDays(start, i), column = Math.floor((i + first) / 7), band = Math.floor(column / half), row = (i + first) % 7, px = x + (column % half + .5) * c, py = y0 + band * (7 * c + gap) + (row + .5) * c, tokens = totals.get(date) ?? null, inside = date >= view.startDate && date <= view.endDate;
    targets.push(tokens ? { x: px, y: py, s: c * .84, ink: 'strong', a: (.16 + .84 * Math.sqrt(ratio(tokens, max))) * (inside ? 1 : .55), hit: i, key: 'day', tool: null } : { x: px, y: py, s: c * .84, ink: 'empty', hollow: true, hit: i, key: 'day', tool: null });
    hits.push({ run: () => s.select(date, date), tip: <><TipTitle>{dayName(date)}</TipTitle><TipRow name={u.Word} value={tokens ? u.exact(tokens) : deep && !facts.days.has(date) && !facts.daysReady || s.gaps?.has(date) ? na : 'No saved usage'} /></> });
    if (date.endsWith('-01') && date.slice(0, 7) !== seen) { seen = date.slice(0, 7); labels.push({ id: `x${seen}`, x: px - c / 2, y: py - (row + .5) * c - 24, look: 'axis', node: monthName(date) }); }
    if (tokens) rows.push([date, u.exact(tokens)]);
  }
  for (const i of [0, 2, 4, 6]) labels.push({ id: `w${i}`, x: x - 44, y: y0 + (i + .5) * c - 9, look: 'axis', node: short[i] });
  return { targets, hits, labels, rows, lines: [], square: true, caption: <>One square, <b>one day</b>{deep && !facts.daysReady && <Mark>Incomplete</Mark>}</>, summary: `${u.Word} per day, ${all.startDate} to ${all.endDate}`, head: ['Day', u.Word] };
}

function sessions(s: Scope): Layout {
  const { w, h, view, facts, pin, measure } = s, kind = pin?.split(':')[0], tools = new Set(view.tools.map(t => t.tool));
  const list = s.records ? s.records.list.filter(x => x.endUtc !== null && Date.parse(x.endUtc) >= s.records!.from && Date.parse(x.endUtc) <= s.records!.to) : (facts.daysReady && facts.days.size ? [...facts.days.values()].flatMap(d => d.sessions) : view.sessions).filter(x => kind === 'project' ? pin === `project:${x.tool}:${x.project ?? ''}` : kind === 'model' ? x.tool === toolOf(pin!) : tools.has(x.tool));
  const read = (x: LocalSession) => measure === 'tokens' ? Number(BigInt(x.totalTokens)) : measure === 'value' ? x.estimatedValueUsdMicros === null ? null : Number(BigInt(x.estimatedValueUsdMicros)) : minutesOf(x);
  const points = [...new Map(list.filter(x => x.endUtc !== null).map(x => [sessionKey(x), x])).values()].map(x => ({ x, v: read(x) })).filter((p): p is { x: LocalSession; v: number } => p.v !== null && p.v > 0).sort((a, b) => Number(BigInt(b.x.totalTokens) - BigInt(a.x.totalTokens))).slice(0, POOL);
  const hidden = list.length - points.length, caption = <><b>{points.length}</b> {points.length === 1 ? 'session' : 'sessions'}{hidden > 0 && <span className="stage-note">{hidden}: {measure === 'duration' ? 'duration' : measure === 'value' ? 'value' : 'end time'} not available</span>}</>;
  if (!points.length) return none(caption);
  const x0 = 64, top = 56, base = h - 72, times = points.map(p => Date.parse(p.x.endUtc!)), t0 = Math.min(...times), t1 = Math.max(...times), reach = Math.max(3_600_000, t1 - t0), logs = points.map(p => Math.log10(p.v)), lo = Math.floor(Math.min(...logs) * 2) / 2 - .1, hi = Math.max(lo + 1, Math.ceil(Math.max(...logs) * 2) / 2) + .05, X = (t: number) => x0 + 16 + (t - t0) / reach * Math.max(1, w - x0 - 60), Y = (v: number) => base - 10 - (Math.log10(v) - lo) / (hi - lo) * Math.max(1, base - top - 20);
  // A large session is a cluster of circles. Each session has at least one.
  const all = sum(points.map(p => BigInt(p.x.totalTokens))), spare = POOL - points.length, text = (v: number) => measure === 'tokens' ? compactCount(BigInt(Math.round(v))) : measure === 'value' ? dollars(BigInt(Math.round(v))) : duration(Math.round(v)), targets: Target[] = [], hits: Hit[] = [];
  const when = (utc: string, o: Intl.DateTimeFormatOptions) => inZone(view.timeZone, o).format(Date.parse(utc)), size = points.length > 260 ? 5 : 7.5;
  for (const p of points) {
    const key = sessionKey(p.x), extra = Math.min(24, Math.floor(ratio(BigInt(p.x.totalTokens), all) * Math.min(spare, 360))), px = X(Date.parse(p.x.endUtc!)), py = Y(p.v), hit = hits.push({ run: () => s.toggle(key), tip: () => <><TipTitle>{when(p.x.endUtc!, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</TipTitle><TipRow tint={localLogToolTints[p.x.tool]} name={localLogToolNames[p.x.tool]} value={exact.format(BigInt(p.x.totalTokens))} /><TipRow name="Project" value={p.x.project === null ? na : <bdi>{p.x.project}</bdi>} /><TipRow name="Duration" value={duration(minutesOf(p.x))} /><TipRow name="Estimated value" value={p.x.estimatedValueUsdMicros === null ? na : dollars(p.x.estimatedValueUsdMicros)} /></> }) - 1;
    for (let j = 0; j <= extra && targets.length < POOL; j++) { const a = j * 2.39996, r = size * .66 * Math.sqrt(j); targets.push({ x: px + Math.cos(a) * r, y: py + Math.sin(a) * r, s: size, round: true, ink: tint(p.x.tool), hit, key, tool: p.x.tool }); }
  }
  const lines: Line[] = [], labels: Label[] = [], marks = measure === 'duration' ? [1, 5, 15, 60, 240, 960] : Array.from({ length: 24 }, (_, i) => 10 ** i);
  for (const v of marks) if (Math.log10(v) >= lo && Math.log10(v) <= hi) { lines.push({ kind: 'line', a: [x0, Y(v)], b: [w - 24, Y(v)] }); labels.push({ id: `y${v}`, x: x0 - 12, y: Y(v) - 9, anchor: 1, look: 'axis', node: text(v) }); }
  const ticks = Math.max(2, Math.min(6, Math.floor(w / 170))); for (let i = 0; i < ticks; i++) labels.push({ id: `x${i}`, x: X(t0 + reach * i / (ticks - 1)), y: base + 9, anchor: i / (ticks - 1), look: 'axis', node: when(new Date(t0 + reach * i / (ticks - 1)).toISOString(), reach > 4 * 86_400_000 ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', hour: 'numeric' }) });
  return { targets, hits, labels, lines, square: false, caption, summary: `${points.length} sessions by end time and ${measure}`, head: ['Session', measure === 'tokens' ? 'Tokens' : measure === 'value' ? 'Estimated value' : 'Duration'], rows: points.slice(0, 100).map(p => [`${localLogToolNames[p.x.tool]}, ${when(p.x.endUtc!, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`, text(p.v)]) };
}

function left(s: Scope): Layout {
  const { w, h, profiles, quotas, gate, now } = s, own = profiles.flatMap(profile => windowsOf(quotas[profile.id]).map(x => ({ profile, quota: quotas[profile.id]!, ...x, key: windowKey(gate, profile.id, x.limit, x.window.label) }))).slice(0, 32), n = own.length;
  if (!n) return none('Not available');
  // One square is the smallest whole percent that the pool can draw for every window.
  const each = [100, 50, 25, 20, 10].find(v => v * n <= POOL) ?? 10;
  const percent = 100 / each, gridW = each >= 50 ? 10 : 5, gridH = each / gridW;
  const head = 104, top = 22, gapX = Math.min(40, w * .035);
  // Keep a readable grid even when several accounts need a scrolling stage.
  const across = Math.max(1, Math.floor((w - 48 + gapX) / (104 + gapX)));
  const minHeight = top + Math.ceil(n / across) * (head + 10 + gridH * 9) + 48;
  const axis = n <= 8 && h >= Math.max(420, minHeight + 136);
  const foot = axis ? 150 : 14, room = h - top - foot - 34;
  let best: { c: number; cols: number } | null = null;
  for (let cols = 1; cols <= n; cols++) { const gap = cols > 1 ? gapX : 0, rows = Math.ceil(n / cols), c = Math.min((w - 48 - gap * (cols - 1)) / cols / gridW, (room / rows - head - 10) / gridH, 46); if ((!best || c > best.c) && (w - 48 - gap * (cols - 1)) / cols > 96) best = { c, cols }; }
  const { c, cols } = { c: Math.max(3, best?.c ?? 8), cols: best?.cols ?? Math.min(n, 2) }, gap = cols > 1 ? gapX : 0, rows = Math.ceil(n / cols), cell = Math.max(gridW * c, 96), bw = cols * cell + (cols - 1) * gap, bh = gridH * c + head + 10, x0 = Math.max(24, (w - bw) / 2), y0 = Math.max(top, top + (room - rows * bh) / 2), targets: Target[] = [], hits: Hit[] = [], labels: Label[] = [], lines: Line[] = [];
  own.forEach((o, k) => {
    const x = x0 + k % cols * (cell + gap), y = y0 + Math.floor(k / cols) * bh, v = o.window.derivedRemainingPercent, level = v <= 10 ? 'low' : v <= 25 ? 'warn' : 'strong', full = v === 0 ? 0 : Math.max(1, Math.round(v / percent)), reset = o.window.resetsAtUnix;
    const role = o.quota.limits.find(l => l.limitId === o.limit)?.primary === o.window ? 'primary' : 'secondary';
    const comparison = o.quota.freshness === 'fresh' && o.window.resetState !== 'due' && (reset === null || reset > now)
      ? s.comparison?.(o.quota, o.limit, role, o.window.windowDurationMins) : null;
    let reference = full;
    let ghosted = false;
    if (comparison) {
      const { usual, difference, content } = comparison;
      reference = Math.max(0, Math.min(each, Math.round(usual / percent)));
      ghosted = true;
      const inspect = () => s.open({ label: 'Usual remaining (Ghost Mode)', title: <>{o.profile.label} · {o.window.label}</>, content });
      const signWord = difference > 0 ? `+${difference} pts ahead` : difference < 0 ? `−${Math.abs(difference)} pts below` : 'on usual pace';
      labels.push({ id: 'ghost:' + o.key, x, y: y + 76, width: cell + gap - 6, run: inspect, focus: o.key,
        name: o.profile.label + ' ' + o.window.label + ' usually ' + usual + '%',
        node: <span className="ghost-caption">Usually {usual}%{cell >= 138 && <> · {signWord}</>}</span> });
      if (reference > 0) {
        const mark = reference - 1;
        const bx = x + (mark % gridW + .5) * c, by = y + head + (gridH - 1 - Math.floor(mark / gridW) + .5) * c;
        lines.push({ kind: 'bracket', a: [bx, by], b: [c * .51, Math.max(2.5, c * .22)], strong: true });
      }
    }
    const hit = hits.push({ run: () => s.toggle(o.key), tip: <><TipTitle><bdi>{o.profile.label}</bdi></TipTitle><TipRow name="Limit" value={<bdi>{o.name}</bdi>} /><TipRow name={`${o.window.label} left`} value={`${v}%`} /><TipRow name="Resets" value={reset === null ? na : s.when(new Date(reset * 1000))} /></> }) - 1;
    for (let j = 0; j < each; j++) {
      const aboveUsual = ghosted && j < full && j >= reference;
      const belowUsual = ghosted && j >= full && j < reference;
      targets.push({
        x: x + (j % gridW + .5) * c, y: y + head + (gridH - 1 - Math.floor(j / gridW) + .5) * c,
        s: c * .84, hit, key: o.key, tool: gate,
        ink: aboveUsual || belowUsual ? 'usual' : j < full ? level : 'empty',
        hollow: j >= full,
        ...(belowUsual ? { dashed: true } : {}),
      });
    }
    labels.push({ id: `v:${o.key}`, x, y: y - 2, look: 'center', anchor: 0, low: v <= 10, node: <b>{v}%</b>, focus: o.key, name: `${o.profile.label}, ${o.window.label}: ${v}% left`, run: () => s.open({ label: `${o.window.label} details`, title: <bdi>{o.profile.label}</bdi>, content: <dl className="detail-rows"><dt>Limit</dt><dd><bdi>{o.name}</bdi></dd><dt>Window</dt><dd>{o.window.label}</dd><dt>Left</dt><dd>{v}%, derived from {o.window.usedPercent}% used</dd><dt>Resets</dt><dd>{reset === null ? na : s.when(new Date(reset * 1000))}</dd><ReadingDetails quota={o.quota} /></dl> }) },
      { id: `n:${o.key}`, x, y: y + 37, width: cell + gap - 8, focus: o.key, pin: o.key, node: <><b><bdi>{o.profile.label}</bdi></b> <span>{o.window.label}</span></> }, { id: `r:${o.key}`, x, y: y + 57, look: 'axis', width: cell + gap - 8, node: reset === null ? na : <ResetCountdown phrase resetsAtUnix={reset} /> });
  });
  const ahead = own.flatMap(o => o.window.resetsAtUnix === null ? [] : [{ o, hours: (o.window.resetsAtUnix - now) / 3600 }]).filter(r => r.hours > 0).sort((a, b) => a.hours - b.hours);
  if (axis && ahead.length) {
    const ay = h - 66, last = Math.max(168, ...ahead.map(r => r.hours)), px = (hours: number) => 40 + Math.log10(1 + hours * 2) / Math.log10(1 + last * 2) * (w - 80);
    lines.push({ kind: 'line', a: [40, ay], b: [w - 40, ay] });
    for (const [hours, name] of [[0, 'Now'], [1, '1h'], [5, '5h'], [24, '1d'], [72, '3d'], [168, '7d']] as const) { lines.push({ kind: 'line', a: [px(hours), ay - 3], b: [px(hours), ay + 3] }); labels.push({ id: `x${hours}`, x: px(hours), y: ay + 8, anchor: hours === 0 ? 0 : hours === 168 && last === 168 ? 1 : .5, look: 'axis', node: name }); }
    // A name takes the lowest level where it meets no other name and no other line.
    const taken: { l: number; r: number; x: number; level: number }[] = [];
    ahead.forEach(r => { const x = px(r.hours), side = x > w - 150 ? 1 : x < 110 ? 0 : .5, wide = 16 + (r.o.profile.label.length + r.o.window.label.length) * 6.6, l = x - wide * side, e = x + wide * (1 - side), clash = (level: number) => taken.some(t => t.level === level && l < t.r && t.l < e || t.level > level && t.x > l && t.x < e || level > t.level && x > t.l && x < t.r), level = [0, 1, 2, 3].find(v => !clash(v)) ?? 3, up = 18 + level * 19; taken.push({ l, r: e, x, level }); lines.push({ kind: 'line', a: [x, ay - up], b: [x, ay], strong: true }); labels.push({ id: `t:${r.o.key}`, x, y: ay - up - 19, anchor: side, focus: r.o.key, pin: r.o.key, low: r.o.window.derivedRemainingPercent <= 10, node: <><b><bdi>{r.o.profile.label}</bdi></b> <span>{r.o.window.label}</span></> }); });
  }
  return { minHeight, targets, hits, labels, lines, square: true, caption: <>One square, <b>{percent}%</b> left</>, summary: 'Left on each account', head: ['Window', 'Left'], rows: own.map(o => [`${o.profile.label}, ${o.name}, ${o.window.label}`, `${o.window.derivedRemainingPercent}%`]) };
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
function timeline(s: Scope): Layout {
  const { w, h, view } = s, records = s.records, u = unitOf(s);
  if (!records) return none('No saved sessions');
  const { from, to, list, pool } = records, begin = (x: LocalSession) => Date.parse(x.startUtc ?? x.endUtc!), end = (x: LocalSession) => Date.parse(x.endUtc!), inView = list.filter(x => x.endUtc !== null && end(x) >= from && begin(x) <= to), seen = u.value ? inView.filter(x => x.estimatedValueUsdMicros !== null) : inView, unpriced = inView.length - seen.length;
  if (!list.some(x => x.endUtc !== null)) return none('No saved sessions');
  const size = (x: LocalSession) => u.value ? BigInt(x.estimatedValueUsdMicros ?? 0) : BigInt(x.totalTokens), drawn = seen.length > pool ? [...seen].sort((a, b) => size(b) > size(a) ? 1 : -1).slice(0, pool) : seen;
  // A lane is a project. A tool that reports no project has its own lane. The lanes keep their order while the window moves.
  const lane = (x: LocalSession) => x.project === null ? `tool:${x.tool}` : `project:${x.tool}:${x.project}`, weight = new Map<string, bigint>(); for (const x of list) weight.set(lane(x), (weight.get(lane(x)) ?? 0n) + size(x));
  const top = 46, bottom = w < 560 ? 92 : 58, x0 = w < 700 ? 104 : 150, room = Math.max(40, h - top - bottom), most = Math.max(2, Math.floor(room / 26)), ranked = [...weight].sort((a, b) => b[1] > a[1] ? 1 : -1).map(([key]) => key), named = ranked.length > most ? ranked.slice(0, most - 1) : ranked, lanes = ranked.length > named.length ? [...named, 'other'] : named, height = room / lanes.length, at1 = new Map(lanes.map((key, i) => [key, i]));
  const X = (time: number) => x0 + (time - from) / Math.max(1, to - from) * (w - x0 - 24), biggest = drawn.reduce((m, x) => size(x) > m ? size(x) : m, 1n), slots = slotsFor(records, drawn), targets: Target[] = [], hits: Hit[] = [], local = (time: number, o: Intl.DateTimeFormatOptions) => inZone(view.timeZone, o).format(time), full: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  for (const x of drawn) {
    const key = sessionKey(x), s1 = Math.max(4, Math.min(height * .62, 4 + Math.sqrt(ratio(size(x), biggest)) * height * .55)), row = at1.get(lane(x)) ?? lanes.length - 1, spread = [...key].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) / 4294967296, left1 = x.startUtc === null ? X(end(x)) : Math.max(x0, X(begin(x))), wide = x.startUtc === null ? 0 : Math.min(w - 24, X(end(x))) - left1;
    const hit = hits.push({ run: () => s.toggle(key), tip: () => <><TipTitle>{x.startUtc ? <>{local(begin(x), full)} – {local(end(x), { hour: 'numeric', minute: '2-digit' })}</> : local(end(x), full)}</TipTitle><TipRow tint={localLogToolTints[x.tool]} name={localLogToolNames[x.tool]} value={exact.format(BigInt(x.totalTokens))} /><TipRow name="Project" value={x.project === null ? na : <bdi>{x.project}</bdi>} /><TipRow name="Duration" value={duration(minutesOf(x))} /><TipRow name="Estimated value" value={x.estimatedValueUsdMicros === null ? na : dollars(x.estimatedValueUsdMicros)} /></> }) - 1;
    targets[slots.get(key)!] = { x: left1 + (wide > s1 ? s1 / 2 : 0), y: top + height * (row + .5) + (spread - .5) * Math.max(0, height - s1 - 5), s: s1, ...(wide > s1 ? { w: wide } : {}), round: true, ink: tint(x.tool), a: .92, hit, key, group: lane(x), tool: x.tool };
  }
  const labels: Label[] = lanes.map((key, i): Label => { const name = key === 'other' ? 'Other' : key.startsWith('tool:') ? localLogToolNames[toolOf(key)] : records.names(key); return { id: `lane:${key}`, x: 20, y: top + height * (i + .5) - 10, width: x0 - 34, ...(key === 'other' ? {} : { focus: key, pin: key }), node: <b><bdi>{name}</bdi></b> }; });
  const stride = steps.find(v => v / (to - from) * (w - x0) > 92) ?? steps.at(-1)!, zone = new Date(from).toLocaleString('sv-SE', { timeZone: view.timeZone }), shift = Date.parse(`${zone.replace(' ', 'T')}Z`) - Math.floor(from / 1000) * 1000;
  for (let time = Math.ceil((from + shift) / stride) * stride - shift; time < to; time += stride) { const x = X(time); if (x < w - 60) labels.push({ id: `x:${stride}:${time}`, x, y: h - bottom + 4, look: 'axis', node: stride < 86_400_000 && local(time, { hour: 'numeric', hourCycle: 'h23' }) !== '00' && local(time, { hour: '2-digit', hourCycle: 'h23' }) !== '00' ? local(time, { hour: 'numeric' }) : local(time, { month: 'short', day: 'numeric' }) }); }
  const lines = lanes.map((_, i): Line => ({ kind: 'line', a: [x0, top + height * (i + 1)], b: [w - 24, top + height * (i + 1)] })), untimed = drawn.filter(x => x.startUtc === null).length;
  return { targets, lines, labels, hits, square: false, caption: <><b>{drawn.length < seen.length ? `${exact.format(drawn.length)} largest of ${exact.format(seen.length)}` : exact.format(seen.length)}</b> {seen.length === 1 ? 'session' : 'sessions'}{untimed > 0 && <span className="stage-note">{exact.format(untimed)}: start not available</span>}{unpriced > 0 && <span className="stage-note">{exact.format(unpriced)}: value not available</span>}</>, summary: 'Sessions by time and project', head: ['Session', u.Word], rows: seen.slice(0, 100).map(x => [`${localLogToolNames[x.tool]}, ${local(end(x), full)}`, u.exact(size(x))]) };
}

// An estimate that some part in view lacks is named in every caption of the value view.
const marked = (scene: (s: Scope) => Layout) => (s: Scope): Layout => { const out = scene(s); return s.measure === 'value' && s.missing ? { ...out, caption: <>{out.caption}<Mark>Incomplete</Mark></> } : out; };
export const draw: Record<Exclude<SceneId, 'accounts' | 'table'>, (s: Scope) => Layout> = { total: marked(total), parts: marked(parts), days: marked(days), map: marked(map), clock, week, year: marked(year), timeline: marked(timeline), sessions: marked(sessions), left };
/** True when a square belongs to the entity in focus, or when the data cannot tell them apart. */
export const lit = (focus: string | null) => focus === null ? null : (t: { key?: string | null; tool?: string | null; group?: string }) => !t.key || t.key === 'day' || (t.group && focus.startsWith('project:') ? t.group === focus : relates(focus, t.key, t.tool));
