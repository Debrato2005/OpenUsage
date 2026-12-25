import type { LocalSession, LocalUsageView } from '../contracts';
import { Mark, useOpenDetail } from '../detail-panel';
import { ToolDetails, dollars } from '../local-usage';
import { allTools, localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { memo } from 'react';
import { compactCount } from '../overview-charts';
import { SortTable, Tokens, Tool, big, largest, share, sumOf, toolColumn, type Column } from '../report/usage-tables';
import { duration, minutesOf } from '../report/session-field';
import { at, iso, type Facts } from '../stage/facts';
import { Steps } from '../machine/parts';
import { inZone, ratio } from '../stage/kit';
import { matches, useHighlight } from '../viz';

const exact = new Intl.NumberFormat('en-US');
const na = 'Not available';
const count = (v: bigint | null) => v === null ? na : exact.format(v);
const money = (v: bigint | null) => v === null ? na : dollars(v);

/** Every session of the visible time, one for each row. */
export const SessionRows = memo(function SessionRows({ view, sessions }: { view: LocalUsageView; sessions: LocalSession[] }) {
  const when = (utc: string) => inZone(view.timeZone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(Date.parse(utc));
  const rows = sessions.map((s, index) => ({ ...s, key: `${s.tool}:${s.key}:${index}`, mark: `session:${s.tool}:${s.key}`, hook: { 'data-local-session': s.tool } })), max = largest(rows.map(s => s.totalTokens)), sum = sumOf(rows.map(s => s.totalTokens));
  return <SortTable caption="Sessions" rows={rows} initial={['ended', -1]} columns={[
    { id: 'ended', name: 'Ended', header: true, sort: r => r.endUtc, cell: r => r.endUtc === null ? na : <time dateTime={r.endUtc}>{when(r.endUtc)}</time> }, toolColumn(),
    { id: 'project', name: 'Project', sort: r => r.project, cell: r => r.project === null ? na : <bdi>{r.project}</bdi> },
    { id: 'started', name: 'Started', sort: r => r.startUtc, cell: r => r.startUtc === null ? na : <time dateTime={r.startUtc}>{when(r.startUtc)}</time> },
    { id: 'duration', name: 'Duration', numeric: true, sort: r => { const m = minutesOf(r); return m === null ? null : BigInt(m); }, cell: r => duration(minutesOf(r)) },
    { id: 'tokens', name: 'Tokens', numeric: true, sort: r => BigInt(r.totalTokens), cell: r => <Tokens tokens={r.totalTokens} max={max} tool={r.tool} /> },
    { id: 'share', name: 'Share', numeric: true, sort: r => BigInt(r.totalTokens), cell: r => share(r.totalTokens, sum) },
    { id: 'reasoning', name: 'Reasoning', numeric: true, sort: r => big(r.reasoningTokens), cell: r => r.reasoningTokens === null ? na : exact.format(BigInt(r.reasoningTokens)) },
    { id: 'value', name: 'Estimated value', numeric: true, sort: r => big(r.estimatedValueUsdMicros), cell: r => r.estimatedValueUsdMicros === null ? na : dollars(r.estimatedValueUsdMicros) },
  ]} />;
});

type Period = { key: string; mark: string; tool: LocalLogTool; start: string; tokens: string; types: (bigint | null)[] | null; value: bigint | null; complete: boolean };
const bucket = (date: string, period: 'day' | 'week' | 'month') => period === 'month' ? `${date.slice(0, 8)}01` : period === 'week' ? iso(at(date) - ((new Date(at(date)).getUTCDay() + 6) % 7) * 86_400_000) : date;
const add = (a: bigint | null, b: bigint | null) => a === null || b === null ? null : a + b;
const typeNames = ['Input', 'Output', 'Cache write', 'Cache read', 'Reasoning'];

/** One row for each day, week or month and tool. Rust gives the totals, and the day facts give the types once they are read. */
export function PeriodRows({ view, period, facts }: { view: LocalUsageView; period: 'day' | 'week' | 'month'; facts: Facts }) {
  const known = new Map<string, { types: (bigint | null)[]; value: bigint | null; complete: boolean; tokens: bigint }>();
  if (facts.daysReady) for (const day of facts.days.values()) for (const t of day.tools) { const id = `${bucket(day.date, period)}:${t.tool}`, seen = known.get(id); if (!seen) known.set(id, { types: [...t.types], value: t.value, complete: t.complete, tokens: t.tokens }); else { seen.types = seen.types.map((v, i) => add(v, t.types[i]!)); seen.value = add(seen.value, t.value); seen.complete &&= t.complete; seen.tokens += t.tokens; } }
  const rows = view.buckets.map((b): Period => { const id = `${b.startDate}:${b.tool}`, fact = known.get(id), same = fact !== undefined && fact.tokens === BigInt(b.totalTokens); return { key: id, mark: `tool:${b.tool}`, tool: b.tool, start: b.startDate, tokens: b.totalTokens, types: same ? fact.types : null, value: same ? fact.value : null, complete: same && fact.complete }; });
  const max = largest(rows.map(r => r.tokens)), detailed = rows.some(r => r.types !== null), name = { day: 'Day', week: 'Week of', month: 'Month' }[period];
  const text = (date: string) => inZone('UTC', period === 'month' ? { month: 'long', year: 'numeric' } : { weekday: period === 'day' ? 'short' : undefined, month: 'short', day: 'numeric', year: 'numeric' }).format(at(date));
  // One lamp for each hour of the day. A tool that reports no hours has no lamps, because a dark lamp says that nothing was used.
  const hours = new Map<string, bigint[]>(); if (period === 'day' && facts.hoursReady) for (const h of facts.hours) { const id = `${h.date}:${h.tool}`, own = hours.get(id) ?? new Array<bigint>(24).fill(0n); own[h.hour]! += h.tokens; hours.set(id, own); }
  const peak = [...hours.values()].flat().reduce((m, v) => v > m ? v : m, 1n), lamps: Column<Period>[] = hours.size ? [{ id: 'hours', name: 'Hours', sort: r => { const own = hours.get(r.key)?.findIndex(v => v > 0n) ?? -1; return own < 0 ? null : BigInt(own); }, cell: r => { const own = hours.get(r.key); return own ? <span className="ledger-hours" data-tint={localLogToolTints[r.tool]}><Steps values={own.map(v => ratio(v, peak))} /></span> : null; } }] : [];
  const columns: Column<Period>[] = [{ id: 'start', name, header: true, sort: r => r.start, cell: r => <time dateTime={r.start}>{text(r.start)}</time> }, toolColumn(), ...lamps, { id: 'tokens', name: 'Tokens', numeric: true, sort: r => BigInt(r.tokens), cell: r => <Tokens tokens={r.tokens} max={max} tool={r.tool} /> },
    ...(detailed ? [...typeNames.map((n, i): Column<Period> => ({ id: n, name: n, numeric: true, sort: r => r.types?.[i] ?? null, cell: r => count(r.types?.[i] ?? null) })), { id: 'value', name: 'Estimated value', numeric: true, sort: r => r.value, cell: r => <>{money(r.value)}{r.value !== null && !r.complete && <Mark>Incomplete</Mark>}</> } as Column<Period>] : [])];
  return <SortTable caption={{ day: 'Days', week: 'Weeks', month: 'Months' }[period]} rows={rows} initial={['start', -1]} columns={columns} />;
}

/** One row for each saved hour and tool. A tool that reports no hours is named, and it is never zero. */
export function HourRows({ view }: { view: LocalUsageView }) {
  const rows = view.hours.map(h => ({ key: `${h.startUtc}:${h.tool}`, mark: `tool:${h.tool}`, tool: h.tool, start: h.startUtc, tokens: h.totalTokens })), max = largest(rows.map(r => r.tokens)), silent = view.tools.map(t => t.tool).filter(t => !view.hourTools.includes(t));
  const text = inZone(view.timeZone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return <>{silent.length > 0 && <p className="ledger-silent">{allTools.filter(t => silent.includes(t)).map(t => <span key={t} data-ledger-no-hours={t} data-tint={localLogToolTints[t]}><i aria-hidden="true" />{localLogToolNames[t]}<Mark>Not available</Mark></span>)}</p>}
    <SortTable caption="Hours" rows={rows} initial={['start', -1]} columns={[{ id: 'start', name: 'Hour', header: true, sort: r => r.start, cell: r => <time dateTime={r.start}>{text.format(Date.parse(r.start))}</time> }, toolColumn(), { id: 'tokens', name: 'Tokens', numeric: true, sort: r => BigInt(r.tokens), cell: r => <Tokens tokens={r.tokens} max={max} tool={r.tool} /> }, { id: 'share', name: 'Share', numeric: true, sort: r => BigInt(r.tokens), cell: r => share(r.tokens, sumOf(rows.map(x => x.tokens))) }]} /></>;
}

/** One row for each tool, with every token type that the tool reports. */
export function ToolRows({ view }: { view: LocalUsageView }) {
  const open = useOpenDetail(), rows = view.tools.map(t => ({ ...t, key: t.tool, mark: `tool:${t.tool}` })), max = largest(rows.map(r => r.totalTokens)), sum = sumOf(rows.map(r => r.totalTokens));
  return <SortTable caption="Tools" rows={rows} initial={['tokens', -1]} columns={[
    { id: 'tool', name: 'Tool', header: true, sort: r => localLogToolNames[r.tool], cell: r => <Tool tool={r.tool} /> },
    { id: 'tokens', name: 'Tokens', numeric: true, sort: r => BigInt(r.totalTokens), cell: r => <Tokens tokens={r.totalTokens} max={max} tool={r.tool} /> },
    { id: 'share', name: 'Share', numeric: true, sort: r => BigInt(r.totalTokens), cell: r => share(r.totalTokens, sum) },
    ...([['inputTokens', 'Input'], ['outputTokens', 'Output'], ['cacheWriteTokens', 'Cache write'], ['cacheReadTokens', 'Cache read'], ['reasoningTokens', 'Reasoning']] as const).map(([id, name]): Column<(typeof rows)[number]> => ({ id, name, numeric: true, sort: r => big(r[id]), cell: r => r[id] === null ? na : exact.format(BigInt(r[id]!)) })),
    { id: 'value', name: 'Estimated value', numeric: true, sort: r => big(r.estimatedValueUsdMicros), cell: r => <button type="button" className="ledger-cell" aria-haspopup="dialog" onClick={() => open({ label: `${localLogToolNames[r.tool]} details`, title: `${localLogToolNames[r.tool]} tokens`, content: <ToolDetails totals={r} view={view} /> })}>{r.estimatedValueUsdMicros === null ? na : dollars(r.estimatedValueUsdMicros)}{r.estimatedValueUsdMicros !== null && !r.estimateComplete && <Mark>Incomplete</Mark>}</button> },
  ]} />;
}

/** The colour key of the timeline. Each tool gives its total, lights its sessions and opens its details. */
export function ToolKey({ view }: { view: LocalUsageView }) {
  const open = useOpenDetail(), { focus, setFocus } = useHighlight();
  return <ul className="ledger-key" aria-label="Tools">{view.tools.map(t => { const name = localLogToolNames[t.tool], key = `tool:${t.tool}`, light = () => setFocus(key), clear = () => setFocus(null); return <li key={t.tool} data-local-tool={t.tool} data-dim={matches(focus, key) ? undefined : ''}>
    <button type="button" data-tint={localLogToolTints[t.tool]} aria-haspopup="dialog" aria-label={`${name}: ${exact.format(BigInt(t.totalTokens))} tokens`} data-local-tool-total={t.totalTokens} onMouseEnter={light} onMouseLeave={clear} onFocus={light} onBlur={clear} onClick={() => { clear(); open({ label: `${name} details`, title: `${name} tokens`, content: <ToolDetails totals={t} view={view} /> }); }}><i aria-hidden="true" /><span>{name}</span><b>{compactCount(BigInt(t.totalTokens))}</b></button>
  </li>; })}</ul>;
}
