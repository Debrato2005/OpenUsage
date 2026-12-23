import { useEffect, useMemo, useState } from 'react';
import { invoke, type LocalSession, type LocalToolTotals, type LocalUsageView } from '../contracts';
import type { LocalLogTool } from '../local-tools';
import { useProjectsRevision } from '../projects/store';

// The facts: one exact Rust read for each saved day of the range, and one for each week of hours.
// A chart filters these facts. No chart estimates a split that the logs do not give.
const DAY = 86_400_000;
export const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => iso(at(date) + days * DAY);
export const span = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY) + 1;
export const weekdayOf = (date: string) => (new Date(at(date)).getUTCDay() + 6) % 7;
export const toolOf = (key: string) => key.split(':')[1] as LocalLogTool;
const named = (key: string) => key.split(':').slice(2).join(':');

export type ModelFact = { key: string; tool: LocalLogTool; tokens: bigint; value: bigint | null };
export type ProjectFact = { key: string; tool: LocalLogTool; tokens: bigint; sessions: number };
export type ToolFact = { tool: LocalLogTool; tokens: bigint; types: (bigint | null)[]; value: bigint | null; complete: boolean };
export type DayFact = { date: string; tools: ToolFact[]; models: ModelFact[]; projects: ProjectFact[]; sessions: LocalSession[] };
export type HourFact = { date: string; weekday: number; hour: number; tool: LocalLogTool; tokens: bigint };
export type Facts = { days: Map<string, DayFact>; daysReady: boolean; hours: HourFact[]; hoursReady: boolean; failed: boolean };

const dayFact = (date: string, read: LocalUsageView): DayFact => ({
  date, sessions: read.sessions, tools: read.tools.map(t => ({ tool: t.tool, tokens: BigInt(t.totalTokens), types: [t.inputTokens, t.outputTokens, t.cacheWriteTokens, t.cacheReadTokens, t.reasoningTokens].map(v => v === null ? null : BigInt(v)), value: t.estimatedValueUsdMicros === null ? null : BigInt(t.estimatedValueUsdMicros), complete: t.estimateComplete })),
  models: read.models.filter(m => m.totalTokens !== null).map(m => ({ key: `model:${m.tool}:${m.model}`, tool: m.tool, tokens: BigInt(m.totalTokens!), value: m.estimatedValueUsdMicros === null ? null : BigInt(m.estimatedValueUsdMicros) })),
  projects: read.projects.map(p => ({ key: `project:${p.tool}:${p.project}`, tool: p.tool, tokens: BigInt(p.totalTokens), sessions: p.sessions })),
});

// A read stays valid while the saved total of its days is the same.
const dayCache = new Map<string, DayFact>(), hourCache = new Map<string, HourFact[]>();
const latest = new Map<string, DayFact>();
window.addEventListener('openusage:names-hidden', () => { dayCache.clear(); latest.clear(); });
/** The models of these days from reads that the stage already has. Null when a day is missing or its saved total changed. */
export function modelsFrom(days: Map<string, bigint>, scope: string) {
  const out = new Map<string, { tool: LocalLogTool; model: string; tokens: bigint; value: bigint | null }>();
  for (const [date, total] of days) {
    const fact = latest.get(`${scope}:${date}`);
    if (!fact || fact.tools.reduce((s, t) => s + t.tokens, 0n) !== total) return null;
    for (const m of fact.models) { const seen = out.get(m.key) ?? { tool: m.tool, model: named(m.key), tokens: 0n, value: 0n as bigint | null }; seen.tokens += m.tokens; seen.value = seen.value === null || m.value === null ? null : seen.value + m.value; out.set(m.key, seen); }
  }
  return [...out.values()].map(m => ({ tool: m.tool, model: m.model, totalTokens: String(m.tokens), estimatedValueUsdMicros: m.value === null ? null : String(m.value) }));
}
const sums = (view: LocalUsageView) => { const out = new Map<string, string>(); for (const b of view.buckets) out.set(b.startDate, `${out.get(b.startDate) ?? ''}${b.tool}${b.totalTokens},`); return out; };

/** The day facts and the hour facts of a range. Each kind loads only while a view needs it. */
export function useFacts(active: boolean, range: LocalUsageView | null, year: LocalUsageView | null, need: { days: boolean; hours: boolean }): Facts {
  const [version, setVersion] = useState(0);
  const [failed, setFailed] = useState(false);
  // The names of projects can change while every count stays, so they are a part of the key.
  const names = `${useProjectsRevision()}:${[...new Set(range?.projects.map(p => p.tool))].sort().join('+')}`;
  const plan = useMemo(() => {
    if (!range?.available || !range.dated) return { days: [], weeks: [] };
    const own = sums(range), all = year?.available ? sums(year) : own, zone = range.timeZone;
    const days = [...own.keys()].filter(d => d >= range.startDate && d <= range.endDate).sort().reverse().map(date => ({ date, key: `${range.scope}:${date}:${zone}:${names}:${own.get(date)}` }));
    // Weeks start on fixed days, so two ranges share the same reads.
    const weeks: { since: string; until: string; key: string }[] = [], last = year?.available && year.endDate > range.endDate ? year.endDate : range.endDate;
    for (let since = iso(Math.floor(at(range.startDate) / DAY / 7) * 7 * DAY); since <= range.endDate; since = addDays(since, 7)) {
      const until = addDays(since, 6) > last ? last : addDays(since, 6), dates = [...all.keys()].filter(d => d >= since && d <= until).sort();
      if (dates.length) weeks.push({ since, until, key: `${range.scope}:${since}:${until}:${zone}:${dates.map(d => all.get(d)).join('|')}` });
    }
    return { days, weeks: weeks.reverse() };
  }, [range, year, names]);
  const signature = `${need.days ? plan.days.map(d => d.key).join() : ''}#${need.hours ? plan.weeks.map(w => w.key).join() : ''}`;
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { if (!failed || !active) return; const timer = window.setTimeout(() => setAttempt(n => n + 1), 30_000); return () => window.clearTimeout(timer); }, [failed, active, attempt]);
  useEffect(() => {
    if (!active || !range) return;
    let current = true, raf = 0;
    const zone = range.timeZone;
    const source = range.scope === 'combined' ? {} : { scope: range.scope };
    const flush = () => {
      if (raf || !current) return;
      raf = window.requestAnimationFrame(() => { raf = 0; if (current) setVersion(v => v + 1); });
    };
    // A drag changes the range for each frame, so the reads start when the hand rests. The newest day comes first.
    const timer = window.setTimeout(() => {
      const days = need.days ? plan.days.filter(d => !dayCache.has(d.key)) : [], weeks = need.hours ? plan.weeks.filter(w => !hourCache.has(w.key)) : [];
      if (!days.length && !weeks.length) { setFailed(false); return; }
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
      const readDays = async () => { for (let d = days.shift(); d && current; d = days.shift()) { const read = await invoke('load_local_usage', { ...source, since: d.date, until: d.date, period: 'day' }); if (!read.available || read.startDate !== d.date || read.endDate !== d.date) throw new Error('Mismatched saved day'); const fact = dayFact(d.date, read); dayCache.set(d.key, fact); latest.set(`${range.scope}:${d.date}`, fact); flush(); } };
      const readHours = async () => { for (let w = weeks.shift(); w && current; w = weeks.shift()) { const read = await invoke('load_local_usage', { ...source, since: w.since, until: w.until, period: 'hour' });
        hourCache.set(w.key, read.hours.map(h => { const p = Object.fromEntries(parts.formatToParts(new Date(h.startUtc)).map(x => [x.type, x.value])), date = `${p.year}-${p.month}-${p.day}`; return { date, weekday: weekdayOf(date), hour: Number(p.hour) % 24, tool: h.tool, tokens: BigInt(h.totalTokens) }; })); flush(); } };
      void Promise.all([readDays(), readDays(), readDays(), readHours(), readHours()]).then(() => { if (current) setFailed(false); }).catch(() => { if (current) setFailed(true); }).finally(() => { if (raf) { window.cancelAnimationFrame(raf); raf = 0; } if (current) setVersion(v => v + 1); });
    }, 120);
    return () => { current = false; window.clearTimeout(timer); if (raf) window.cancelAnimationFrame(raf); };
  }, [active, signature, attempt]);
  return useMemo(() => {
    const days = new Map(plan.days.flatMap(d => { const fact = dayCache.get(d.key); return fact ? [[d.date, fact] as const] : []; }));
    const hours = plan.weeks.flatMap(w => hourCache.get(w.key) ?? []).filter(h => !!range && h.date >= range.startDate && h.date <= range.endDate);
    return { days, daysReady: days.size === plan.days.length, hours, hoursReady: plan.weeks.every(w => hourCache.has(w.key)), failed };
  }, [plan, version, failed, signature]);
}

/** A view of one model or one project, from exact day facts. Null while a day of the range is not read. */
export function narrow(view: LocalUsageView, facts: Facts, key: string | null): LocalUsageView | null {
  const kind = key?.split(':')[0];
  if (!key || kind !== 'model' && kind !== 'project') return view;
  if (!facts.daysReady) return null;
  const tool = toolOf(key), days = [...facts.days.values()].sort((a, b) => a.date < b.date ? -1 : 1);
  const own = days.map(d => kind === 'model' ? d.models.filter(m => m.key === key).reduce((s, m) => s + m.tokens, 0n) : d.projects.filter(p => p.key === key).reduce((s, p) => s + p.tokens, 0n));
  const total = own.reduce((s, v) => s + v, 0n), dates = days.filter((_, i) => own[i]! > 0n).map(d => d.date);
  const sessions = kind === 'project' ? days.flatMap(d => d.sessions).filter(s => s.tool === tool && s.project === named(key)) : [];
  const counted = days.flatMap(d => d.projects).filter(p => p.key === key).reduce((s, p) => s + p.sessions, 0);
  // A project has a value only when each of its sessions is here and has one.
  const values = kind === 'model' ? days.flatMap(d => d.models).filter(m => m.key === key && m.tokens > 0n).map(m => m.value) : sessions.map(s => s.estimatedValueUsdMicros === null ? null : BigInt(s.estimatedValueUsdMicros));
  const known = values.filter((v): v is bigint => v !== null), whole = known.length === values.length && (kind === 'model' || sessions.length === counted);
  const value = known.length && (kind === 'model' || whole) ? known.reduce((s, v) => s + v, 0n) : null;
  let run = 0, longest = 0; dates.forEach((date, i) => { run = i && addDays(dates[i - 1]!, 1) === date ? run + 1 : 1; longest = Math.max(longest, run); });
  const busy = own.reduce((best, v, i) => v > own[best]! ? i : best, 0);
  const tools: LocalToolTotals[] = total > 0n ? [{ tool, inputTokens: null, outputTokens: null, cacheWriteTokens: null, cacheReadTokens: null, reasoningTokens: null, totalTokens: String(total), estimatedValueUsdMicros: value === null ? null : String(value), estimateComplete: whole, logsGone: false }] : [];
  return { ...view, tools, differences: [], hours: [], hourTools: [], sessions: [...sessions].reverse(), models: kind === 'model' && total > 0n ? [{ tool, model: named(key), totalTokens: String(total), estimatedValueUsdMicros: value === null ? null : String(value) }] : [],
    projects: kind === 'project' && total > 0n ? [{ tool, project: named(key), sessions: counted, totalTokens: String(total) }] : [],
    buckets: days.flatMap((d, i) => own[i]! > 0n ? [{ startDate: d.date, tool, totalTokens: String(own[i]) }] : []), activeDays: dates.length, longestStreakDays: longest, busiestDay: total > 0n ? { date: days[busy]!.date, totalTokens: String(own[busy]) } : null };
}
