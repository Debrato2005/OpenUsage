import { addDays, at, iso, weekdayOf, type Cube, DAY } from './cube';
import { minutesOf } from '../report/session-field';

// Places and paces of your own saved days. Everything here comes from saved counts of this device.
export type Entry = { id: string; name: string; tokens: bigint; from: string; to: string; note?: string };
export type Records = ReturnType<typeof recordsOf>;
export function recordsOf(cube: Cube) {
  const totals = new Map<string, bigint>(); for (const [date, row] of cube.totals) { const sum = [...row.values()].reduce((s, v) => s + v, 0n); if (sum > 0n) totals.set(date, sum); }
  const dates = [...totals.keys()].sort(), today = cube.end;
  const ranked = [...dates].sort((a, b) => totals.get(b)! > totals.get(a)! ? 1 : totals.get(b)! < totals.get(a)! ? -1 : a < b ? -1 : 1);
  let longest = { days: 0, end: '' }, run = 0; dates.forEach((date, i) => { run = i && addDays(dates[i - 1]!, 1) === date ? run + 1 : 1; if (run > longest.days) longest = { days: run, end: date }; });
  let current = 0; for (let d = totals.has(today) ? today : addDays(today, -1); totals.has(d); d = addDays(d, -1)) current++;
  const text = (d: string, o: Intl.DateTimeFormatOptions) => new Date(at(d)).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
  const group = (key: (d: string) => string, end: (d: string) => string, name: (d: string) => string) => { const map = new Map<string, bigint>(); for (const d of dates) map.set(key(d), (map.get(key(d)) ?? 0n) + totals.get(d)!); return [...map].map(([from, tokens]): Entry => ({ id: from, name: name(from), tokens, from: from < cube.start ? cube.start : from, to: end(from) > cube.end ? cube.end : end(from) })).sort((a, b) => b.tokens > a.tokens ? 1 : -1); };
  const days = ranked.map((d): Entry => ({ id: d, name: text(d, { weekday: 'short', month: 'short', day: 'numeric' }), tokens: totals.get(d)!, from: d, to: d }));
  const weeks = group(d => addDays(d, -weekdayOf(d)), d => addDays(d, 6), d => `Week of ${text(d, { month: 'short', day: 'numeric' })}`);
  const months = group(d => `${d.slice(0, 8)}01`, d => { const m = new Date(at(d)); m.setUTCMonth(m.getUTCMonth() + 1); return iso(m.getTime() - DAY); }, d => text(d, { month: 'long', year: 'numeric' }));
  const sessions = [...cube.days.values()].flatMap(d => d.sessions.map(s => ({ s, date: d.date, minutes: minutesOf(s) }))).sort((a, b) => BigInt(b.s.totalTokens) > BigInt(a.s.totalTokens) ? 1 : -1).slice(0, 25).map(({ s, date }): Entry => ({ id: `session:${s.tool}:${s.key}`, name: s.project ?? text(date, { month: 'short', day: 'numeric' }), tokens: BigInt(s.totalTokens), from: date, to: date, note: text(date, { month: 'short', day: 'numeric' }) }));
  const month = `${today.slice(0, 8)}01`, before = iso(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)), best = months.find(m => m.id !== month && m.id !== before && m.id >= cube.start) ?? null;
  const pace = (start: string) => { const out: bigint[] = []; let s = 0n; for (let i = 0; i < 31; i++) { const d = addDays(start, i); if (d.slice(0, 7) !== start.slice(0, 7) || d > today) break; s += totals.get(d) ?? 0n; out.push(s); } return out; };
  return { totals, count: ranked.length, place: new Map(ranked.map((date, i) => [date, i])), longest, current, boards: { Days: days, Weeks: weeks, Months: months, Sessions: sessions },
    pace: { now: pace(month), before: before >= cube.start ? pace(before) : [], best: best ? pace(best.id) : [], names: { now: text(month, { month: 'long' }), before: text(before, { month: 'long' }), best: best?.name ?? '' } } };
}
