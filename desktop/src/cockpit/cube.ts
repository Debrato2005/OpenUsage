import { useEffect, useMemo, useState } from 'react';
import { invoke, type LocalSession, type LocalToolTotals, type LocalUsageView } from '../contracts';
import { useLocalUsage } from '../local-usage';
import { allTools, type LocalLogTool } from '../local-tools';

// The cube: one exact Rust read for each saved day of the year, and one for each saved week of hours.
// Every panel filters these facts. No panel estimates a split that the logs do not give.
export const DAY = 86_400_000;
export const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => iso(at(date) + days * DAY);
export const span = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY) + 1;
export const weekdayOf = (date: string) => (new Date(at(date)).getUTCDay() + 6) % 7;
export const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const typeNames = ['Input', 'Output', 'Cache write', 'Cache read'] as const;

export type ModelFact = { key: string; tool: LocalLogTool; model: string; tokens: bigint; value: bigint | null };
export type ToolFact = { tool: LocalLogTool; tokens: bigint; types: (bigint | null)[]; value: bigint | null; complete: boolean };
export type ProjectFact = { key: string; tool: LocalLogTool; project: string; tokens: bigint; sessions: number };
export type DayFact = { date: string; weekday: number; tools: ToolFact[]; models: ModelFact[]; projects: ProjectFact[]; sessions: LocalSession[]; partial?: true };
export type HourFact = { date: string; weekday: number; hour: number; tool: LocalLogTool; tokens: bigint };
export type Cube = { view: LocalUsageView; start: string; end: string; days: Map<string, DayFact>; totals: Map<string, Map<LocalLogTool, bigint>>; hours: HourFact[]; hourTools: LocalLogTool[]; loaded: number; wanted: number; failed: boolean; slots: Map<string, number>; version: number };

const big = (value: string | null) => value === null ? null : BigInt(value);
const dayFact = (date: string, read: LocalUsageView): DayFact => ({
  date, weekday: weekdayOf(date), sessions: read.sessions,
  tools: read.tools.map(t => ({ tool: t.tool, tokens: BigInt(t.totalTokens), types: [big(t.inputTokens), big(t.outputTokens), big(t.cacheWriteTokens), big(t.cacheReadTokens)], value: big(t.estimatedValueUsdMicros), complete: t.estimateComplete })),
  models: read.models.map(m => ({ key: `model:${m.tool}:${m.model}`, tool: m.tool, model: m.model, tokens: big(m.totalTokens) ?? 0n, value: big(m.estimatedValueUsdMicros) })),
  projects: read.projects.map(p => ({ key: `project:${p.tool}:${p.project}`, tool: p.tool, project: p.project, tokens: BigInt(p.totalTokens), sessions: p.sessions })),
});

// A read stays valid while the saved total of its days is the same.
const dayCache = new Map<string, DayFact>(), hourCache = new Map<string, HourFact[]>();
const latestFacts = new Map<string, DayFact>();
/** The models of these days from reads that the cube already holds. Null when one day is missing or its saved total changed. */
export function modelsFrom(days: { date: string; total: bigint }[]) {
  const sums = new Map<string, { tool: LocalLogTool; model: string; tokens: bigint; value: bigint | null }>();
  for (const { date, total } of days) {
    const fact = latestFacts.get(date);
    if (!fact || fact.tools.reduce((s, t) => s + t.tokens, 0n) !== total) return null;
    for (const m of fact.models) { const seen = sums.get(m.key) ?? { tool: m.tool, model: m.model, tokens: 0n, value: 0n as bigint | null }; seen.tokens += m.tokens; seen.value = seen.value === null || m.value === null ? null : seen.value + m.value; sums.set(m.key, seen); }
  }
  return [...sums.values()].map(m => ({ tool: m.tool, model: m.model, totalTokens: String(m.tokens), estimatedValueUsdMicros: m.value === null ? null : String(m.value) }));
}
/** The cube, and true while its year is not read yet. */
export function useCube(active: boolean): [Cube | null, boolean] {
  const { view, failed: missed } = useLocalUsage(active, { days: 365 }, 'day', 'combined', true);
  const [version, setVersion] = useState(0);
  const [failed, setFailed] = useState(false);
  const usable = view?.available && view.dated ? view : null;
  const signature = usable ? `${usable.startDate}:${usable.endDate}:${usable.buckets.map(b => `${b.startDate}${b.tool}${b.totalTokens}`).join()}` : '';
  const base = useMemo(() => {
    if (!usable) return null;
    const totals = new Map<string, Map<LocalLogTool, bigint>>();
    for (const b of usable.buckets) { if (b.startDate < usable.startDate) continue; const row = totals.get(b.startDate) ?? new Map<LocalLogTool, bigint>(); row.set(b.tool, (row.get(b.tool) ?? 0n) + BigInt(b.totalTokens)); totals.set(b.startDate, row); }
    const dates = [...totals.keys()].sort().reverse(), sum = (date: string) => [...(totals.get(date) ?? [])].map(([tool, tokens]) => `${tool}${tokens}`).join();
    const keys = new Map(dates.map(date => [date, `${date}:${usable.timeZone}:${sum(date)}`]));
    const weeks: { since: string; until: string; key: string }[] = [];
    for (let end = usable.endDate; end >= usable.startDate; end = addDays(end, -7)) { const since = addDays(end, -6) < usable.startDate ? usable.startDate : addDays(end, -6), own = dates.filter(d => d >= since && d <= end); if (own.length) weeks.push({ since, until: end, key: `${since}:${end}:${usable.timeZone}:${own.map(sum).join('|')}` }); }
    return { view: usable, totals, dates, keys, weeks };
  }, [signature]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { if (!failed || !active) return; const timer = window.setTimeout(() => setAttempt(n => n + 1), 30_000); return () => window.clearTimeout(timer); }, [failed, active, attempt]);
  useEffect(() => {
    if (!active || !base) return;
    let current = true, dirty = false;
    setFailed(false);
    const days = base.dates.filter(date => !dayCache.has(base.keys.get(date)!)), weeks = base.weeks.filter(week => !hourCache.has(week.key));
    const zone = base.view.timeZone;
    // Newest first, so the panels fill from today backwards. Renders are batched.
    const paint = window.setInterval(() => { if (dirty) { dirty = false; setVersion(v => v + 1); } }, 120);
    const readDays = async () => { for (let date = days.shift(); date && current; date = days.shift()) { const read = await invoke('load_local_usage', { since: date, until: date, period: 'day' }); if (!read.available || read.startDate !== date || read.endDate !== date) throw new Error('Mismatched saved day'); const fact = dayFact(date, read); dayCache.set(base.keys.get(date)!, fact); latestFacts.set(date, fact); dirty = true; } };
    const readHours = async () => { for (let week = weeks.shift(); week && current; week = weeks.shift()) { const read = await invoke('load_local_usage', { since: week.since, until: week.until, period: 'hour' });
      hourCache.set(week.key, read.hours.map(h => { const parts = new Date(h.startUtc).toLocaleString('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }), date = parts.slice(0, 10); return { date, weekday: weekdayOf(date), hour: Number(parts.slice(-2)) % 24, tool: h.tool, tokens: BigInt(h.totalTokens) }; })); dirty = true; } };
    void Promise.all([readDays(), readDays(), readDays()]).then(() => Promise.all([readHours(), readHours()])).catch(() => { if (current) setFailed(true); }).finally(() => { window.clearInterval(paint); if (current) setVersion(v => v + 1); });
    return () => { current = false; window.clearInterval(paint); };
  }, [active, base, attempt]);
  const cube = useMemo(() => {
    if (!base) return null;
    const days = new Map<string, DayFact>();
    let loaded = 0;
    // A day that is not read yet keeps its exact saved total. Its models, types and projects are unknown, not zero.
    for (const date of base.dates) { const fact = dayCache.get(base.keys.get(date)!); if (fact) loaded++; days.set(date, fact ?? { date, weekday: weekdayOf(date), models: [], projects: [], sessions: [], partial: true, tools: [...base.totals.get(date)!].map(([tool, tokens]) => ({ tool, tokens, types: [null, null, null, null], value: null, complete: false })) }); }
    const hours = base.weeks.flatMap(week => hourCache.get(week.key) ?? []);
    return { view: base.view, start: base.view.startDate, end: base.view.endDate, days, totals: base.totals, hours, hourTools: base.view.hourTools, loaded, wanted: base.dates.length, failed, slots: slotsOf(base.view), version };
  }, [base, version, failed]);
  return [cube, view === null && !missed];
}

/** Warm model colours belong to the first tool and cool ones to the second. The three largest models of a tool have a colour. */
function slotsOf(view: LocalUsageView) {
  const slots = new Map<string, number>();
  allTools.slice(0, 2).forEach((tool, family) => {
    const top = view.models.filter(m => m.tool === tool && m.totalTokens !== null).sort((a, b) => BigInt(b.totalTokens!) > BigInt(a.totalTokens!) ? 1 : -1).slice(0, 3);
    top.map(m => `model:${m.tool}:${m.model}`).sort().forEach((key, index) => slots.set(key, family * 3 + index));
  });
  return slots;
}

export type Filter = { from: string; to: string; weekday: number | null; hour: number | null; tool: LocalLogTool | null; model: string | null; project: string | null };
export type Dimension = 'date' | 'weekday' | 'tool' | 'model' | 'project';
export const toolOf = (key: string) => key.split(':')[1] as LocalLogTool;
/** The one tool that every filter agrees on, or null for all tools. */
export const toolIn = (f: Filter) => f.tool ?? (f.model ? toolOf(f.model) : f.project ? toolOf(f.project) : null);

export type Slice = {
  days: DayFact[]; tokens: bigint; value: bigint | null; complete: boolean; perDay: Map<string, bigint>; perTool: Map<LocalLogTool, bigint>; perModel: Map<string, { tokens: bigint; value: bigint | null }>; perProject: Map<string, { tokens: bigint; sessions: number }>;
  perWeekday: bigint[]; types: (bigint | null)[]; sessions: LocalSession[]; partial: number;
  /** False when the logs do not cross this table with the filters. The panel then follows the tool only, and says so. */
  splits: { models: boolean; projects: boolean; types: boolean; sessions: boolean };
};
/** Every fact under the filters. A panel leaves out its own dimension, so it can show what else is there. */
export function slice(cube: Cube, f: Filter, without: Dimension[] = []): Slice {
  const off = (d: Dimension) => without.includes(d);
  const model = off('model') ? null : f.model, project = off('project') ? null : f.project;
  const tool = off('tool') ? null : f.tool ?? (model ? toolOf(model) : project ? toolOf(project) : null);
  const out: Slice = { days: [], tokens: 0n, value: 0n, complete: true, perDay: new Map(), perTool: new Map(), perModel: new Map(), perProject: new Map(), perWeekday: Array.from({ length: 7 }, () => 0n), types: [0n, 0n, 0n, 0n], sessions: [], partial: 0,
    splits: { models: !project, projects: !model, types: !model && !project, sessions: !model } };
  let priced = false;
  for (const day of cube.days.values()) {
    if (!off('date') && (day.date < f.from || day.date > f.to)) continue;
    if (!off('weekday') && f.weekday !== null && day.weekday !== f.weekday) continue;
    let total = 0n;
    if (day.partial) out.partial++;
    const tools = day.tools.filter(t => !tool || t.tool === tool);
    for (const m of day.models) { if (tool && m.tool !== tool || model && m.key !== model) continue; const seen = out.perModel.get(m.key) ?? { tokens: 0n, value: 0n as bigint | null }; seen.tokens += m.tokens; seen.value = seen.value === null || m.value === null ? null : seen.value + m.value; out.perModel.set(m.key, seen); if (model) { total += m.tokens; if (m.value === null) out.complete = false; else { priced = true; out.value = (out.value ?? 0n) + m.value; } out.perTool.set(m.tool, (out.perTool.get(m.tool) ?? 0n) + m.tokens); } }
    for (const p of day.projects) { if (tool && p.tool !== tool || project && p.key !== project) continue; const seen = out.perProject.get(p.key) ?? { tokens: 0n, sessions: 0 }; seen.tokens += p.tokens; seen.sessions += p.sessions; out.perProject.set(p.key, seen); if (project) { total += p.tokens; out.perTool.set(p.tool, (out.perTool.get(p.tool) ?? 0n) + p.tokens); } }
    if (!model && !project) for (const t of tools) { total += t.tokens; out.perTool.set(t.tool, (out.perTool.get(t.tool) ?? 0n) + t.tokens); if (t.value !== null) { priced = true; out.value = (out.value ?? 0n) + t.value; } if (!t.complete) out.complete = false; t.types.forEach((v, i) => { const held = out.types[i] ?? null; out.types[i] = v === null || held === null ? null : held + v; }); }
    for (const s of day.sessions) if ((!tool || s.tool === tool) && (!project || project === `project:${s.tool}:${s.project ?? ''}`)) { out.sessions.push(s); if (project && s.estimatedValueUsdMicros !== null) { priced = true; out.value = (out.value ?? 0n) + BigInt(s.estimatedValueUsdMicros); } else if (project) out.complete = false; }
    if (total > 0n) { out.days.push(day); out.perDay.set(day.date, total); out.tokens += total; out.perWeekday[day.weekday]! += total; }
  }
  if (!priced) out.value = null;
  if (!out.splits.types) out.types = [null, null, null, null];
  return out;
}

/** The same selection in the shape of a saved view, so every report chart can follow the cockpit. */
export function viewOf(cube: Cube, f: Filter, s: Slice): LocalUsageView {
  const tools: LocalToolTotals[] = allTools.filter(t => (s.perTool.get(t) ?? 0n) > 0n).map(tool => {
    const rows = s.days.flatMap(d => d.tools.filter(t => t.tool === tool)), total = s.perTool.get(tool)!;
    const type = (i: number) => s.splits.types && rows.every(r => r.types[i] !== null) ? String(rows.reduce((sum, r) => sum + r.types[i]!, 0n)) : null;
    const value = s.splits.types ? rows.some(r => r.value !== null) ? rows.reduce((sum, r) => sum + (r.value ?? 0n), 0n) : null : s.value;
    return { tool, inputTokens: type(0), outputTokens: type(1), cacheWriteTokens: type(2), cacheReadTokens: type(3), reasoningTokens: null, totalTokens: String(total), estimatedValueUsdMicros: value === null ? null : String(value), estimateComplete: value !== null && (s.splits.types ? rows.every(r => r.complete) : s.complete), logsGone: false };
  });
  const has = new Set(tools.map(t => t.tool)), dates = [...s.perDay.keys()].sort();
  let run = 0, longest = 0; dates.forEach((date, i) => { run = i && addDays(dates[i - 1]!, 1) === date ? run + 1 : 1; longest = Math.max(longest, run); });
  const busiest = dates.reduce<string | null>((best, d) => !best || s.perDay.get(d)! > s.perDay.get(best)! ? d : best, null);
  const named = (key: string) => key.split(':').slice(2).join(':');
  return { ...cube.view, startDate: f.from, endDate: f.to, tools, differences: [], hours: [], hourTools: [], startUtc: null, endUtc: null,
    models: s.splits.models ? [...s.perModel].filter(([key, m]) => has.has(toolOf(key)) && m.tokens > 0n).sort((a, b) => b[1].tokens > a[1].tokens ? 1 : -1).map(([key, m]) => ({ tool: toolOf(key), model: named(key), totalTokens: String(m.tokens), estimatedValueUsdMicros: m.value === null ? null : String(m.value) })) : [],
    projects: s.splits.projects ? [...s.perProject].filter(([key]) => has.has(toolOf(key))).sort((a, b) => b[1].tokens > a[1].tokens ? 1 : -1).map(([key, p]) => ({ tool: toolOf(key), project: named(key), sessions: p.sessions, totalTokens: String(p.tokens) })) : [],
    buckets: s.days.flatMap(day => [...has].flatMap(tool => { const tokens = f.model ? day.models.filter(m => m.key === f.model && m.tool === tool).reduce((n, m) => n + m.tokens, 0n) : f.project ? day.projects.filter(p => p.key === f.project && p.tool === tool).reduce((n, p) => n + p.tokens, 0n) : day.tools.find(t => t.tool === tool)?.tokens ?? 0n; return tokens > 0n ? [{ startDate: day.date, tool, totalTokens: String(tokens) }] : []; })),
    activeDays: dates.length, longestStreakDays: longest, busiestDay: busiest ? { date: busiest, totalTokens: String(s.perDay.get(busiest)) } : null,
    sessions: s.splits.sessions ? [...s.sessions].sort((a, b) => (a.endUtc ?? '') < (b.endUtc ?? '') ? 1 : -1).slice(0, 100) : [] };
}
