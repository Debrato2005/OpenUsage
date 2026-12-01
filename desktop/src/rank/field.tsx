import type { LeaderboardMetric, LeaderboardRank, LeaderboardRow, LocalUsageView } from '../contracts';
import { allTools, localLogToolNames, localLogToolTints } from '../local-tools';
import { compactCount } from '../overview-charts';
import { apportion, squareUnit } from '../report/groups';
import type { Line, Target } from '../stage/field';
import type { Hit, Label, Layout } from '../stage/scenes';
import { TipRow, TipTitle } from '../viz';

export const RANK_POOL = 1200;
const exact = new Intl.NumberFormat('en-US');
export const whole = (value: string) => exact.format(BigInt(value));
export const money = (micros: string | null) => { if (micros === null) return 'Not available'; const digits = micros.padStart(7, '0'); return `$${whole(digits.slice(0, -6))}.${digits.slice(-6)}`; };
/** The value that the board ranks. A row without an estimate has none. */
export const score = (row: LeaderboardRow, metric: LeaderboardMetric) => metric === 'tokens' ? BigInt(row.totalTokens) : row.estimatedValueMicros === null ? null : BigInt(row.estimatedValueMicros);
export const brief = (value: bigint | null, metric: LeaderboardMetric) => value === null ? 'Not available' : metric === 'tokens' ? compactCount(value) : `$${exact.format((value + 500_000n) / 1_000_000n)}`;
/** Places for each square: 1, 2 or 5 times a power of ten, so that the pool holds all of them. */
function perSquare(places: number, room: number) { let unit = 1; for (;;) { for (const step of [1, 2, 5]) if (places / (unit * step) <= room) return unit * step; unit *= 10; } }
function nice(value: bigint) { let unit = 1n; for (;;) { for (const step of [1n, 2n, 5n]) if (unit * step >= value) return unit * step; unit *= 10n; } }
const none = (caption: string): Layout => ({ targets: [], lines: [], ribbons: [], labels: [], hits: [], square: false, caption, summary: caption, head: ['Rank', 'Person'], rows: [] });
type Open = (row: LeaderboardRow) => void;
const summary = (rank: LeaderboardRank) => rank.entry ? `Rank ${whole(rank.entry.rank)} of ${whole(rank.totalParticipants)}` : 'Own rank not available';
const rowsOf = (rank: LeaderboardRank): [string, string][] => (rank.board ?? []).map(row => [`${row.rank} ${row.login}`, brief(score(row, rank.metric), rank.metric)]);
/** The published rows and the own row, in rank order. */
const published = (rank: LeaderboardRank) => { const list = [...rank.board ?? []]; if (rank.entry && !list.some(row => row.rank === rank.entry!.rank)) list.push(rank.entry); return list; };

/** Everyone, one square for each person. A published person stands at their value. The service publishes 100 people, so the others stand in one block at the left. */
export function fieldLayout(rank: LeaderboardRank, w: number, h: number, ink: string, open: Open): Layout {
  const { metric } = rank, people = Number(rank.totalParticipants), own = rank.entry, list = published(rank).filter(row => (score(row, metric) ?? 0n) > 0n), rest = Math.max(0, people - list.length);
  if (people === 0) return none('No people in this period');
  const top = 178, base = h - 72, per = perSquare(Math.max(1, rest), RANK_POOL - list.length - 4), extra = Math.ceil(rest / per), logs = list.map(row => Math.log10(Number(score(row, metric)!))), low = logs.length ? Math.min(...logs) : 0, high = logs.length ? Math.max(...logs) : 1, wide = w - 88, tall = Math.max(60, base - top);
  let c = 40, cols = 1, side = 0, stack = new Map<number, number>();
  for (; c > 4; c -= .5) { const rows = Math.floor(tall / c); side = extra ? Math.ceil(extra / rows) : 0; cols = Math.floor((wide - (side ? (side + 2) * c : 0)) / c); if (cols < 8) continue; cols = Math.min(cols, 64); stack = new Map(); for (const v of logs) { const b = Math.min(cols - 1, Math.floor((v - low) / (high - low + 1e-9) * cols)); stack.set(b, (stack.get(b) ?? 0) + 1); } if (Math.max(0, ...stack.values()) <= rows) break; }
  const rows = Math.max(1, Math.floor(tall / c)), x0 = 44 + (side ? (side + 2) * c : 0), pitch = (w - 44 - x0) / cols, targets: Target[] = [], hits: Hit[] = [], labels: Label[] = [], seen = new Map<number, number>(), mine = own ? Number(own.rank) : null, lines: Line[] = [{ kind: 'line', a: [x0, base + 1], b: [w - 44, base + 1] }];
  [...list].reverse().forEach(row => { const v = score(row, metric)!, b = Math.min(cols - 1, Math.floor((Math.log10(Number(v)) - low) / (high - low + 1e-9) * cols)), j = seen.get(b) ?? 0, me = own !== null && row.rank === own.rank; seen.set(b, j + 1); const x = x0 + (b + .5) * pitch, y = base - (j + .5) * c;
    const hit = hits.push({ run: () => open(row), tip: () => <><TipTitle>{row.login}</TipTitle><TipRow name="Rank" value={whole(row.rank)} /><TipRow name={metric === 'tokens' ? 'Tokens' : 'Estimated value'} value={metric === 'tokens' ? whole(row.totalTokens) : money(row.estimatedValueMicros)} /></> }) - 1;
    targets.push({ x, y, s: c * .84, ink: me ? ink : mine === null || Number(row.rank) > mine ? 'other' : 'strong', hit });
    if (me) labels.push({ id: 'you', x, y: base - Math.max(...[-2, -1, 0, 1, 2].map(k => stack.get(b + k) ?? 0)) * c - 44, anchor: .5, look: 'stack', node: <><b>you</b><span>{brief(v, metric)}</span></> }); });
  if (extra) {
    const hit = hits.push({ tip: () => <><TipTitle>{exact.format(rest)} {rest === 1 ? 'person' : 'people'}</TipTitle><TipRow name={metric === 'tokens' ? 'Tokens' : 'Estimated value'} value="Not published" /></> }) - 1;
    for (let i = 0; i < extra; i++) targets.push({ x: 44 + (Math.floor(i / rows) + .5) * c, y: base - (i % rows + .5) * c, s: c * .84, ink: 'empty', hit });
    lines.push({ kind: 'line', a: [44, base + 1], b: [44 + side * c, base + 1] });
    labels.push({ id: 'rest', x: 44, y: base + 10, look: 'axis', node: <>{exact.format(rest)} not published{per > 1 && `, ${exact.format(per)} in a square`}</> });
  }
  for (let e = Math.ceil(low * 2) / 2; e <= high; e += .5) { const x = x0 + (e - low) / (high - low + 1e-9) * (w - 44 - x0); if (!side || x > 44 + side * c + 150) labels.push({ id: `x${e}`, x, y: base + 10, anchor: .5, look: 'axis', node: brief(BigInt(Math.round(10 ** e)), metric) }); }
  return { targets, lines, ribbons: [], labels, hits, square: true, caption: 'One square, one person', summary: summary(rank), head: ['Rank and person', metric === 'tokens' ? 'Tokens' : 'Estimated value'], rows: rowsOf(rank) };
}

/** The board: a row of squares for each person, the top and the people around the own rank. */
export function boardLayout(rank: LeaderboardRank, w: number, h: number, ink: string, open: Open): Layout {
  const { metric, entry: own } = rank, list = published(rank);
  if (!list.length) return none(rank.board ? 'No people in this period' : 'Board not available');
  const most = Math.max(4, Math.min(16, Math.floor((h - 66) / 40))), at = own ? list.findIndex(row => row.rank === own.rank) : -1, shown = at < most ? list.slice(0, most) : [...list.slice(0, most - 5), ...list.slice(Math.min(at - 2, list.length - 5), at + 3).slice(0, 5)], x0 = w < 700 ? 150 : 214, room = Math.max(60, w - x0 - 130), c = 13, columns = Math.floor(room / c), values = shown.map(row => score(row, metric) ?? 0n), biggest = values.reduce((m, v) => v > m ? v : m, 1n), all = values.reduce((s, v) => s + v, 0n), one = nice(biggest * 10n / BigInt(columns * 2) / 10n > all / BigInt(RANK_POOL - shown.length) ? biggest / BigInt(columns * 2) + 1n : all / BigInt(RANK_POOL - shown.length) + 1n), height = (h - 66) / shown.length;
  const targets: Target[] = [], hits: Hit[] = [], labels: Label[] = [], lines: Line[] = [];
  shown.forEach((row, i) => { const v = values[i]!, me = own !== null && row.rank === own.rank, y = 18 + height * i, n = v === 0n ? 0 : Math.max(1, Number((v + one / 2n) / one));
    const hit = hits.push({ run: () => open(row), tip: () => <><TipTitle>{row.login}</TipTitle><TipRow name="Rank" value={whole(row.rank)} /><TipRow name="Tokens" value={whole(row.totalTokens)} /><TipRow name="Estimated value" value={money(row.estimatedValueMicros)} /></> }) - 1;
    for (let j = 0; j < n && targets.length < RANK_POOL; j++) targets.push({ x: x0 + (Math.floor(j / 2) + .5) * c, y: y + height / 2 + (j % 2 - .5) * c, s: c * .84, ink: me ? ink : 'strong', a: me ? 1 : .78, hit });
    if (i && Number(shown[i - 1]!.rank) + 1 !== Number(row.rank)) lines.push({ kind: 'line', a: [24, y], b: [w - 24, y] });
    labels.push({ id: `n${row.rank}`, x: 24, y: y + height / 2 - 10, width: x0 - 40, name: `Rank ${row.rank}, ${row.login}`, run: () => open(row), node: <><span className="rank-place">{whole(row.rank)}</span><b data-me={me || undefined}><bdi>{row.login}</bdi></b></> }, { id: `v${row.rank}`, x: Math.min(w - 112, x0 + Math.ceil(n / 2) * c + 14), y: y + height / 2 - 10, node: <b>{brief(score(row, metric), metric)}</b> }); });
  return { targets, lines, ribbons: [], labels, hits, square: true, caption: <>One square, <b>{brief(one, metric)}</b></>, summary: summary(rank), head: ['Rank and person', metric === 'tokens' ? 'Tokens' : 'Estimated value'], rows: rowsOf(rank) };
}

/** Before joining: the tokens of this device, in the colours of their tools. Nothing leaves the device. */
export function ownLayout(view: LocalUsageView, w: number, h: number): Layout {
  const parts = allTools.flatMap(tool => view.tools.filter(t => t.tool === tool && BigInt(t.totalTokens) > 0n).map(t => ({ tool, tokens: BigInt(t.totalTokens) }))), total = parts.reduce((s, p) => s + p.tokens, 0n);
  if (total === 0n) return none('No saved local usage for these dates');
  const unit = squareUnit(total, 560n), count = Math.max(1, Number((total + unit / 2n) / unit)), counts = apportion(parts.map(p => p.tokens), count), top = 132, tall = Math.max(40, h - top - 60), rows = Math.max(3, Math.round(Math.sqrt(count * tall / Math.max(1, w - 56)))), c = Math.min(tall / rows, (w - 56) / Math.ceil(count / rows), 44), targets: Target[] = [], hits: Hit[] = [];
  parts.forEach((part, i) => { const hit = hits.push({ tip: () => <><TipTitle>{localLogToolNames[part.tool]}</TipTitle><TipRow tint={localLogToolTints[part.tool]} name="Tokens" value={exact.format(part.tokens)} /></> }) - 1; for (let k = 0; k < counts[i]!; k++) { const n = targets.length; targets.push({ x: 28 + (Math.floor(n / rows) + .5) * c, y: top + (n % rows + .5) * c, s: c * .84, ink: `${localLogToolTints[part.tool]}:0`, hit, key: `tool:${part.tool}`, tool: part.tool }); } });
  return { targets, lines: [], ribbons: [], labels: [], hits, square: true, caption: <>One square, <b>{compactCount(unit)}</b> tokens on this device</>, summary: `${exact.format(total)} tokens on this device`, head: ['Tool', 'Tokens'], rows: parts.map(p => [localLogToolNames[p.tool], exact.format(p.tokens)]) };
}
