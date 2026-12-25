import { addDays, at, span } from './facts';

/** The best days of a year, from the total of each day. */
export type Best = { name: string; from: string; to: string; tokens: bigint; days: number };
/** Sum of the calendar days from `from` to `to`. */
const over = (totals: Map<string, bigint>, from: string, to: string) => { let out = 0n; for (let date = from; date <= to; date = addDays(date, 1)) out += totals.get(date) ?? 0n; return out; };
export function bests(totals: Map<string, bigint>, first: string, last: string): Best[] {
  const dates = [...totals.keys()].filter(d => d >= first && d <= last && totals.get(d)! > 0n).sort();
  if (!dates.length) return [];
  const busiest = dates.reduce((b, d) => totals.get(d)! > totals.get(b)! ? d : b);
  let run = 0, long = { from: dates[0]!, to: dates[0]!, days: 1 };
  dates.forEach((date, i) => { run = i && at(date) - at(dates[i - 1]!) === 86_400_000 ? run + 1 : 1; if (run >= long.days) long = { from: addDays(date, 1 - run), to: date, days: run }; });
  const out: Best[] = [{ name: 'Busiest day', from: busiest, to: busiest, tokens: totals.get(busiest)!, days: 1 }, { name: 'Longest streak', ...long, tokens: over(totals, long.from, long.to) }];
  if (span(first, last) >= 7) {
    let sum = over(totals, first, addDays(first, 6)), best = { to: addDays(first, 6), tokens: sum };
    for (let to = addDays(first, 7); to <= last; to = addDays(to, 1)) { sum += (totals.get(to) ?? 0n) - (totals.get(addDays(to, -7)) ?? 0n); if (sum > best.tokens) best = { to, tokens: sum }; }
    out.push({ name: 'Busiest seven days', from: addDays(best.to, -6), to: best.to, tokens: best.tokens, days: 7 });
  }
  return out;
}
