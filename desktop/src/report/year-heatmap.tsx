import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { LocalUsageView } from '../contracts';
import { DetailLink, Mark, useOpenDetail } from '../detail-panel';
import { scopeView, useLocalUsage } from '../local-usage';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { useUnit } from '../stage/measure';
import { TipRow, TipTitle, useTooltip } from '../viz';
import './charts.css';

const utcDay = (date: string) => new Date(`${date}T00:00:00Z`);
const isoDay = (value: Date) => value.toISOString().slice(0, 10);
const addDays = (date: string, days: number) => { const d = utcDay(date); d.setUTCDate(d.getUTCDate() + days); return isoDay(d); };
const longDate = (date: string) => utcDay(date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const compare = (a: bigint, b: bigint) => a < b ? -1 : a > b ? 1 : 0;

/** Five ramp levels from the quantiles of the values above zero. Null is no saved usage, and a saved zero is level 0. */
export function rampLevels(values: bigint[]) {
  const sorted = values.filter(v => v > 0n).sort(compare);
  // A value above cut q is in level q + 2.
  const cuts = sorted.length ? [1, 2, 3, 4].map(q => sorted[Math.max(0, Math.ceil(q * sorted.length / 5) - 1)]!) : [];
  const level = (value: bigint | null) => value === null ? null : value === 0n ? 0 : 1 + cuts.filter(cut => value > cut).length;
  // The least value in a level, for the slider label.
  const floor = (at: number) => at <= 1 ? 1n : cuts[at - 2]! + 1n;
  return { level, floor, any: sorted.length > 0 };
}

/** The ramp key: an outline for no saved usage, then levels 0 to 5. */
export function RampKey() {
  return <span className="charts-ramp-key" aria-hidden="true"><span>Less</span><i data-level="none" />{[0, 1, 2, 3, 4, 5].map(l => <i key={l} data-level={l} />)}<span>More</span></span>;
}

const weekdayRows = ['Mon', '', 'Wed', '', 'Fri', '', ''];

/** The 365-day calendar heatmap with a threshold slider. */
export function YearHeatmap({ active, tool, priced }: { active: boolean; tool: LocalLogTool | null; priced?: LocalUsageView | null | undefined }) {
  const { view: own, failed } = useLocalUsage(active && priced === undefined, { days: 365 }, 'day');
  const loaded = priced === undefined ? own : priced;
  if (failed && !loaded && priced === undefined) return <section className="charts-chart" aria-label="Tokens per day for a year"><p className="overview-dim">Not available</p></section>;
  if (!loaded) return null;
  return <Calendar view={scopeView(loaded, tool)} />;
}

function Calendar({ view }: { view: LocalUsageView }) {
  const u = useUnit();
  const tip = useTooltip();
  const open = useOpenDetail();
  const heading = useId();
  const grid = useRef<HTMLDivElement>(null);
  const [least, setLeast] = useState(0);
  const [cursor, setCursor] = useState<number | null>(null);
  const tools = view.tools.map(t => t.tool);
  const saved = new Map<string, Map<LocalLogTool, bigint>>();
  for (const b of view.buckets) {
    if (b.startDate < view.startDate || b.startDate > view.endDate) continue;
    const parts = saved.get(b.startDate) ?? new Map<LocalLogTool, bigint>();
    parts.set(b.tool, (parts.get(b.tool) ?? 0n) + BigInt(b.totalTokens));
    saved.set(b.startDate, parts);
  }
  const totalOf = (date: string) => { const parts = saved.get(date); return parts ? [...parts.values()].reduce((s, v) => s + v, 0n) : null; };
  const ramp = rampLevels([...saved.keys()].map(date => totalOf(date)!));
  // 53 weeks that start on Monday. The last week holds the end date.
  const lastMonday = addDays(view.endDate, -((utcDay(view.endDate).getUTCDay() + 6) % 7));
  const first = addDays(lastMonday, -52 * 7);
  const cells = Array.from({ length: 53 * 7 }, (_, index) => {
    const date = addDays(first, index);
    const inRange = date >= view.startDate && date <= view.endDate;
    const total = inRange ? totalOf(date) : null;
    return { date, inRange, total, level: ramp.level(total) };
  });
  const months = cells.filter((c, index) => index % 7 === 0 && (index === 0 ? false : c.date.slice(0, 7) !== cells[index - 7]!.date.slice(0, 7)))
    .map(c => ({ week: cells.indexOf(c) / 7, name: utcDay(c.date).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }) }));
  const rows = (date: string) => tools.map(t => ({ tool: t, tokens: saved.get(date)?.get(t) ?? null }));
  const tipFor = (cell: (typeof cells)[number]) => <>
    <TipTitle>{longDate(cell.date)}</TipTitle>
    {rows(cell.date).map(r => <TipRow key={r.tool} tint={localLogToolTints[r.tool]} name={localLogToolNames[r.tool]} value={r.tokens === null ? 'Not available' : u.exact(r.tokens)} />)}
    <TipRow strong name="Total" value={cell.total === null ? 'Not available' : u.exact(cell.total)} />
  </>;
  const details = (cell: (typeof cells)[number]) => open({ label: `${longDate(cell.date)} details`, title: longDate(cell.date), content: <dl className="detail-rows">
    {rows(cell.date).map(r => <span className="detail-row-pair" key={r.tool}><dt>{localLogToolNames[r.tool]}</dt><dd>{r.tokens === null ? 'Not available' : u.exact(r.tokens)}</dd></span>)}
    <dt>Total</dt><dd>{cell.total === null ? 'Not available' : u.exact(cell.total)}</dd>
    <dt>Level</dt><dd>{cell.level === null ? 'No saved usage' : `${cell.level} of 5`}</dd>
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd>
    <dt>Time zone</dt><dd>{view.timeZone}</dd>
  </dl> });
  const inRange = cells.map((c, index) => c.inRange ? index : -1).filter(index => index >= 0);
  const roving = cursor ?? inRange.at(-1) ?? 0;
  const keys = (event: KeyboardEvent) => {
    const move = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (move === undefined) return;
    event.preventDefault();
    let next = roving + move;
    if (!cells[next]?.inRange) next = roving;
    setCursor(next);
    grid.current?.querySelector<HTMLButtonElement>(`[data-year-day="${cells[next]!.date}"]`)?.focus();
  };
  const where = <><dt>Dates</dt><dd>{view.startDate} to {view.endDate}, days in {view.timeZone}</dd><dt>Source</dt><dd>Saved local log totals on this device</dd></>;
  const busiest = view.busiestDay;
  const levelText = least === 0 ? 'All days' : `${u.compact(ramp.floor(least))}+ ${u.word}`;
  return <section className="charts-chart charts-year charts-ramp" aria-labelledby={heading} data-year-heatmap>
    <div className="charts-chart-head">
      <h3 id={heading}>{u.Word} per day, {view.startDate} to {view.endDate}{u.missing && <Mark>Incomplete</Mark>}</h3>
      <label className="charts-threshold">Highlight days at least
        <input type="range" min={0} max={5} step={1} value={least} onChange={event => setLeast(Number(event.target.value))} aria-valuetext={levelText} data-year-threshold />
        <output>{levelText}</output></label>
    </div>
    <div className="charts-year-frame">
      <div className="charts-year-months" aria-hidden="true">{months.map(m => <span key={`${m.week}:${m.name}`} style={{ gridColumn: `${m.week + 1} / span 4` }}>{m.name}</span>)}</div>
      <div className="charts-year-days" aria-hidden="true">{weekdayRows.map((name, index) => <span key={index}>{name}</span>)}</div>
      <div className="charts-year-grid" ref={grid} role="group" aria-label="Days" onKeyDown={keys} onMouseLeave={() => tip.hide()}>
        {cells.map((cell, index) => cell.inRange
          ? <button key={cell.date} type="button" className="charts-year-cell" data-year-day={cell.date} data-level={cell.level ?? 'none'} data-empty={cell.level === null ? '' : undefined}
            data-dim={least > 0 && (cell.level ?? -1) < least ? '' : undefined} tabIndex={index === roving ? 0 : -1} aria-haspopup="dialog"
            aria-label={cell.total === null ? `${longDate(cell.date)}: ${u.gaps?.has(cell.date) ? 'Not available' : 'no saved usage'}` : `${longDate(cell.date)}: ${u.exact(cell.total)} ${u.word}`}
            onMouseEnter={event => tip.show(tipFor(cell), event.currentTarget.getBoundingClientRect())}
            onFocus={event => { setCursor(index); tip.show(tipFor(cell), event.currentTarget.getBoundingClientRect()); }}
            onBlur={() => tip.hide()} onClick={() => details(cell)} />
          : <span key={cell.date} className="charts-year-cell" data-outside="" />)}
      </div>
    </div>
    <div className="charts-chart-foot">
      <p className="charts-summary" data-year-summary>
        <DetailLink label={`Active days: ${view.activeDays ?? 'Not available'}`} details={<dl className="detail-rows"><dt>Active days</dt><dd>{view.activeDays ?? 'Not available'}, the days with saved usage</dd>{where}</dl>}>
          <b>{view.activeDays ?? 'Not available'}</b> active days</DetailLink>
        <DetailLink label={`Longest streak: ${view.longestStreakDays ?? 'Not available'} days`} details={<dl className="detail-rows"><dt>Longest streak</dt><dd>{view.longestStreakDays ?? 'Not available'} days in a row with saved usage</dd>{where}</dl>}>
          <b>{view.longestStreakDays ?? 'Not available'}</b> day streak</DetailLink>
        <DetailLink label={busiest ? `Busiest day: ${busiest.date}, ${u.exact(BigInt(busiest.totalTokens))} ${u.word}` : 'Busiest day: Not available'} details={<dl className="detail-rows"><dt>Busiest day</dt><dd>{busiest ? `${busiest.date}, ${u.exact(BigInt(busiest.totalTokens))} ${u.word}` : 'Not available'}</dd>{where}</dl>}>
          Busiest <b>{busiest ? utcDay(busiest.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : 'Not available'}</b>{busiest && <> · {u.compact(BigInt(busiest.totalTokens))}</>}</DetailLink>
      </p>
      <RampKey />
    </div>
    <div className="sr-only"><table><caption>{u.Word} per day with saved usage</caption><thead><tr><th scope="col">Date</th>{tools.map(t => <th key={t} scope="col">{localLogToolNames[t]}</th>)}<th scope="col">Total</th></tr></thead>
      <tbody>{cells.filter(c => c.total !== null).map(c => <tr key={c.date}><th scope="row">{c.date}</th>{rows(c.date).map(r => <td key={r.tool}>{r.tokens === null ? 'Not available' : u.exact(r.tokens)}</td>)}<td>{u.exact(c.total!)}</td></tr>)}</tbody></table></div>
  </section>;
}
