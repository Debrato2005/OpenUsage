import type { LocalSession } from '../contracts';
import { minutesOf } from '../report/session-field';
import { addDays, at, iso, weekdayOf, type Cube, DAY } from './cube';

// Levels, records, rarity and badges. Everything here comes from saved counts of this device.
// A badge states what was counted. It never claims skill, productivity or money paid.
export type Entry = { id: string; name: string; tokens: bigint; from: string; to: string; note?: string };
const tiers = ['Spark', 'Kindling', 'Ember', 'Flame', 'Blaze', 'Furnace', 'Inferno', 'Supernova', 'Singularity'];
/** Ten levels for every ten times more tokens. Level 30 starts at one million. */
export const levelAt = (level: number) => BigInt(Math.round(1000 * 10 ** (level / 10)));
export function levelOf(tokens: bigint) {
  let level = 0;
  while (level < 120 && tokens >= levelAt(level + 1)) level++;
  const low = level === 0 ? 0n : levelAt(level), high = levelAt(level + 1), tier = Math.min(tiers.length - 1, Math.floor(level / 10));
  return { level, tier: tiers[tier]!, tierIndex: tier, next: tiers[tier + 1] ?? null, low, high, part: high > low ? Math.max(0, Math.min(1, Number((tokens - low) * 10_000n / (high - low)) / 10_000)) : 1 };
}
export const rarities = ['Common', 'Rare', 'Epic', 'Legendary'] as const;

export type Game = ReturnType<typeof gameOf>;
export function gameOf(cube: Cube) {
  const totals = new Map<string, bigint>(); for (const [date, row] of cube.totals) { const sum = [...row.values()].reduce((s, v) => s + v, 0n); if (sum > 0n) totals.set(date, sum); }
  const dates = [...totals.keys()].sort(), all = dates.reduce((sum, d) => sum + totals.get(d)!, 0n);
  const ranked = [...dates].sort((a, b) => totals.get(b)! > totals.get(a)! ? 1 : totals.get(b)! < totals.get(a)! ? -1 : a < b ? -1 : 1);
  // Rarity is a place among your own days: the top 2%, 10% and 35%.
  const place = new Map(ranked.map((date, i) => [date, i])), n = ranked.length;
  const rarity = (date: string) => { const i = place.get(date); return i === undefined ? null : i < Math.max(1, n * .02) ? 3 : i < n * .1 ? 2 : i < n * .35 ? 1 : 0; };
  let longest = { days: 0, end: '' }, run = 0; dates.forEach((date, i) => { run = i && addDays(dates[i - 1]!, 1) === date ? run + 1 : 1; if (run > longest.days) longest = { days: run, end: date }; });
  const today = cube.end, last = totals.has(today) ? today : addDays(today, -1);
  let current = 0; for (let d = last; totals.has(d); d = addDays(d, -1)) current++;
  const group = (key: (d: string) => string, end: (d: string) => string, name: (d: string) => string) => { const map = new Map<string, bigint>(); for (const d of dates) map.set(key(d), (map.get(key(d)) ?? 0n) + totals.get(d)!); return [...map].map(([from, tokens]): Entry => ({ id: from, name: name(from), tokens, from: from < cube.start ? cube.start : from, to: end(from) > cube.end ? cube.end : end(from) })).sort((a, b) => b.tokens > a.tokens ? 1 : -1); };
  const text = (d: string, o: Intl.DateTimeFormatOptions) => new Date(at(d)).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
  const days: Entry[] = ranked.map(d => ({ id: d, name: text(d, { weekday: 'short', month: 'short', day: 'numeric' }), tokens: totals.get(d)!, from: d, to: d }));
  const weeks = group(d => addDays(d, -weekdayOf(d)), d => addDays(d, 6), d => `Week of ${text(d, { month: 'short', day: 'numeric' })}`);
  const months = group(d => `${d.slice(0, 8)}01`, d => { const m = new Date(at(d)); m.setUTCMonth(m.getUTCMonth() + 1); return iso(m.getTime() - DAY); }, d => text(d, { month: 'long', year: 'numeric' }));
  const sessions = [...cube.days.values()].flatMap(d => d.sessions.map(s => ({ s, date: d.date })));
  const topSessions: Entry[] = [...sessions].sort((a, b) => BigInt(b.s.totalTokens) > BigInt(a.s.totalTokens) ? 1 : -1).slice(0, 25).map(({ s, date }) => ({ id: `session:${s.tool}:${s.key}`, name: s.project ?? text(date, { month: 'short', day: 'numeric' }), tokens: BigInt(s.totalTokens), from: date, to: date, note: text(date, { month: 'short', day: 'numeric' }) }));
  const timed = sessions.map(x => ({ ...x, minutes: minutesOf(x.s) })).filter((x): x is { s: LocalSession; date: string; minutes: number } => x.minutes !== null);
  const marathon = timed.reduce<(typeof timed)[number] | null>((best, x) => !best || x.minutes > best.minutes ? x : best, null);
  const tools = new Map<string, bigint>(); for (const row of cube.totals.values()) for (const [tool, tokens] of row) tools.set(tool, (tools.get(tool) ?? 0n) + tokens);
  // Days that each tool won outright. A day with one tool only is not a contest.
  const wins = new Map<string, number>(), results: { date: string; winner: string }[] = []; for (const d of dates) { const row = [...cube.totals.get(d)!].filter(([, t]) => t > 0n).sort((a, b) => b[1] > a[1] ? 1 : -1); if (row.length > 1 && row[0]![1] !== row[1]![1]) { wins.set(row[0]![0], (wins.get(row[0]![0]) ?? 0) + 1); results.push({ date: d, winner: row[0]![0] }); } }
  const models = new Set([...cube.days.values()].flatMap(d => d.models.filter(m => m.tokens > 0n).map(m => m.key))), projects = new Set([...cube.days.values()].flatMap(d => d.projects.map(p => p.key)));
  const types = [...cube.days.values()].flatMap(d => d.tools).reduce((s, t) => ({ cache: s.cache + (t.types[3] ?? 0n), total: s.total + t.tokens }), { cache: 0n, total: 0n });
  const weekend = dates.filter(d => weekdayOf(d) > 4).length, night = cube.hours.filter(h => h.hour < 5).reduce((s, h) => s + h.tokens, 0n), hourly = cube.hours.reduce((s, h) => s + h.tokens, 0n);
  const perfect = weeks.filter(w => dates.filter(d => d >= w.from && d <= addDays(w.from, 6)).length === 7).length;
  const most = [...cube.days.values()].reduce((m, d) => Math.max(m, d.sessions.length), 0);
  let sum = 0n; const crossed = (goal: bigint) => { sum = 0n; for (const d of dates) { sum += totals.get(d)!; if (sum >= goal) return d; } return null; };
  const ten = (p: number) => 10n ** BigInt(p);
  const badge = (id: string, mark: string, name: string, have: number | bigint, goal: number | bigint, unit: string, date: string | null = null) => { const h = BigInt(have), g = BigInt(goal); return { id, mark, name, have: h, goal: g, unit, won: h >= g, part: g > 0n ? Math.min(1, Number(h * 1000n / g) / 1000) : 0, date }; };
  const badges = [
    ...([[6, '1M'], [7, '10M'], [8, '100M'], [9, '1B'], [10, '10B'], [11, '100B']] as const).map(([p, m]) => badge(`total${p}`, m, `${m} tokens`, all, ten(p), 'tokens', crossed(ten(p)))),
    ...([[6, '1M'], [7, '10M'], [8, '100M'], [9, '1B']] as const).map(([p, m]) => badge(`day${p}`, `${m}`, `${m} day`, days[0]?.tokens ?? 0n, ten(p), 'tokens in one day', days[0] && days[0].tokens >= ten(p) ? dates.find(d => totals.get(d)! >= ten(p)) ?? null : null)),
    ...[3, 7, 14, 30, 100].map(g => badge(`streak${g}`, `${g}d`, `${g}-day streak`, longest.days, g, 'days in a row')),
    ...[30, 100, 200, 300].map(g => badge(`active${g}`, `${g}`, `${g} active days`, dates.length, g, 'active days', dates[g - 1] ?? null)),
    ...[10, 100, 1000].map(g => badge(`sessions${g}`, `${g}`, `${g} sessions`, sessions.length, g, 'sessions')),
    badge('marathon', '3h', 'Marathon', marathon?.minutes ?? 0, 180, 'minutes in one session', marathon && marathon.minutes >= 180 ? marathon.date : null),
    badge('burst', '×10', 'Ten in a day', most, 10, 'sessions in one day'),
    badge('models', '5', 'Five models', models.size, 5, 'models'),
    badge('projects', '5', 'Five projects', projects.size, 5, 'projects'),
    badge('both', '2', 'Both hands', [...cube.totals.values()].filter(r => [...r.values()].filter(v => v > 0n).length > 1).length, 1, 'days with two tools'),
    badge('cache', '80%', 'Cache reader', types.total > 0n ? types.cache * 100n / types.total : 0n, 80, '% cache reads'),
    badge('weekend', 'S·S', 'Weekender', weekend, 20, 'weekend days'),
    badge('perfect', '7/7', 'Full week', perfect, 1, 'weeks with seven active days'),
    badge('owl', '00–05', 'Night owl', hourly > 0n ? night * 100n / hourly : 0n, 10, '% of hourly tokens before 05:00'),
  ];
  const month = `${today.slice(0, 8)}01`, before = iso(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)), run2 = (start: string) => { const out: bigint[] = []; let s = 0n; for (let i = 0; i < 31; i++) { const d = addDays(start, i); if (d.slice(0, 7) !== start.slice(0, 7) || d > today) break; s += totals.get(d) ?? 0n; out.push(s); } return out; };
  const best = months.filter(m => m.id !== month)[0] ?? null;
  return { totals, dates, all, rarity, place, count: n, longest, current, today, todayTokens: totals.get(today) ?? null, boards: { Days: days, Weeks: weeks, Months: months, Sessions: topSessions }, marathon, sessions, tools, wins, results, badges, level: levelOf(all), models: models.size, projects: projects.size,
    race: { now: run2(month), before: before >= cube.start ? run2(before) : [], best: best && best.id >= cube.start && best.id !== before ? run2(best.id) : [], names: { now: text(month, { month: 'long' }), before: text(before, { month: 'long' }), best: best?.name ?? '' } } };
}

// Rules of thumb, shown as About. Each detail panel names its rule.
export const likes = [
  { unit: 'words', each: [3n, 4n], rule: 'About 3 words for 4 tokens', name: 'words' },
  { unit: 'copies of War and Peace', each: [3n, 4n * 587_000n], rule: '3 words for 4 tokens, 587,000 words in War and Peace', name: 'times War and Peace' },
  { unit: 'sheets of paper', each: [3n, 4n * 500n], rule: '3 words for 4 tokens, 500 words on a sheet', name: 'sheets of paper' },
  { unit: 'metres of paper', each: [3n, 4n * 500n * 10_000n], rule: '3 words for 4 tokens, 500 words on a sheet, 0.1 mm a sheet', name: 'metres of stacked paper' },
  { unit: 'Eiffel Towers of paper', each: [3n, 4n * 500n * 10_000n * 330n], rule: '3 words for 4 tokens, 500 words on a 0.1 mm sheet, a 330 m tower', name: 'Eiffel Towers of stacked paper' },
  { unit: 'days of speech', each: [3n, 4n * 150n * 1440n], rule: '3 words for 4 tokens, 150 spoken words a minute, without a break', name: 'days of nonstop speech' },
  { unit: 'years of typing', each: [3n, 4n * 60n * 1440n * 365n], rule: '3 words for 4 tokens, 60 typed words a minute, without a break', name: 'years of nonstop typing' },
  { unit: 'floppy disks', each: [4n, 1_474_560n], rule: 'About 4 bytes for a token, 1,474,560 bytes on a floppy disk', name: 'floppy disks' },
  { unit: 'lines of code', each: [1n, 10n], rule: 'About 10 tokens for a line of code', name: 'lines of code' },
] as const;
