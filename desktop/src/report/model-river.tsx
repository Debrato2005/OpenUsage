import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type LocalUsageView } from '../contracts';
import { Mark, useOpenDetail } from '../detail-panel';
import { dollars, monthDay, useWidth } from '../local-usage';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { compactDollars } from '../stage/measure';
import { Segmented, TipRow, TipTitle, percentText, prefersReducedMotion, relates, step, useHighlight, useInView, usePin, useTall, useTooltip } from '../viz';
import { modelsFrom } from '../stage/facts';
import './charts.css';
import './explore.css';

const exact = new Intl.NumberFormat('en-US');
const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
type ModelRow = { tool: LocalLogTool; model: string; totalTokens: string | null; estimatedValueUsdMicros: string | null };
type Slice = { start: string; end: string; saved: boolean; total: bigint; models: ModelRow[] | null };

/** Days up to a month, weeks up to a quarter, then months. A slice never leaves the range of the view. */
export function slicesOf(view: LocalUsageView): { start: string; end: string }[] {
  const days = Math.round((at(view.endDate) - at(view.startDate)) / DAY) + 1, result: { start: string; end: string }[] = [];
  if (days > 100) {
    for (let start = view.startDate; start <= view.endDate;) {
      const d = new Date(`${start.slice(0, 8)}01T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + 1);
      const end = iso(d.getTime() - DAY);
      result.push({ start, end: end < view.endDate ? end : view.endDate });
      start = iso(d.getTime());
    }
    return result;
  }
  const size = days > 31 ? 7 : 1;
  // Weeks count back from the last day, so only the first one can be short.
  for (let end = at(view.endDate); end >= at(view.startDate); end -= size * DAY) result.unshift({ start: iso(Math.max(at(view.startDate), end - (size - 1) * DAY)), end: iso(end) });
  return result;
}

// Rust gives the models of any range. Each slice is one exact read, kept while the saved total of its days is the same.
const cache = new Map<string, ModelRow[]>();
// The stage reads whole days. A scope of one tool has a smaller total, so it never takes them.
const saved = (buckets: LocalUsageView['buckets'], scope: string) => { const days = new Map<string, bigint>(); for (const b of buckets) days.set(b.startDate, (days.get(b.startDate) ?? 0n) + BigInt(b.totalTokens)); return modelsFrom(days, scope); };
export function useModelSeries(view: LocalUsageView, active: boolean) {
  const [, render] = useState(0);
  const [failed, setFailed] = useState(false);
  const slices: (Slice & { key: string })[] = slicesOf(view).map(slice => {
    const buckets = view.buckets.filter(b => b.startDate >= slice.start && b.startDate <= slice.end);
    const total = buckets.reduce((sum, b) => sum + BigInt(b.totalTokens), 0n), key = `${view.scope}:${slice.start}:${slice.end}:${view.tools.map(t => t.tool).join()}:${total}`;
    return { ...slice, key, saved: buckets.length > 0, total, models: buckets.length ? cache.get(key) ?? saved(buckets, view.scope) : [] };
  });
  const wanted = slices.filter(slice => slice.models === null).map(slice => slice.key).join('|');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { if (!failed || !active) return; const timer = window.setTimeout(() => setAttempt(n => n + 1), 15_000); return () => window.clearTimeout(timer); }, [failed, active, attempt]);
  useEffect(() => {
    if (!active || !wanted) return;
    let current = true;
    const queue = slices.filter(slice => slice.models === null), tools = new Set(view.tools.map(t => t.tool));
    setFailed(false);
    const work = async () => {
      for (let next = queue.shift(); next && current; next = queue.shift()) {
        try {
          const read = await invoke('load_local_usage', { ...(view.scope === 'combined' ? {} : { scope: view.scope }), since: next.start, until: next.end, period: 'day' });
          if (!read.available || read.startDate !== next.start || read.endDate !== next.end) throw new Error('Mismatched saved range');
          if (cache.size > 600) cache.clear();
          cache.set(next.key, read.models.filter(m => tools.has(m.tool)));
          if (current) render(count => count + 1);
        } catch { if (current) setFailed(true); return; }
      }
    };
    void Promise.all([work(), work(), work()]);
    return () => { current = false; };
  }, [active, wanted, attempt]);
  return { slices: slices as Slice[], failed, ready: slices.every(slice => slice.models !== null) };
}

/** Null has no count or price. Undefined was not used. */
type Amount = bigint | null | undefined;
type Series = { key: string; name: string; tool: LocalLogTool | null; step: number; values: Amount[]; sum: bigint | null; missing: boolean };
/** The known part of a sum. Null when nothing in it is known, so a sum without a price is never zero. */
function sumOf(amounts: Amount[]): bigint | null {
  const used = amounts.filter(v => v !== undefined), known = used.filter(v => v !== null);
  return used.length && !known.length ? null : known.reduce((sum, v) => sum + v, 0n);
}
/** The largest first, and an unknown amount after a zero. */
const larger = (a: bigint | null, b: bigint | null) => { const x = a ?? -1n, y = b ?? -1n; return x > y ? -1 : x < y ? 1 : 0; };
/** The three largest models of each tool keep a colour step. Every other token joins Other. */
export function seriesOf(slices: Slice[], metric: 'tokens' | 'value'): Series[] {
  const pick = (m: ModelRow) => metric === 'tokens' ? m.totalTokens : m.estimatedValueUsdMicros;
  const amount = (m: ModelRow) => { const v = pick(m); return v === null ? null : BigInt(v); }, idOf = (m: ModelRow) => `model:${m.tool}:${m.model}`;
  const totals = new Map<string, { tool: LocalLogTool; model: string; tokens: bigint }>();
  for (const slice of slices) for (const m of slice.models ?? []) {
    const seen = totals.get(idOf(m)) ?? { tool: m.tool, model: m.model, tokens: 0n };
    totals.set(idOf(m), { ...seen, tokens: seen.tokens + BigInt(m.totalTokens ?? 0) });
  }
  const named = new Map<string, number>();
  for (const tool of new Set([...totals.values()].map(m => m.tool))) {
    const top = [...totals].filter(([, m]) => m.tool === tool && m.tokens > 0n).sort(([, a], [, b]) => a.tokens > b.tokens ? -1 : a.tokens < b.tokens ? 1 : 0).slice(0, 3);
    // A name keeps its step when the order by tokens changes.
    top.map(([id]) => id).sort().forEach((id, index) => named.set(id, index));
  }
  const series = [...named].map(([key, step]): Series => {
    const model = totals.get(key)!;
    const values = slices.map((slice): Amount => { const row = slice.models?.find(m => idOf(m) === key); return row && amount(row); });
    return { key, name: model.model, tool: model.tool, step, values, sum: sumOf(values), missing: values.includes(null) };
  }).sort((a, b) => larger(a.sum, b.sum) || a.name.localeCompare(b.name));
  const rest = slices.map((slice, index): Amount[] => {
    if (!slice.models) return [];
    if (metric === 'tokens') { const left = slice.total - series.reduce((sum, s) => sum + (s.values[index] ?? 0n), 0n); return left > 0n ? [left] : []; }
    // Tokens that the log gives no model have no price either.
    const loose = slice.models.every(m => m.totalTokens !== null) && slice.models.reduce((sum, m) => sum + BigInt(m.totalTokens!), 0n) < slice.total;
    return [...slice.models.filter(m => !named.has(idOf(m)) && m.totalTokens !== '0').map(amount), ...loose ? [null] : []];
  });
  const all = rest.flat(), values = rest.map((amounts): Amount => amounts.length ? sumOf(amounts) : undefined);
  return all.length ? [...series, { key: 'unit:other:models', name: 'Other', tool: null, step: 0, values, sum: sumOf(all), missing: all.includes(null) }] : series;
}

type Mode = 'bars' | 'share' | 'river' | 'race';
const modes = [['bars', 'Bars'], ['share', 'Share'], ['river', 'River'], ['race', 'Race']] as const;

// A smooth line through points. The curve never passes a neighbour, so it adds no false peak.
function smooth(points: [number, number][]) {
  return points.map(([x, y], i) => { if (!i) return `${x},${y}`; const [px, py] = points[i - 1]!, mid = (px + x) / 2; return `C${mid},${py} ${mid},${y} ${x},${y}`; }).join('');
}

/** Models over time. One set of exact reads feeds four pictures. */
/** The switch of the Overview chooses the metric. Without it the chart has its own. */
export function ModelRiver({ view, active, measure }: { view: LocalUsageView; active: boolean; measure?: 'tokens' | 'value' }) {
  const [card, seen] = useInView<HTMLElement>();
  const { slices, failed, ready } = useModelSeries(view, active && seen);
  const [mode, setMode] = useState<Mode>('bars');
  const [chosen, setMetric] = useState<'tokens' | 'value'>('tokens'), metric = measure ?? chosen;
  const series = seriesOf(slices, metric);
  const { focus, setFocus } = useHighlight();
  const { pin, toggle } = usePin();
  const heading = useId();
  const grand = series.reduce((sum, s) => sum + (s.sum ?? 0n), 0n);
  const text = (value: bigint | null) => value === null ? 'Not available' : metric === 'tokens' ? compactCount(value) : compactDollars(value);
  const full = (value: bigint | null) => value === null ? 'Not available' : metric === 'tokens' ? exact.format(value) : dollars(value);
  const monthly = slices.length > 0 && slices.some(s => s.start.slice(0, 7) === s.end.slice(0, 7) && at(s.end) - at(s.start) > 7 * DAY);
  const name = (slice: Slice) => slice.start === slice.end ? new Date(at(slice.start)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : `${monthDay(slice.start)} to ${monthDay(slice.end)}`;
  const short = (slice: Slice) => monthly ? new Date(at(slice.start)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }) : monthDay(slice.start);
  const incomplete = metric === 'value' && series.some(s => s.missing);
  return <section ref={card} className="explore-card model-river" aria-labelledby={heading} aria-busy={!ready && !failed} data-model-river={mode}>
    <div className="charts-chart-head"><h3 id={heading}>{metric === 'tokens' ? 'Tokens' : 'Estimated value'} by model{incomplete && <Mark>Incomplete</Mark>}</h3>
      <div className="explore-controls">{measure === undefined && <Segmented label="Metric" value={metric} options={[['tokens', 'Tokens'], ['value', 'Estimated value']] as const} onChange={setMetric} />}<Segmented label="Chart" value={mode} options={modes} onChange={setMode} /></div></div>
    {failed && !ready ? <p className="overview-error" role="alert">Models per day: Not available</p> : !ready ? <p className="overview-dim" role="status">Loading…</p> : <div className="model-river-body">
      {mode === 'race' ? <Race slices={slices} series={series} name={name} text={text} /> : <Plot mode={mode} slices={slices} series={series} text={text} full={full} name={name} short={short} view={view} />}
      <ol className="model-river-rank" aria-label="Models by rank">{series.map((s, index) => <li key={s.key}>
        <button type="button" className="viz-dimmable" data-tint={s.tool ? localLogToolTints[s.tool] : undefined} data-step={step(s.step)} data-other={s.tool ? undefined : ''} data-dim={relates(focus, s.key, s.tool) ? undefined : ''} aria-pressed={pin === s.key} disabled={!s.tool}
          onMouseEnter={() => setFocus(s.key)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(s.key)} onBlur={() => setFocus(null)} onClick={() => toggle(s.key)} data-model-rank={s.key}>
          <span>{index + 1}</span><i aria-hidden="true" /><bdi>{s.name}</bdi><b>{text(s.sum)}</b><small>{s.sum !== null && percentText(s.sum, grand)}</small></button></li>)}</ol>
    </div>}
    {ready && <div className="sr-only"><table><caption>{metric === 'tokens' ? 'Tokens' : 'Estimated value'} by model over time</caption><thead><tr><th scope="col">Dates</th>{series.map(s => <th key={s.key} scope="col">{s.name}</th>)}</tr></thead>
      <tbody>{slices.map((slice, i) => <tr key={slice.start}><th scope="row">{name(slice)}</th>{series.map(s => <td key={s.key}>{slice.saved ? full(s.values[i] === undefined ? 0n : s.values[i]!) : 'No saved usage'}</td>)}</tr>)}</tbody></table></div>}
  </section>;
}

type PlotProps = { mode: 'bars' | 'share' | 'river'; slices: Slice[]; series: Series[]; text: (v: bigint | null) => string; full: (v: bigint | null) => string; name: (s: Slice) => string; short: (s: Slice) => string; view: LocalUsageView };
function Plot({ mode, slices, series, text, full, name, short, view }: PlotProps) {
  const [frame, measured] = useWidth<HTMLDivElement>(760);
  const { focus } = useHighlight();
  const tip = useTooltip();
  const open = useOpenDetail();
  const [hover, setHover] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const hits = useRef<HTMLDivElement>(null);
  const width = Math.max(280, measured), height = useTall(320, 56), left = mode === 'river' ? 4 : 52, bottom = 26, top = 14, plot = height - top - bottom;
  // Geometry only from here: every number on screen comes from the exact values.
  const values = series.map(s => s.values.map(v => Number(v ?? 0n)));
  const sums = slices.map((_, i) => values.reduce((sum, row) => sum + row[i]!, 0));
  const peak = Math.max(0, ...sums), max = Math.max(1, peak), rough = max / 4, power = 10 ** Math.floor(Math.log10(Math.max(1, rough))), tick = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].map(m => m * power).find(m => m >= rough) ?? rough, ceiling = tick * 4;
  const slot = (width - left - 4) / Math.max(1, slices.length), bar = Math.max(2, Math.min(34, slot - (slot > 8 ? 4 : 1)));
  const y = (v: number) => height - bottom - v / ceiling * plot;
  const shown = hover ?? cursor;
  const every = Math.max(1, Math.ceil(58 / slot));
  const order = series.map((_, i) => i).reverse();
  const x = (i: number) => left + i * slot + slot / 2;
  const whole = (i: number) => sumOf(series.map(s => s.values[i]));
  const rows = (i: number) => series.flatMap(s => { const v = s.values[i]; return v === null || v ? [{ s, v }] : []; }).sort((a, b) => larger(a.v, b.v));
  const tipFor = (i: number) => <><TipTitle>{name(slices[i]!)}</TipTitle>{slices[i]!.saved ? rows(i).map(({ s, v }) => <span key={s.key} data-step={step(s.step)} className="viz-tip-step"><TipRow tint={s.tool ? localLogToolTints[s.tool] : undefined} name={<bdi>{s.name}</bdi>} value={full(v)} /></span>) : null}<TipRow strong name="Total" value={slices[i]!.saved ? full(whole(i)) : 'Not available'} /></>;
  const details = (i: number) => open({ label: `${name(slices[i]!)} models`, title: name(slices[i]!), content: <dl className="detail-rows">
    {rows(i).map(({ s, v }) => <span className="detail-row-pair" key={s.key}><dt><bdi>{s.name}</bdi></dt><dd>{v === null ? 'Not available' : `${full(v)}, ${percentText(v, whole(i) ?? 0n)}`}</dd></span>)}
    <dt>Total</dt><dd>{slices[i]!.saved ? full(whole(i)) : 'Not available'}</dd><dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd><dt>Time zone</dt><dd>{view.timeZone}</dd></dl> });
  const keys = (event: KeyboardEvent) => {
    const now = cursor ?? slices.length - 1, next = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: slices.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    hits.current?.querySelectorAll<HTMLButtonElement>('button')[Math.max(0, Math.min(slices.length - 1, next))]?.focus();
  };
  const dim = (s: Series) => relates(focus, s.key, s.tool) ? undefined : '';
  const mark = (s: Series) => ({ 'data-tint': s.tool ? localLogToolTints[s.tool] : undefined, 'data-step': step(s.step), 'data-other': s.tool ? undefined : '', 'data-dim': dim(s) });
  return <div className="viz-plot" ref={frame}><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${mode === 'share' ? 'Share' : 'Amount'} by model, ${view.startDate} to ${view.endDate}`}>
    {mode !== 'river' && [0, 1, 2, 3, 4].map(i => <g key={i}><line x1={left} x2={width - 4} y1={y(tick * i)} y2={y(tick * i)} className="overview-grid" /><text x={left - 8} y={y(tick * i) + 4} textAnchor="end" className="overview-axis">{mode === 'share' ? `${i * 25}%` : i === 0 ? '0' : peak > 0 && text(BigInt(Math.round(tick * i)))}</text></g>)}
    {mode === 'river' ? <g key="river" className="model-river-flow">{order.map(index => {
      const base = (i: number) => height / 2 - bottom / 2 + sums[i]! / max * plot / 2;
      const below = (i: number) => values.slice(index + 1).reduce((sum, row) => sum + row[i]!, 0);
      const line = (i: number, v: number): [number, number] => [x(i), base(i) - v / max * plot];
      const lower = slices.map((_, i) => line(i, below(i))), upper = slices.map((_, i) => line(i, below(i) + values[index]![i]!));
      return <path key={series[index]!.key} className="explore-fill viz-dimmable" {...mark(series[index]!)} d={`M${smooth(upper)}L${smooth([...lower].reverse())}Z`} />;
    })}</g> : <g key={mode}>{slices.map((slice, i) => { let base = 0; const scale = mode === 'share' ? (sums[i]! > 0 ? ceiling / sums[i]! : 0) : 1; return <g key={slice.start} className="viz-grow" data-faded={shown !== null && shown !== i || undefined} data-river-column={slice.start}>{order.map(index => {
      const v = values[index]![i]! * scale; if (v <= 0) return null;
      const y0 = y(base), y1 = y(base + v); base += v;
      return <rect key={series[index]!.key} className="explore-fill viz-dimmable" {...mark(series[index]!)} x={left + i * slot + (slot - bar) / 2} width={bar} y={y1} height={Math.max(.75, y0 - y1 - (y0 - y1 > 3 ? 1.5 : 0))} rx={Math.min(2, bar / 3)} />;
    })}</g>; })}</g>}
    {shown !== null && <line className="explore-crosshair" x1={x(shown)} x2={x(shown)} y1={top} y2={height - bottom} />}
    {slices.map((slice, i) => i % every === 0 && <text key={slice.start} x={x(i)} y={height - 6} textAnchor="middle" className="overview-axis">{short(slice)}</text>)}
  </svg>
    <div className="viz-hits" ref={hits} role="group" aria-label="Models over time" onKeyDown={keys} onMouseLeave={() => { setHover(null); tip.hide(); }}>{slices.map((slice, i) => <button key={slice.start} type="button" tabIndex={i === (cursor ?? slices.length - 1) ? 0 : -1} aria-haspopup="dialog"
      aria-label={`${name(slice)}: ${slice.saved ? full(whole(i)) : 'no saved usage'}`} style={{ left: left + i * slot, width: slot, top, height: plot }} onMouseMove={event => { setHover(i); tip.show(tipFor(i), { x: event.clientX, y: event.clientY }); }}
      onFocus={event => { setCursor(i); tip.show(tipFor(i), event.currentTarget.getBoundingClientRect()); }} onBlur={() => { setCursor(null); tip.hide(); }} onClick={() => details(i)} />)}</div>
  </div>;
}

/** A replay of the range. Each step adds one slice, and the models change places as their totals pass each other. */
function Race({ slices, series, name, text }: { slices: Slice[]; series: Series[]; name: (s: Slice) => string; text: (v: bigint | null) => string }) {
  const last = slices.length - 1;
  const [frame, setFrame] = useState(last);
  const [playing, setPlaying] = useState(false);
  const { focus, setFocus } = useHighlight();
  useEffect(() => { setFrame(last); setPlaying(false); }, [last]);
  useEffect(() => {
    if (!playing) return;
    if (frame >= last) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setFrame(now => now + 1), Math.max(160, Math.min(700, 7000 / slices.length)));
    return () => window.clearTimeout(timer);
  }, [playing, frame, last]);
  const now = Math.min(frame, last);
  const runners = series.map((s, index) => ({ s, index, sum: s.sum === null ? null : sumOf(s.values.slice(0, now + 1)) }));
  const ranked = [...runners].sort((a, b) => larger(a.sum, b.sum) || a.index - b.index);
  const max = ranked[0]?.sum ?? 0n;
  return <div className="model-race" style={{ '--race-ms': `${prefersReducedMotion() ? 0 : Math.max(160, Math.min(700, 7000 / slices.length))}ms` } as CSSProperties}>
    <p className="model-race-date" aria-live="off">{slices[now] && name(slices[now])}</p>
    <div className="model-race-field" style={{ height: runners.length * 40 }}>{runners.map(r => <div key={r.s.key} className="model-race-row viz-dimmable" data-race-row={r.s.key} data-tint={r.s.tool ? localLogToolTints[r.s.tool] : undefined} data-step={step(r.s.step)} data-other={r.s.tool ? undefined : ''}
      data-dim={relates(focus, r.s.key, r.s.tool) ? undefined : ''} onMouseEnter={() => setFocus(r.s.key)} onMouseLeave={() => setFocus(null)} style={{ transform: `translateY(${ranked.indexOf(r) * 40}px)` }}>
      <span><bdi>{r.s.name}</bdi>{r.s.tool && <span className="sr-only"> {localLogToolNames[r.s.tool]}</span>}</span><i style={{ width: `${max > 0n ? Number((r.sum ?? 0n) * 10_000n / max) / 100 : 0}%` }} /><b data-none={r.sum === null ? '' : undefined}>{text(r.sum)}</b></div>)}</div>
    <div className="model-race-controls"><Button variant="outline" onClick={() => { if (!playing && now >= last) setFrame(0); setPlaying(!playing); }} data-race-play>{playing ? 'Pause' : 'Replay'}</Button>
      <input type="range" min={0} max={Math.max(0, last)} value={now} aria-label="Replay position" aria-valuetext={slices[now] ? name(slices[now]) : ''} onChange={event => { setPlaying(false); setFrame(Number(event.target.value)); }} /></div>
  </div>;
}
