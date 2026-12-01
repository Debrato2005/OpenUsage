import type { ReactNode } from 'react';
import type { LeaderboardRank, LeaderboardRow, LocalUsageView } from '../contracts';
import { allTools, localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { pixels } from '../stage/glyphs';
import { POOL, type Target } from '../stage/field';
import { inZone, type Hit, type Label, type Layout } from '../stage/scenes';
import { at } from '../stage/facts';
import { TipRow, TipTitle } from '../viz';

const exact = new Intl.NumberFormat('en-US');
const whole = (value: string) => exact.format(BigInt(value));
export const money = (micros: string | null) => { if (micros === null) return 'Not available'; const digits = micros.padStart(7, '0'); return `$${whole(digits.slice(0, -6))}.${digits.slice(-6)}`; };
const amount = (row: LeaderboardRow, metric: LeaderboardRank['metric']) => metric === 'tokens' ? whole(row.totalTokens) : money(row.estimatedValueMicros);
/** Places for each square: 1, 2 or 5 times a power of ten, so that the pool holds all of them. */
function perSquare(places: number, room: number) { let unit = 1; for (;;) { for (const step of [1, 2, 5]) if (places / (unit * step) <= room) return unit * step; unit *= 10; } }

type Places = { count: number; own: number | null; name: string; under: ReactNode; ink: (first: number) => string; tip: (first: number, last: number, you: boolean) => ReactNode; run: (first: number) => (() => void) | undefined; caption: (per: number) => ReactNode; square?: boolean; summary: string; head: [string, string]; rows: [string, string][] };
/** Every place as one square, in rank order. The large number is the own rank, and the bright square is its place. */
function places({ count: total, own, name, under, ink, tip, run, caption, summary, head, rows }: Places, w: number, h: number): Layout {
  const { out, columns } = pixels(own === null ? '' : String(own)), lit = out.filter(p => p.on), side = w >= 760 && own !== null, x0 = 24, numberW = own === null ? 0 : side ? Math.min(w * .34, 420) : Math.min(w - 48, 300), pitch = own === null ? 0 : Math.max(2, Math.min(numberW / Math.max(1, columns), side ? Math.max(8, (h - 170) / 7) : 12));
  const per = perSquare(Math.max(1, total), POOL - lit.length), count = Math.ceil(total / per), gx = side ? x0 + Math.max(230, columns * pitch + 64) : x0, gy = side || own === null ? 24 : 7 * pitch + 76, gw = Math.max(40, w - gx - 24), gh = Math.max(40, h - gy - 52);
  let cell = Math.min(96, Math.floor(Math.sqrt(gw * gh / Math.max(1, count)))); while (cell > 3 && Math.ceil(count / Math.max(1, Math.floor(gw / cell))) * cell > gh) cell--;
  const across = Math.max(1, Math.floor(gw / cell)), lines = Math.ceil(count / across), y0 = side ? gy + Math.max(0, (gh - lines * cell) / 2) : gy, ny = side ? Math.max(16, (h - 7 * pitch) / 2 - 30) : 18;
  const targets: Target[] = lit.map(p => ({ x: x0 + (p.x + .5) * pitch, y: ny + (p.y + .5) * pitch, s: pitch * .88, ink: 'strong' })), hits: Hit[] = [], mine = own === null ? -1 : Math.floor((own - 1) / per);
  for (let i = 0; i < count; i++) {
    const first = i * per + 1, last = Math.min(total, first + per - 1), you = i === mine, act = run(first);
    const hit = hits.push({ tip: () => tip(first, last, you), ...(act ? { run: act } : {}) }) - 1;
    targets.push({ x: gx + (i % across + .5) * cell, y: y0 + (Math.floor(i / across) + .5) * cell, s: cell * (you ? .94 : .74), ink: you ? 'strong' : ink(first), hit });
  }
  const labels: Label[] = own === null ? [] : [{ id: 'rank', x: x0, y: ny, look: 'cover', width: columns * pitch, height: 7 * pitch, name, exact: String(own), run: run(own) ?? (() => {}) }, { id: 'of', x: x0, y: ny + 7 * pitch + 14, look: 'stack', width: Math.max(160, gx - x0 - 24), node: under }];
  return { targets, lines: [], ribbons: [], labels, hits, square: per > 1, caption: caption(per), summary, head, rows };
}

/** Everyone on the board. */
export function field(rank: LeaderboardRank, w: number, h: number, open: () => void): Layout {
  const people = Number(rank.totalParticipants), own = rank.entry ? Number(rank.entry.rank) : null, top = new Map((rank.board ?? []).map(row => [Number(row.rank), row]));
  return places({
    count: people, own, name: own === null ? '' : `Your rank: ${exact.format(own)}`, under: <><b>of {whole(rank.totalParticipants)} {people === 1 ? 'person' : 'people'}</b><span>@{rank.entry?.login}</span></>,
    ink: first => own !== null && first > own ? 'empty' : 'other', run: first => first === own || own !== null && first <= own && own < first + perSquare(people, POOL) ? open : undefined,
    tip: (first, last, you) => { const row = first === last ? you ? rank.entry : top.get(first) : undefined; return <><TipTitle>{first === last ? `Rank ${exact.format(first)}` : `Ranks ${exact.format(first)} to ${exact.format(last)}`}</TipTitle>{row && <TipRow name={`@${row.login}`} value={amount(row, rank.metric)} />}{you && <TipRow strong name="Your rank" value={exact.format(own!)} />}</>; },
    caption: per => people === 0 ? 'No people in this period' : per === 1 ? <><b>{exact.format(people)}</b> {people === 1 ? 'person' : 'people'}</> : `${exact.format(per)} people`, summary: own === null ? 'Own rank not available' : `Rank ${exact.format(own)} of ${whole(rank.totalParticipants)}`, head: ['Rank', 'Account'], rows: (rank.board ?? []).map(row => [row.rank, row.login]),
  }, w, h);
}

export type DayRank = { date: string; rank: number; total: bigint; parts: { tool: LocalLogTool; tokens: bigint }[] };
/** The days with saved usage, the largest first. Equal days keep the order of the calendar. */
export function rankDays(view: LocalUsageView): DayRank[] {
  const days = new Map<string, DayRank>();
  for (const b of view.buckets) { const tokens = BigInt(b.totalTokens); if (tokens === 0n) continue; const day = days.get(b.startDate) ?? { date: b.startDate, rank: 0, total: 0n, parts: [] }; day.total += tokens; day.parts.push({ tool: b.tool, tokens }); days.set(b.startDate, day); }
  const list = [...days.values()].sort((a, b) => a.total === b.total ? a.date < b.date ? -1 : 1 : a.total > b.total ? -1 : 1);
  list.forEach((day, i) => { day.rank = i + 1; day.parts.sort((a, b) => a.tokens === b.tokens ? allTools.indexOf(a.tool) - allTools.indexOf(b.tool) : a.tokens > b.tokens ? -1 : 1); });
  return list;
}
export const longDay = (date: string) => inZone('UTC', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(at(date));
/** The own days on this device. The last saved day is the bright one. */
export function ownDays(days: DayRank[], today: string, w: number, h: number, open: (day: DayRank) => void): Layout {
  const last = days.reduce<DayRank | null>((best, d) => !best || d.date > best.date ? d : best, null), name = (d: DayRank) => d.date === today ? 'Today, so far' : longDay(d.date);
  return places({
    count: days.length, own: last?.rank ?? null, name: last ? `${name(last)}: rank ${last.rank} of your ${days.length} days` : '', under: last && <><b>of your {exact.format(days.length)} {days.length === 1 ? 'day' : 'days'}</b><span>{name(last)}</span></>,
    ink: first => `${localLogToolTints[days[first - 1]!.parts[0]!.tool]}:0`, run: first => () => open(days[first - 1]!),
    tip: first => { const d = days[first - 1]!; return <><TipTitle>{exact.format(first)}. {name(d)}</TipTitle>{d.parts.map(p => <TipRow key={p.tool} tint={localLogToolTints[p.tool]} name={localLogToolNames[p.tool]} value={exact.format(p.tokens)} />)}<TipRow strong name="Total" value={exact.format(d.total)} /></>; },
    caption: () => <><b>{exact.format(days.length)}</b> {days.length === 1 ? 'day' : 'days'} with saved usage, largest first</>, summary: last ? `${name(last)} is rank ${last.rank} of ${days.length} days` : 'Not available', head: ['Day', 'Tokens'], rows: days.slice(0, 100).map(d => [longDay(d.date), exact.format(d.total)]),
  }, w, h);
}
