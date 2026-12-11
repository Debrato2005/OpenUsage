import { createContext, useContext } from 'react';
import type { LocalSession, LocalUsageView } from '../contracts';
import { dollars } from '../local-usage';
import { compactCount } from '../overview-charts';
import type { LocalLogTool } from '../local-tools';
import type { DayFact, Facts } from './facts';

/** How a count reads on screen. Estimated value keeps exact micros and shows dollars. */
export type Unit = { value: boolean; /** A part in view has tokens and no estimate. */ missing?: boolean; /** The days that have tokens and no estimate. */ gaps?: Set<string>; compact: (v: bigint) => string; exact: (v: bigint) => string; word: string; Word: string };
const grouped = new Intl.NumberFormat('en-US');
const big = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
/** Dollars from micros. Short where the room is short. */
export const compactDollars = (micros: bigint) => micros < 100_000_000n ? dollars(micros) : `$${big.format(Number(micros / 1_000_000n))}`;
export const tokenUnit: Unit = { value: false, compact: compactCount, exact: v => grouped.format(v), word: 'tokens', Word: 'Tokens' };
export const valueUnit: Unit = { value: true, compact: compactDollars, exact: v => dollars(v), word: 'estimated value', Word: 'Estimated value' };
export const UnitContext = createContext<Unit>(tokenUnit);
export const useUnit = () => useContext(UnitContext);

const micros = (v: string | null) => v === null ? null : BigInt(v);
const sessionValue = (s: LocalSession) => micros(s.estimatedValueUsdMicros);
/** Sessions with their estimated value as the count. A session with none is left out, and the second result says so. */
export function pricedSessions(list: LocalSession[]): [LocalSession[], boolean] {
  let missing = false;
  const out = list.flatMap(s => { if (s.estimatedValueUsdMicros === null) { if (BigInt(s.totalTokens) > 0n) missing = true; return []; } return [{ ...s, totalTokens: s.estimatedValueUsdMicros }]; });
  return [out, missing];
}

/**
 * The same view with each count replaced by its estimated value in micros. A part with no estimate has no count, so no mark draws for it.
 * Missing is true when a part in view has tokens and no price. Gaps names the days with tokens and no estimate at all.
 */
export type Valued = { view: LocalUsageView; facts: Facts; missing: boolean; gaps: Set<string> };
const own = (tool: string, project: string | null) => `${tool}:${project ?? ''}`;
type Piece = { tool: LocalLogTool; tokens: bigint; value: bigint | null; complete: boolean };
/** The parts of one day that the view counts: its tools, or the one model or project that is pinned. */
function piecesOf(fact: DayFact, pin: string | null): Piece[] {
  const kind = pin?.split(':')[0];
  if (kind === 'model') return fact.models.filter(m => m.key === pin).map(m => ({ tool: m.tool, tokens: m.tokens, value: m.value, complete: true }));
  if (kind === 'project') {
    const mine = fact.projects.find(p => p.key === pin);
    if (!mine) return [];
    const list = fact.sessions.filter(s => `project:${s.tool}:${s.project ?? ''}` === pin), known = list.map(sessionValue).filter((v): v is bigint => v !== null);
    return [{ tool: mine.tool, tokens: mine.tokens, value: known.length ? known.reduce((a, b) => a + b, 0n) : null, complete: known.length === list.length && list.length >= mine.sessions }];
  }
  return fact.tools.map(t => ({ tool: t.tool, tokens: t.tokens, value: t.value, complete: t.complete }));
}
export function valued(view: LocalUsageView, facts: Facts, pin: string | null = null): Valued {
  let missing = false;
  const gaps = new Set<string>();
  const tools = view.tools.flatMap(t => {
    const v = micros(t.estimatedValueUsdMicros);
    if (BigInt(t.totalTokens) > 0n && (v === null || !t.estimateComplete)) missing = true;
    return v === null ? [] : [{ ...t, totalTokens: String(v) }];
  });
  const models = view.models.map(m => { if (m.totalTokens !== null && BigInt(m.totalTokens) > 0n && m.estimatedValueUsdMicros === null) missing = true; return { ...m, totalTokens: m.estimatedValueUsdMicros }; });
  // Days come from the exact day reads. The value of a day with tokens and no estimate is left out and named in gaps.
  const ready = facts.daysReady && facts.days.size > 0;
  const buckets: LocalUsageView['buckets'] = [];
  const days = new Map<string, DayFact>();
  if (ready) for (const [date, fact] of facts.days) {
    if (date < view.startDate || date > view.endDate) continue;
    for (const t of piecesOf(fact, pin)) {
      if (t.tokens > 0n && (t.value === null || !t.complete)) { missing = true; if (t.value === null) gaps.add(date); }
      if (t.value !== null && t.value > 0n) buckets.push({ startDate: date, tool: t.tool, totalTokens: String(t.value) });
    }
  }
  // A project has the value of its sessions. A session that two days share counts once.
  const seen = new Map<string, LocalSession>();
  for (const s of ready ? [...facts.days.values()].flatMap(d => d.sessions) : view.sessions) seen.set(`${s.tool}:${s.key}`, s);
  const sums = new Map<string, { sum: bigint; n: number }>();
  for (const s of seen.values()) { const k = own(s.tool, s.project), mine = sums.get(k) ?? { sum: 0n, n: 0 }, v = sessionValue(s); if (v !== null) { mine.sum += v; mine.n++; } sums.set(k, mine); }
  const projects = view.projects.map(p => {
    const mine = sums.get(own(p.tool, p.project));
    if ((mine === undefined || mine.n < p.sessions) && BigInt(p.totalTokens) > 0n) missing = true;
    return { ...p, totalTokens: String(mine && mine.n > 0 ? mine.sum : 0n) };
  });
  if (ready) for (const [date, fact] of facts.days) {
    const perProject = new Map<string, bigint>();
    for (const s of fact.sessions) { const v = sessionValue(s), k = `project:${s.tool}:${s.project ?? ''}`; if (v !== null) perProject.set(k, (perProject.get(k) ?? 0n) + v); }
    days.set(date, { ...fact,
      tools: fact.tools.map(t => ({ ...t, tokens: t.value ?? 0n })),
      models: fact.models.map(m => ({ ...m, tokens: m.value ?? 0n })),
      projects: fact.projects.map(p => ({ ...p, tokens: perProject.get(p.key) ?? 0n })) });
  }
  const perDay = new Map<string, bigint>();
  for (const b of buckets) perDay.set(b.startDate, (perDay.get(b.startDate) ?? 0n) + BigInt(b.totalTokens));
  const best = [...perDay].reduce<[string, bigint] | null>((top, d) => !top || d[1] > top[1] ? d : top, null);
  return { view: { ...view, tools, models, buckets: ready ? buckets : [], projects, busiestDay: best && { date: best[0], totalTokens: String(best[1]) } }, facts: { ...facts, days: ready ? days : facts.days }, missing, gaps };
}
