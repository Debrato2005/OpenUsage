import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from './components/ui/button';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from './components/ui/select';
import { invoke, type AccountIdentitiesView, type LocalSavedScope, type LocalToolTotals, type LocalUsagePeriod, type LocalUsageRange, type LocalUsageView } from './contracts';
import { DetailLink, Mark, useOpenDetail } from './detail-panel';
import { BigNumber } from './overview-charts';
import { localLogToolNames } from './local-logs';
import './local-usage.css';
import { localLogToolTints as toolTint, providerConnectionFor, providerConnectionNames, type LocalLogTool } from './local-tools';
import { useUnit } from './stage/measure';
import { dollars } from './usage-format';
import { ChartPatterns, Segmented, TipRow, TipTitle, hatch, matches, percentText, svgId, useHighlight, usePin, useTall, useTooltip } from './viz';

const exact = new Intl.NumberFormat('en-US');
const count = (value: string | null) => value === null ? 'Not available' : exact.format(BigInt(value));
export { dollars } from './usage-format';
const day = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (value: Date) => value.toISOString().slice(0, 10);
export const monthDay = (date: string) => day(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthName = (date: string) => day(date).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export const HistoryScope = createContext('combined');

/** Saved local totals. A background scan can add days, so the view reloads while it is shown.
 * With keep, the last view stays on screen while a new range loads, so motion runs from old to new values. */
export function useLocalUsage(active: boolean, range: LocalUsageRange | null, period: LocalUsagePeriod, requested?: string, keep = false) {
  const inherited = useContext(HistoryScope);
  const scope = requested ?? inherited;
  const [view, setView] = useState<LocalUsageView | null>(null);
  const [failed, setFailed] = useState(false);
  const key = range && JSON.stringify(range);
  useEffect(() => {
    if (!active || !key) return;
    let current = true, loaded = false;
    if (!keep) setView(null);
    const load = () => void invoke('load_local_usage', { ...(JSON.parse(key) as LocalUsageRange), period, ...(scope === 'combined' ? {} : { scope }) })
      .then(value => { if (value.scope !== scope) throw new Error('Mismatched saved scope'); if (current) { loaded = true; setView(now => now && JSON.stringify(now) === JSON.stringify(value) ? now : value); setFailed(false); } })
      // A kept view belongs to the last range, so it never stands in for a range that failed to load.
      .catch(() => { if (current) { setFailed(true); if (keep && !loaded) setView(null); } });
    load();
    window.addEventListener('openusage:scanned', load);
    return () => { current = false; window.removeEventListener('openusage:scanned', load); };
  }, [active, key, period, scope]);
  return { view: view?.scope === scope ? view : null, failed };
}

function Estimate({ totals }: { totals: LocalToolTotals }) {
  if (totals.estimatedValueUsdMicros === null) return <>Estimated value Not available</>;
  return <>Estimated {dollars(totals.estimatedValueUsdMicros)}{!totals.estimateComplete && <Mark>Incomplete</Mark>}</>;
}

export function ToolDetails({ totals, view }: { totals: LocalToolTotals; view: LocalUsageView }) {
  const differences = view.differences.filter(d => d.tool === totals.tool);
  const connection = providerConnectionFor(totals.tool);
  return <dl className="detail-rows">
    <dt>Input</dt><dd>{count(totals.inputTokens)}</dd>
    <dt>Output</dt><dd>{count(totals.outputTokens)}</dd>
    <dt>Cache write</dt><dd>{count(totals.cacheWriteTokens)}</dd>
    <dt>Cache read</dt><dd>{count(totals.cacheReadTokens)}</dd>
    <dt>Reasoning</dt><dd>{count(totals.reasoningTokens)}</dd>
    <dt>Total</dt><dd>{exact.format(BigInt(totals.totalTokens))}</dd>
    <dt>Estimated value</dt><dd>{totals.estimatedValueUsdMicros === null ? 'Not available' : `${dollars(totals.estimatedValueUsdMicros)} at public API prices, not money paid`}{!totals.estimateComplete && totals.estimatedValueUsdMicros !== null && '. Some models have no price.'}{totals.tool === 'antigravity' && ' OpenUsage prices (Google Cloud Vertex AI / AI Studio list pricing, verified 2026-12-19) fill models missing from ccusage.'}</dd>
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd>
    <dt>Quota connection</dt><dd>{connection ? providerConnectionNames[connection] : 'Unsupported'}</dd>
    <dt>Dates</dt><dd>{view.dated ? `${view.startDate} to ${view.endDate}, days in ${view.timeZone}` : 'Not available'}</dd>
    {view.scopes.filter(s => s.id === view.scope && s.folder !== null).map(s => <span className="detail-row-pair" key={s.id}><dt>Folder history</dt><dd><bdi>{s.folder}</bdi></dd></span>)}
    {differences.length > 0 && <><dt>Logs gone</dt><dd><ul className="local-differences">{differences.map((d, index) => <li key={`${d.date}:${d.model}:${d.scanAtUtc}:${index}`}>{d.date ?? 'Not available'}, {d.model ?? 'Total'}: saved {exact.format(BigInt(d.savedTotalTokens))}, a later scan read {exact.format(BigInt(d.newTotalTokens))}</li>)}</ul></dd></>}
  </dl>;
}

// A tool card is also the legend: hover or focus lights that tool in every chart.
export function ToolCard({ totals, view }: { totals: LocalToolTotals; view: LocalUsageView }) {
  const u = useUnit();
  const open = useOpenDetail();
  const { focus, setFocus } = useHighlight();
  const name = localLogToolNames[totals.tool];
  const key = `tool:${totals.tool}`;
  const { pin, toggle } = usePin();
  const light = () => setFocus(key), clear = () => setFocus(null);
  return <article className="local-tool-card viz-dimmable" data-tint={toolTint[totals.tool]} data-local-tool={totals.tool} aria-labelledby={`local-tool-${totals.tool}`}
    data-dim={matches(focus, key) ? undefined : ''} onMouseEnter={light} onMouseLeave={clear} onFocus={light} onBlur={clear}>
    <h3 id={`local-tool-${totals.tool}`}><i aria-hidden="true" />{name}</h3>
    <button type="button" className="local-tool-pin" aria-pressed={pin === key} aria-label={`Pin ${name}`} onClick={() => toggle(key)}>{pin === key ? 'Pinned' : 'Pin'}</button>
    <button type="button" className="local-tool-total" aria-haspopup="dialog" aria-label={`${name}: ${u.exact(BigInt(totals.totalTokens))} ${u.word}`} data-local-tool-total={totals.totalTokens}
      onClick={() => open({ label: `${name} details`, title: `${name} ${u.word}`, content: <ToolDetails totals={totals} view={view} /> })}>
      {u.value ? <bdi title={u.exact(BigInt(totals.totalTokens))}>{u.compact(BigInt(totals.totalTokens))}</bdi> : <BigNumber value={BigInt(totals.totalTokens)} />}<span className="local-tool-unit">{u.word}</span>
    </button>
    <p className="local-tool-context">{u.value ? !totals.estimateComplete && <Mark>Incomplete</Mark> : <Estimate totals={totals} />}</p>
  </article>;
}

// Every slot from start to end, so a day with no saved usage shows as a gap, not as zero.
function slots(view: LocalUsageView, period: LocalUsagePeriod) {
  const result: string[] = [];
  const end = day(view.endDate);
  const cursor = day(view.buckets.reduce((min, b) => b.startDate < min ? b.startDate : min, view.startDate));
  while (cursor <= end && result.length < 400) {
    result.push(iso(cursor));
    if (period === 'day') cursor.setUTCDate(cursor.getUTCDate() + 1);
    else if (period === 'week') cursor.setUTCDate(cursor.getUTCDate() + 7);
    else cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
  }
  return result;
}

export function useWidth<T extends HTMLElement = HTMLElement>(fallback: number) {
  // A state ref, so a chart that shows later, after its data loads, is measured too.
  const [node, ref] = useState<T | null>(null);
  const [width, setWidth] = useState(fallback);
  // The first measure runs before the paint, so a chart never shows at a guessed width.
  useLayoutEffect(() => {
    if (!node) return;
    if (node.clientWidth > 0) setWidth(node.clientWidth);
    const observer = new ResizeObserver(entries => { const next = Math.round(entries[0]!.contentRect.width); if (next > 0) setWidth(next); });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [ref, width] as const;
}

/** Tokens per day, week or month, one stacked segment per tool. */
// Every UTC hour that starts in the range. In a zone with a half-hour offset, hours start at :30 local (SC-021).
function hourSlots(view: LocalUsageView) {
  const result: string[] = [];
  if (!view.startUtc || !view.endUtc) return result;
  const end = Date.parse(view.endUtc);
  for (let t = Math.ceil(Date.parse(view.startUtc) / 3_600_000) * 3_600_000; t < end && result.length < 24 * 8; t += 3_600_000) result.push(new Date(t).toISOString());
  return result;
}

// Days with saved usage, the longest run of them and the busiest one, for one tool's daily buckets.
function dailyRecords(buckets: LocalUsageView['buckets']) {
  const days = buckets.filter(b => BigInt(b.totalTokens) > 0n).sort((a, b) => a.startDate < b.startDate ? -1 : 1);
  let longest = 0, run = 0, last: string | null = null;
  for (const b of days) {
    const next = last && iso(new Date(day(last).getTime() + 86_400_000)) === b.startDate;
    run = next ? run + 1 : 1; last = b.startDate; longest = Math.max(longest, run);
  }
  const busiest = days.reduce<(typeof days)[number] | null>((best, b) => !best || BigInt(b.totalTokens) > BigInt(best.totalTokens) ? b : best, null);
  return { activeDays: days.length, longestStreakDays: longest, busiestDay: busiest && { date: busiest.startDate, totalTokens: busiest.totalTokens } };
}

/** The view for one tool, or the full view for all tools. Records for one tool come from its daily buckets. */
export function scopeView(view: LocalUsageView, tool: LocalLogTool | null): LocalUsageView {
  if (tool === null) return view;
  const own = <T extends { tool: LocalLogTool }>(rows: T[]) => rows.filter(row => row.tool === tool);
  const buckets = own(view.buckets);
  return { ...view, tools: own(view.tools), models: own(view.models), buckets, differences: own(view.differences), sessions: own(view.sessions), projects: own(view.projects),
    hours: own(view.hours), hourTools: view.hourTools.filter(t => t === tool), ...(view.activeDays === null ? {} : dailyRecords(buckets)) };
}

// On Overview the share bar above names each tool, so the chart there has no chips above it. The ranked legend holds them instead.
export function LocalBars({ view, period, legend = true }: { view: LocalUsageView; period: LocalUsagePeriod; legend?: boolean }) {
  const u = useUnit();
  const [frame, measured] = useWidth<HTMLDivElement>(960);
  const tip = useTooltip();
  const open = useOpenDetail();
  const { focus, setFocus } = useHighlight();
  const patterns = svgId(useId());
  const hits = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [off, setOff] = useState<LocalLogTool[]>([]);
  const [mode, setMode] = useState<'tokens' | 'share'>('tokens');
  const share = mode === 'share';
  const hourly = period === 'hour';
  const all = view.tools.map(t => t.tool).filter(tool => !hourly || view.hourTools.includes(tool));
  // At least one tool stays on. A tool that a new view drops cannot leave the chart empty.
  const tools = all.some(tool => !off.includes(tool)) ? all.filter(tool => !off.includes(tool)) : all;
  const toggle = (tool: LocalLogTool) => setOff(now => now.includes(tool) ? now.filter(t => t !== tool) : tools.length > 1 && tools.includes(tool) ? [...now, tool] : now);
  const missing = hourly ? view.tools.map(t => t.tool).filter(tool => !view.hourTools.includes(tool)) : [];
  const totals = hourly
    ? new Map(view.hours.map(h => [`${h.startUtc}:${h.tool}`, BigInt(h.totalTokens)]))
    : new Map(view.buckets.map(b => [`${b.startDate}:${b.tool}`, BigInt(b.totalTokens)]));
  const local = (utc: string, options: Intl.DateTimeFormatOptions) => new Date(utc).toLocaleString('en-US', { timeZone: view.timeZone, ...options });
  const when = (start: string) => hourly ? local(start, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : start;
  const starts = hourly ? hourSlots(view) : slots(view, period);
  const columns = starts.map(start => {
    const parts = tools.map(tool => ({ tool, tokens: totals.get(`${start}:${tool}`) ?? null }));
    return { start, parts, total: parts.reduce((sum, p) => sum + (p.tokens ?? 0n), 0n), saved: parts.some(p => p.tokens !== null) };
  });
  const ranked = all.map(tool => ({ tool, tokens: starts.reduce((sum, start) => sum + (totals.get(`${start}:${tool}`) ?? 0n), 0n) })).sort((a, b) => a.tokens > b.tokens ? -1 : a.tokens < b.tokens ? 1 : 0);
  const grand = ranked.reduce((sum, r) => sum + r.tokens, 0n);
  const max = columns.reduce((m, c) => c.total > m ? c.total : m, 0n);
  let unit = 1n; while (unit * 10n <= max / 4n + 1n) unit *= 10n;
  const step = [1n, 2n, 5n, 10n].map(m => m * unit).find(s => s * 4n >= max) ?? unit * 10n;
  const top = step * 4n, ticks = [0n, step, step * 2n, step * 3n, top];
  const width = Math.max(280, measured), height = useTall(width < 520 ? 210 : 250, 374), left = 44, bottom = 26, plotTop = 22, plot = height - bottom - plotTop;
  const slot = (width - left - 4) / Math.max(1, columns.length), bar = Math.max(1.5, Math.min(26, slot - (slot > 6 ? 3 : 1)));
  // Geometry only. In Share mode each column is its own 100%.
  const yOf = (value: bigint, whole: bigint) => height - bottom - (whole > 0n ? Number(value * 100_000n / whole) / 100_000 : 0) * plot;
  const y = (value: bigint) => yOf(value, top);
  const labelEvery = Math.max(1, Math.ceil(64 / slot));
  // A long hourly range labels the first hour of each local day with its date.
  const dayOf = (utc: string) => new Date(utc).toLocaleDateString('en-CA', { timeZone: view.timeZone });
  const dayLabels = hourly && columns.length > 48;
  const labelled = (index: number) => dayLabels ? index === 0 || dayOf(columns[index]!.start) !== dayOf(columns[index - 1]!.start) : index % labelEvery === 0;
  const label = (start: string) => hourly ? dayLabels ? local(start, { month: 'short', day: 'numeric' }) : local(start, { hour: 'numeric', minute: '2-digit' }) : period === 'month' ? monthName(start) : monthDay(start);
  const name = hourly ? 'hour' : period === 'day' ? 'day' : period === 'week' ? 'week' : 'month';
  // Today is not complete, so its column is hatched.
  const today = period === 'day' && view.endDate === new Date().toLocaleDateString('en-CA', { timeZone: view.timeZone }) ? view.endDate : null;
  const saved = columns.filter(c => c.saved);
  const average = saved.length ? saved.reduce((sum, c) => sum + c.total, 0n) / BigInt(saved.length) : null;
  const peak = columns.reduce<number | null>((best, c, index) => c.total > 0n && (best === null || c.total > columns[best]!.total) ? index : best, null);
  const long = (start: string) => hourly ? local(start, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : period === 'day' ? day(start).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : period === 'week' ? `Week of ${monthDay(start)}` : monthName(start);
  const value = (tokens: bigint | null, whole: bigint) => tokens === null ? 'Not available' : share ? `${u.exact(tokens)} · ${percentText(tokens, whole)}` : u.exact(tokens);
  const tipFor = (column: (typeof columns)[number]) => <>
    <TipTitle>{long(column.start)}{column.start === today && ', so far'}</TipTitle>
    {column.parts.map(p => <TipRow key={p.tool} tint={toolTint[p.tool]} name={localLogToolNames[p.tool]} value={value(p.tokens, column.total)} />)}
    <TipRow strong name="Total" value={column.saved ? u.exact(column.total) : 'Not available'} />
  </>;
  const shown = hover ?? cursor;
  const focusColumn = (index: number) => { setCursor(index); hits.current?.querySelectorAll<HTMLButtonElement>('button')[index]?.focus(); };
  const keys = (event: KeyboardEvent) => {
    const at = cursor ?? columns.length - 1;
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: columns.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    focusColumn(Math.max(0, Math.min(columns.length - 1, next)));
  };
  const details = (column: (typeof columns)[number]) => open({ label: `${long(column.start)} details`, title: long(column.start), content: <dl className="detail-rows">
    {column.parts.map(p => <span className="detail-row-pair" key={p.tool}><dt>{localLogToolNames[p.tool]}</dt><dd>{p.tokens === null ? 'Not available' : `${u.exact(p.tokens)}, ${percentText(p.tokens, column.total)}`}</dd></span>)}
    <dt>Total</dt><dd>{column.saved ? u.exact(column.total) : 'Not available'}</dd>
    {column.start === today && <><dt>Day</dt><dd>Today, not complete</dd></>}
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd>
    <dt>Time zone</dt><dd>{view.timeZone}</dd>
  </dl> });
  const rankDetails = (tool: LocalLogTool, tokens: bigint) => open({ label: `${localLogToolNames[tool]} in this chart`, title: `${localLogToolNames[tool]} ${u.word}`, content: <dl className="detail-rows">
    <dt>{u.Word}</dt><dd>{u.exact(tokens)}</dd><dt>Share</dt><dd>{percentText(tokens, grand)} of {u.exact(grand)}</dd>
    <dt>Dates</dt><dd>{view.startDate} to {view.endDate}, {hourly ? 'hours' : 'days'} in {view.timeZone}</dd>
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd>
  </dl> });
  const roving = cursor ?? columns.length - 1;
  const light = (tool: LocalLogTool) => ({ onMouseEnter: () => setFocus(`tool:${tool}`), onMouseLeave: () => setFocus(null) });
  const dim = (tool: LocalLogTool) => matches(focus, `tool:${tool}`) ? undefined : '';
  const chip = (tool: LocalLogTool, children: ReactNode) => <button type="button" className="local-chip" data-tint={toolTint[tool]} data-local-chip={tool} aria-pressed={tools.includes(tool)}
    disabled={tools.length === 1 && tools.includes(tool)} onClick={() => toggle(tool)}>{children}</button>;
  return <figure className="overview-chart local-bars" data-local-bars={period} data-local-mode={mode}>
    <div className="local-bars-toolbar">
      {legend ? <ul className="overview-key" aria-label="Tools">{all.map(tool => <li key={tool} className="viz-dimmable" data-dim={dim(tool)} {...light(tool)}>{chip(tool, <><i aria-hidden="true" />{localLogToolNames[tool]}</>)}</li>)}
        {missing.map(tool => <li key={tool} data-local-no-hours={tool}><i data-tint={toolTint[tool]} aria-hidden="true" />{localLogToolNames[tool]}<Mark>Not available</Mark></li>)}</ul> : <span />}
      <Segmented label="Values" value={mode} options={[['tokens', u.value ? 'Value' : 'Tokens'], ['share', 'Share']]} onChange={setMode} data-local-values="" />
    </div>
    <div className="local-bars-body">
      <div className="viz-plot" ref={frame}>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${u.Word} per ${name} by tool, ${view.startDate} to ${view.endDate}`}>
          <ChartPatterns id={patterns} />
          {ticks.map((tick, index) => <g key={String(tick)}><line x1={left} x2={width - 4} y1={y(tick)} y2={y(tick)} className="overview-grid" /><text x={left - 10} y={y(tick) + 4} textAnchor="end" className="overview-axis">{share ? `${index * 25}%` : tick === 0n ? '0' : u.compact(tick)}</text></g>)}
          {shown !== null && columns[shown] && <g className="viz-crosshair"><rect x={left + shown * slot} y={plotTop} width={slot} height={plot} />{columns[shown]!.saved && <line x1={left} x2={width - 4} y1={share ? plotTop : y(columns[shown]!.total)} y2={share ? plotTop : y(columns[shown]!.total)} />}</g>}
          <g key={`${view.startDate}:${view.endDate}:${period}:${mode}`}>
            {columns.map((column, index) => {
              const x = left + index * slot + (slot - bar) / 2;
              const whole = share ? column.total : top;
              let base = 0n;
              return <g key={column.start} className="viz-grow" data-local-stack={column.start}><title>{column.saved ? `${when(column.start)}: ${u.exact(column.total)} ${u.word}` : `${when(column.start)}: ${u.gaps?.has(column.start) ? 'Not available' : 'no saved usage'}`}</title>
                {column.parts.map(({ tool, tokens }) => {
                  if (!tokens) return null;
                  const y0 = yOf(base, whole), y1 = yOf(base + tokens, whole);
                  base += tokens;
                  return <rect key={tool} x={x} y={y1} width={bar} height={Math.max(1, y0 - y1 - (y0 - y1 > 3 ? 1.5 : 0))} rx={Math.min(3, bar / 2)} data-tint={toolTint[tool]}
                    className={`overview-segment viz-dimmable${column.start === today ? ' viz-today' : ''}`} style={column.start === today ? { fill: hatch(patterns, toolTint[tool]) } : undefined} data-dim={dim(tool)} />;
                })}
              </g>;
            })}
          </g>
          {!share && average !== null && <g className="viz-average"><line x1={left} x2={width - 4} y1={y(average)} y2={y(average)} /><text x={width - 4} y={y(average) - 5} textAnchor="end" className="overview-axis viz-knockout">Avg {u.compact(average)}</text></g>}
          {!share && peak !== null && <text x={Math.min(width - 4, Math.max(left, left + peak * slot + slot / 2))} y={y(columns[peak]!.total) - 6} textAnchor="middle" className="overview-axis overview-axis-strong viz-knockout" data-local-peak>{u.compact(columns[peak]!.total)}</text>}
          {columns.map((column, index) => labelled(index) && <text key={`label:${column.start}`} x={left + index * slot} y={height - 6} className="overview-axis">{label(column.start)}</text>)}
        </svg>
        <div className="viz-hits" ref={hits} role="group" aria-label={`${u.Word} per ${name}`} onKeyDown={keys} onMouseLeave={() => { setHover(null); tip.hide(); }}>
          {columns.map((column, index) => <button key={column.start} type="button" tabIndex={index === roving ? 0 : -1} data-local-column={column.start}
            aria-label={column.saved ? `${long(column.start)}: ${u.exact(column.total)} ${u.word}` : `${long(column.start)}: ${u.gaps?.has(column.start) ? 'Not available' : 'no saved usage'}`} aria-haspopup="dialog"
            style={{ left: left + index * slot, width: slot, top: plotTop, height: plot }}
            onMouseMove={event => { setHover(index); tip.show(tipFor(column), { x: event.clientX, y: event.clientY }); }}
            onFocus={event => { setCursor(index); tip.show(tipFor(column), event.currentTarget.getBoundingClientRect()); }}
            onBlur={() => { setCursor(null); tip.hide(); }} onClick={() => details(column)} />)}
        </div>
      </div>
      <ol className="local-rank" aria-label={`Tools by ${u.word}`} data-local-rank>{ranked.map((r, index) => <li key={r.tool} className="viz-dimmable" data-tint={toolTint[r.tool]} data-off={tools.includes(r.tool) ? undefined : ''} data-dim={dim(r.tool)} data-local-rank-tool={r.tool} {...light(r.tool)}>
        <span className="local-rank-index">{index + 1}</span>
        {legend ? <span className="local-rank-name"><i aria-hidden="true" />{localLogToolNames[r.tool]}</span> : chip(r.tool, <><i aria-hidden="true" />{localLogToolNames[r.tool]}</>)}
        <button type="button" className="local-rank-value" aria-haspopup="dialog" aria-label={`${localLogToolNames[r.tool]}: ${u.exact(r.tokens)} ${u.word}, ${percentText(r.tokens, grand)}`} onClick={() => rankDetails(r.tool, r.tokens)}>
          <b>{u.compact(r.tokens)}</b><span>{percentText(r.tokens, grand)}</span></button>
      </li>)}</ol>
    </div>
    <div className="sr-only"><table><caption>{u.Word} per {name}</caption><thead><tr><th scope="col">Start</th>{tools.map(tool => <th key={tool} scope="col">{localLogToolNames[tool]}</th>)}</tr></thead>
      <tbody>{columns.filter(c => c.parts.some(p => p.tokens !== null)).map(c => <tr key={c.start}><th scope="row">{when(c.start)}</th>{c.parts.map(p => <td key={p.tool}>{p.tokens === null ? 'Not available' : u.exact(p.tokens)}</td>)}</tr>)}</tbody></table></div>
  </figure>;
}

/** The part of each tool in the tokens in scope, with leader labels above the bar. */
function ShareBar({ view }: { view: LocalUsageView }) {
  const u = useUnit();
  const tip = useTooltip();
  const { focus, setFocus } = useHighlight();
  const parts = view.tools.map(t => ({ tool: t.tool, tokens: BigInt(t.totalTokens) })).filter(p => p.tokens > 0n);
  const total = parts.reduce((sum, p) => sum + p.tokens, 0n);
  if (total === 0n) return null;
  let at = 0;
  const placed = parts.map(p => {
    // Geometry only: basis points of the bar width.
    const width = Number(p.tokens * 10_000n / total) / 100, start = at;
    at += width;
    return { ...p, start, width, share: percentText(p.tokens, total) };
  });
  return <div className="local-share" data-local-share role="img" aria-label={`Share of ${u.word} by tool: ${placed.map(p => `${localLogToolNames[p.tool]} ${p.share}`).join(', ')}`}>
    <div className="local-share-labels">{placed.map(p => {
      const right = p.start > 50;
      return <span key={p.tool} className="local-share-label viz-dimmable" data-right={right || undefined} data-dim={matches(focus, `tool:${p.tool}`) ? undefined : ''}
        style={right ? { right: `${100 - p.start - p.width}%` } : { left: `${p.start}%` }}>
        <b>{localLogToolNames[p.tool]}</b> {u.compact(p.tokens)} · {p.share}</span>;
    })}</div>
    <div className="local-share-bar">{placed.map(p => <span key={p.tool} data-tint={toolTint[p.tool]} className="viz-dimmable" style={{ flexGrow: p.width }} data-dim={matches(focus, `tool:${p.tool}`) ? undefined : ''}
      onMouseMove={event => { setFocus(`tool:${p.tool}`); tip.show(<><TipTitle>Share of {u.word}</TipTitle><TipRow tint={toolTint[p.tool]} name={localLogToolNames[p.tool]} value={u.exact(p.tokens)} /><TipRow strong name="Share" value={p.share} /></>, { x: event.clientX, y: event.clientY }); }}
      onMouseLeave={() => { setFocus(null); tip.hide(); }} />)}</div>
  </div>;
}

/** Personal records for the chosen dates. Each number opens the detail panel (OU-DES-007). */

function scopeName(scope: LocalSavedScope, scopes: LocalSavedScope[]) {
  if (scope.kind === 'combined') return 'Combined history';
  const name = scope.tool === null ? '' : localLogToolNames[scope.tool];
  if (scope.kind === 'unplaced') return `${name} · Undated`;
  if (scope.kind === 'grouped') return `${name} · Dated`;
  const folders = scopes.filter(s => s.kind === 'legacy' && s.tool === scope.tool);
  return `${name} · Folder ${folders.findIndex(s => s.id === scope.id) + 1}`;
}

export function ScopeChoice({ view, scope, onChange }: { view: LocalUsageView; scope: string; onChange: (value: string) => void }) {
  if (view.scopes.length < 2) return null;
  const items = Object.fromEntries(view.scopes.map(s => [s.id, scopeName(s, view.scopes)]));
  return <Select modal={false} value={scope} items={items} onValueChange={value => { if (typeof value === 'string') onChange(value); }}>
    <SelectTrigger aria-label="Saved history"><SelectValue /></SelectTrigger>
    <SelectPopup alignItemWithTrigger={false}>{view.scopes.map(s => <SelectItem key={s.id} value={s.id}>{items[s.id]}</SelectItem>)}</SelectPopup>
  </Select>;
}

export function UnavailableHistory({ view }: { view: LocalUsageView }) {
  return <DetailLink className="local-record" label="Combined history: Not available" details={<dl className="detail-rows">
    {view.scopes.filter(s => s.kind !== 'combined').map(s => <div className="detail-row-pair" key={s.id}><dt>{scopeName(s, view.scopes)}</dt><dd>{count(s.totalTokens)}{s.timeZone && <><br />{view.startDate} to {view.endDate} · {s.timeZone}</>}{s.folder && <><br /><bdi>{s.folder}</bdi></>}</dd></div>)}
  </dl>}><span>Combined history</span><strong>Not available</strong></DetailLink>;
}

// A custom range is complete when both dates are set, in order, and at most 366 days apart.
export function customRange(start: string, end: string): Extract<LocalUsageRange, { since: string }> | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) return null;
  return (day(end).getTime() - day(start).getTime()) / 86_400_000 < 366 ? { since: start, until: end } : null;
}

const groupings: [LocalUsagePeriod, string][] = [['hour', 'Hourly'], ['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']];
/** Used on Overview: tool cards as the legend, the share bar and the bars by hour, day, week or month (OU-UI-025). */
export function LocalUsed({ view, range, onOpen, active, dates, tool, profileLabels }: { view: LocalUsageView; range: string; onOpen: () => void; active: boolean; dates: LocalUsageRange; tool: LocalLogTool | null; profileLabels?: Record<string, string> }) {
  const u = useUnit();
  const [picked, setChosen] = useState<LocalUsagePeriod>('day'), chosen = u.value ? 'day' : picked;
  const [identities, setIdentities] = useState<AccountIdentitiesView | null>(null);
  useEffect(() => {
    if (!active) return;
    let current = true;
    const load = () => void invoke('load_account_identities')
      .then(value => { if (current) setIdentities(value); })
      .catch(() => { if (current) setIdentities(null); });
    load();
    window.addEventListener('openusage:scanned', load);
    return () => { current = false; window.removeEventListener('openusage:scanned', load); };
  }, [active]);
  // Hours cover at most 7 days. A longer range falls back to days (SC-021).
  const hourly = view.dated && (day(view.endDate).getTime() - day(view.startDate).getTime()) / 86_400_000 < 7, period = chosen === 'hour' && !hourly ? 'day' : chosen;
  const { view: grouped } = useLocalUsage(active && period !== 'day', dates, period, view.scope, true), shown = period === 'day' ? view : grouped && scopeView(grouped, tool);
  const shownTools = new Set(view.tools.map(t => t.tool));
  const allocations = (identities?.logAllocations ?? []).filter(entry => shownTools.has(entry.tool as LocalLogTool));
  return <section className="local-overview" aria-labelledby="local-overview-heading" data-local-overview>
    <div className="overview-section-heading"><h2 id="local-overview-heading">Used on this device</h2><span className="local-overview-range">{range}</span>{view.available && view.dated && !u.value && <Segmented label="Grouping" value={period} options={groupings.filter(([id]) => id !== 'hour' || hourly)} onChange={setChosen} />}<Button variant="outline" onClick={onOpen} data-local-overview-open>Open the table</Button></div>
    {view.available ? <><div className="local-tool-grid">{view.tools.map(totals => <ToolCard key={totals.tool} totals={totals} view={view} />)}</div>
    {allocations.length > 0 && <p className="local-tool-context" data-log-allocations>{allocations.map((entry, index) => <span key={`${entry.tool}:${entry.profileId ?? 'unattributed'}:${index}`}>{index > 0 && ' · '}{localLogToolNames[entry.tool as LocalLogTool] ?? entry.tool}: {entry.profileId === null ? 'Unattributed' : (profileLabels?.[entry.profileId] ?? 'Matched')} {exact.format(BigInt(entry.totalTokens))}</span>)}</p>}
    {view.tools.length > 0 && shown && <div className="overview-days local-used-chart"><ShareBar view={view} /><LocalBars view={shown} period={period} legend={period === 'hour'} /></div>}</> : <UnavailableHistory view={view} />}
  </section>;
}
