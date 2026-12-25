import type { ReactNode } from 'react';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { apportion } from '../report/groups';
import { TipRow, TipTitle, inked } from '../viz';
import type { Line, Place, Target } from './field';
import { keysFor, larger, level, levels, px, rack, side, tickFor, unitFor } from './keys';
import type { Unit } from './measure';
import { na, none, noUsage, oneKey, phone, sum, tint, toolRows, type Hit, type Label, type Layout, type Part, type Scope } from './scenes';

// Bars of keys, straight or around a knob, for every picture that has one bar for each time.
const formats = new Map<string, Intl.DateTimeFormat>();
/** One formatter for each zone and shape. A new one for each mark is slow. */
export function inZone(zone: string, options: Intl.DateTimeFormatOptions) { const key = `${zone}${JSON.stringify(options)}`; let f = formats.get(key); if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }); formats.set(key, f); } return f; }
export { dayName, exact, monthName } from '../usage-format';
export const short = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const hourName = (h: number) => `${String(h).padStart(2, '0')}:00`;
export const ratio = (part: bigint, whole: bigint) => whole > 0n ? Number(part * 1_000_000n / whole) / 1_000_000 : 0;
export const nameOf = (key: string) => key.split(':').slice(2).join(':');
export const biggest = (list: bigint[]) => list.reduce((m, v) => v > m ? v : m, 0n);
/** One shade for each step of brightness, from nothing to the largest value. */
export const Ramp = ({ inks, most }: { inks: string[]; most: string }) => <span className="ramp">0{inks.map(ink => <span key={ink}>{levels.map(b => <i key={b} {...inked(ink)} style={{ '--b': `${b * 100}%` } as React.CSSProperties} />)}</span>)}{most}</span>;
/** The tool that used most. Its colour stands for a cell that several tools share. */
export const leader = (cell: Iterable<readonly [LocalLogTool, bigint]>) => [...cell].reduce<readonly [LocalLogTool, bigint] | null>((top, c) => !top || c[1] > top[1] ? c : top, null)?.[0] ?? null;
/** One colour for all tokens, unless the picture may tell the tools apart. */
export const plainInk = (s: Scope) => s.pin?.startsWith('model:') ? s.ink(s.pin) : s.tool || s.pin?.startsWith('tool:') || s.pin?.startsWith('project:') ? tint(s.tool ?? s.pin!.split(':')[1] as LocalLogTool) : 'other';
export const rampOf = (s: Scope, tools: LocalLogTool[], most: bigint, u: Unit) => <Ramp inks={s.colour === 'tokens' || tools.length > 4 ? [s.colour === 'tokens' ? plainInk(s) : 'other'] : tools.map(tint)} most={u.compact(most)} />;

export type Bar = { id: string; name: string; axis: string; parts: Part[]; total: bigint; run?: (() => void) | undefined; /** Why a bar has nothing. */ note?: string };
const tipOf = (bar: Bar, u: Unit) => <><TipTitle>{bar.name}</TipTitle>{bar.parts.length === 0 ? <TipRow name={bar.note ?? 'No saved usage'} value="" /> : <>{[...bar.parts].sort((a, b) => b.tokens > a.tokens ? 1 : -1).slice(0, 8).map(p => <TipRow key={p.key} ink={p.ink} name={<bdi>{p.name}</bdi>} value={u.exact(p.tokens)} />)}{bar.parts.length > 1 && <TipRow strong name="Total" value={u.exact(bar.total)} />}</>}</>;
/** Colour and brightness of each key of a bar, in the order of its parts. */
function filled(s: Scope, bar: Bar, unit: bigint, most: bigint): Pick<Target, 'ink' | 'a' | 'key' | 'tool'>[] {
  const count = keysFor(bar.total, unit), own = apportion(bar.parts.map(p => p.tokens), count), one = plainInk(s), a = s.colour === 'tokens' ? level(ratio(bar.total, most)) : 1;
  return bar.parts.flatMap((p, i) => Array.from({ length: own[i]! }, () => ({ ink: s.colour === 'tokens' ? one : s.colour === 'models' || s.pin?.startsWith('model:') ? p.ink : tint(p.tool), a, key: p.key, tool: p.tool })));
}
export const peakOf = (bars: Bar[]) => bars.reduce((b, bar, k) => bar.total > bars[b]!.total ? k : b, 0);

type Column = { every?: number; average?: string; peak: (bar: Bar) => () => void; /** The usual amount of each bar, as a white line. */ usual?: bigint[]; /** The bars that have no keys, because their time has not come. */ hole?: (bar: number) => boolean; left?: number; right?: number };
/** Columns of keys on one scale. */
export function columns(s: Scope, u: Unit, bars: Bar[], { every, average, peak, usual, hole, left, right: own }: Column): Pick<Layout, 'targets' | 'bed' | 'lines' | 'labels' | 'hits' | 'unit'> {
  const { w, h } = s, n = bars.length, ph = phone(w), l = left ?? (ph ? 40 : 54), right = own ?? (ph ? 10 : 16), top = ph ? 24 : 32, bottom = 26, W = w - l - right, H = h - top - bottom, all = sum(bars.map(b => b.total)), most = s.hold('columns', biggest([...bars.map(b => b.total), ...usual ?? []]) || 1n), dw = W / n;
  let unit = s.hold('columns:unit', unitFor(all || most, ph ? 1248 : 1400)), best = { m: 1, pitch: 1 };
  for (let turn = 0; turn < 40; turn++, unit = larger(unit)) {
    best = { m: 1, pitch: 0 };
    for (let m = 1; m <= 14; m++) { const pitch = px(Math.min(dw / (m + (n > 1 ? .45 : 0)), H / Math.ceil(ratio(most, unit) / m || 1), 30)); if (pitch > best.pitch) best = { m, pitch }; }
    if (best.pitch >= (ph ? 4.5 : 7)) break;
  }
  const { m, pitch } = best, size = side(pitch), rows = Math.max(1, Math.floor(H / pitch)), base = h - bottom, y = (v: number) => base - v / (Number(unit) * m) * pitch;
  const targets: Target[] = [], bed: NonNullable<Layout['bed']> = [], lines: Line[] = [], labels: Label[] = [], hits: Hit[] = [], step = tickFor(most / BigInt(Math.max(2, Math.floor(H / 70))) || 1n), high = peakOf(bars);
  for (let v = 0n; y(Number(v)) > top - 6; v += step) { labels.push({ id: `y${v}`, x: l - 9, y: y(Number(v)), ax: 1, ay: .5, look: 'axis', node: v ? u.compact(v) : '0' }); if (v) lines.push({ kind: 'line', a: [l - 5, y(Number(v))], b: [l - 1, y(Number(v))], ink: 'tick' }); }
  let mark: { x: number; y: number; half: number } | null = null;
  bars.forEach((bar, j) => {
    const x = l + dw * j + (dw - m * pitch) / 2, keys = filled(s, bar, unit, most);
    if (!hole?.(j)) rack(bed, x, base - rows * pitch, m, rows, pitch);
    if (usual?.[j]) lines.push({ kind: 'line', a: [x - 3, y(Number(usual[j]))], b: [x + m * pitch + 3, y(Number(usual[j]))], ink: 'strong', width: 2 });
    keys.forEach((key, i) => targets.push({ id: `${bar.id},${i}`, x: x + (i % m + .5) * pitch, y: base - (Math.floor(i / m) + .5) * pitch, s: size, ...key }));
    hits.push({ area: { x: x - 2, y: base - rows * pitch - 1, w: m * pitch + 3, h: rows * pitch + 2 }, tip: () => tipOf(bar, u), run: bar.run });
    if (j === high && bar.total > 0n) {
      const text = u.compact(bar.total), half = text.length * 3.4 + 6;
      mark = { x: Math.max(l + half, Math.min(x + m * pitch / 2, w - half - 2)), y: base - Math.ceil(keys.length / m) * pitch - 19, half };
      labels.push({ id: 'peak', x: mark.x, y: mark.y, ax: .5, look: 'tag', node: <b>{text}</b>, name: `${bar.name}: ${u.exact(bar.total)} ${u.word}`, run: peak(bar) });
    }
  });
  if (average && n > 2 && all > 0n) {
    const v = all / BigInt(n), line = y(Number(v)), text = `Average ${average}, ${u.compact(v)}`, wide = text.length * 5.7 + 10, spot = mark as { x: number; y: number; half: number } | null;
    const meets = (from: number) => !!spot && spot.x + spot.half > from && spot.x - spot.half < from + wide && Math.abs(spot.y - (line - 18)) < 18, aside = meets(w - right - wide);
    lines.push({ kind: 'line', a: [l, line], b: [w - right + 4, line], ink: 'strong', width: 1.2, dash: [5, 4] });
    labels.push({ id: 'average', x: aside ? l : w - right + 2, y: aside && meets(l) ? line + 3 : line - 18, ax: aside ? 0 : 1, look: 'tag', node: text });
  }
  const stride = every ?? Math.max(1, Math.ceil((n <= 9 ? 44 : 58) / dw));
  bars.forEach((bar, j) => { if (j % stride === 0 && (j + stride * .6 < n || j === 0 || every)) labels.push({ id: `x${bar.id}`, x: Math.max(l - 4, Math.min(w - right, l + dw * (j + .5))), y: base + 7, ax: .5, look: 'axis', node: bar.axis }); });
  return { targets, bed, lines, labels, hits, unit: oneKey(unit, u) };
}

const quarter = Math.PI / 2;
/** The smallest turn that gives a square the same look. */
const turn = (a: number) => { let t = a % quarter; if (t > quarter / 2) t -= quarter; if (t < -quarter / 2) t += quarter; return t; };
type Around = { hub: { id: string; name?: string; run?: () => void; text?: [string, string] }; clock?: boolean };
/** The same bars around a knob. The knob points at the part under the pointer, or at the largest one. */
export function around(s: Scope, u: Unit, bars: Bar[], { hub, clock }: Around): Pick<Layout, 'targets' | 'bed' | 'lines' | 'labels' | 'hits' | 'unit'> {
  const { w, h } = s, n = bars.length, ph = phone(w), cx = w / 2, cy = h / 2, R = Math.max(40, Math.min(w, h) / 2 - (ph ? 20 : 26)), A = Math.PI * 2 / n, all = sum(bars.map(b => b.total)), most = s.hold('around', biggest(bars.map(b => b.total)) || 1n), low = ph ? 5 : 8;
  let unit = s.hold('around:unit', unitFor(all || most, ph ? 520 : 1180)), rings: [number, number][] = [], c = low, r0 = R * .34;
  for (let round = 0; round < 40 && !rings.length; round++) {
    const need = Math.max(1, Math.ceil(ratio(most, unit)));
    for (c = 24; c >= low; c -= .5) {
      const own: [number, number][] = []; let room = 0;
      r0 = Math.max(R * .34, c * n / (Math.PI * 2) / .94);
      for (let r = r0 + c * .55; r + c / 2 <= R; r += c) { const m = Math.max(1, Math.floor(r * A * .88 / c)); own.push([r, m]); room += m; }
      if (room >= need) { rings = own; break; }
    }
    if (!rings.length) unit = larger(unit);
  }
  const size = side(c), targets: Target[] = [], bed: NonNullable<Layout['bed']> = [], lines: Line[] = [], labels: Label[] = [], hits: Hit[] = [], high = peakOf(bars), amount = (bar: Bar) => bar.parts.length ? u.compact(bar.total) : '—';
  bars.forEach((bar, j) => {
    const keys = filled(s, bar, unit, most); let i = 0;
    for (const [r, m] of rings) for (let e = 0; e < m; e++, i++) {
      const a = (j + .5) * A - quarter + (e - (m - 1) / 2) * c / r * 1.02, spot = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, s: size, rot: turn(a) };
      bed.push(spot);
      if (keys[i]) targets.push({ id: `${bar.id},${i}`, ...spot, ...keys[i]! });
    }
    hits.push({ area: { cx, cy, r0: r0 - 3, r1: R + 3, a0: j * A - quarter + .012, a1: (j + 1) * A - quarter - .012 }, hub: [amount(bar), bar.axis, (j + .5) * A], tip: () => tipOf(bar, u), run: bar.run });
  });
  const knob = Math.max(24, (r0 - c * .2 - (ph ? 4 : 8)) * 2), rest: [string, string, number] = hub.text ? [...hub.text, 0] : [amount(bars[high]!), bars[high]!.axis, (high + .5) * A];
  labels.push({ id: hub.id, x: cx, y: cy, ax: .5, ay: .5, look: 'hub', width: knob, height: knob, ...(hub.name ? { name: hub.name } : {}), ...(hub.run ? { run: hub.run } : {}), node: over => <Hub size={knob} show={over?.hub ?? rest} /> });
  if (clock) for (let hour = 0; hour < 24; hour++) {
    const a = hour / 24 * Math.PI * 2 - quarter, main = hour % 6 === 0, from = R + (ph ? 4 : 6), long = main ? 0 : hour % 3 ? 3 : 6, away = R + (ph ? 11 : 15);
    if (long) lines.push({ kind: 'line', a: [cx + Math.cos(a) * from, cy + Math.sin(a) * from], b: [cx + Math.cos(a) * (from + long), cy + Math.sin(a) * (from + long)], ink: 'tick', width: 1.2 });
    if (main) labels.push({ id: `x${hour}`, x: cx + Math.cos(a) * away, y: cy + Math.sin(a) * away, ax: .5, ay: .5, look: 'axis', node: String(hour).padStart(2, '0') });
  } else {
    const stride = Math.max(1, Math.round(n / 8));
    bars.forEach((bar, j) => { if (j % stride || j && n - j < stride * .6) return; const a = (j + .5) * A - quarter, x = Math.cos(a), y = Math.sin(a); labels.push({ id: `x${bar.id}`, x: cx + x * (R + 9), y: cy + y * (R + (ph ? 9 : 12)), ax: x > .3 ? 0 : x < -.3 ? 1 : .5, ay: .5, look: 'axis', node: bar.axis }); });
  }
  return { targets, bed, lines, labels, hits, unit: oneKey(unit, u) };
}
/** The knob in the middle of a ring, with a display on its face. */
export const Hub = ({ size, show }: { size: number; show: [string, string, number] }) => <span className="hub" style={{ '--d': `${size.toFixed(1)}px`, '--a': `${show[2].toFixed(3)}rad` } as React.CSSProperties}><i><u /></i><span><b>{show[0]}</b><small>{show[1]}</small></span></span>;

/** A name beside its lane: two lines where there is room, or one. */
export const laneText = (name: ReactNode, rest: ReactNode, room: number, tight = rest) => room < 38 ? <span className="lane-line"><b><bdi>{name}</bdi></b><small>{tight}</small></span> : <><b><bdi>{name}</bdi></b><small>{rest}</small></>;
export { na, none, noUsage, toolRows, localLogToolNames, localLogToolTints };

/** A level from 0 to 100 as rows of keys, filled from the left. `was` marks the level before it. */
export function bar(out: { targets: Target[]; bed: Place[] }, o: { id: string; x: number; y: number; pitch: number; across: number; deep: number; value: number; was?: number | null; ink: string; low?: boolean; key?: string; tool?: string | null }) {
  const size = side(o.pitch), n = o.across * o.deep, full = o.value > 0 ? Math.max(1, Math.round(o.value / 100 * n)) : 0, was = o.was == null ? null : Math.round(o.was / 100 * n), own = { key: o.key ?? null, tool: o.tool ?? null };
  rack(out.bed, o.x, o.y, o.across, o.deep, o.pitch);
  for (let q = 0; q < n; q++) {
    const at = { id: `${o.id}${q}`, x: o.x + (Math.floor(q / o.deep) + .5) * o.pitch, y: o.y + (q % o.deep + .5) * o.pitch, s: size, ...own };
    if (q < full) out.targets.push({ ...at, ink: o.low ? 'low' : o.ink, ...(was !== null && q >= was ? { outline: 'usual' } : {}) });
    else if (was !== null && q < was) out.targets.push({ ...at, ink: 'usual', hollow: true });
  }
}
