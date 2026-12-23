import { useState, type ReactNode } from 'react';
import type { LocalUsageView } from '../contracts';
import { dollars } from '../local-usage';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { percentText, useHighlight, usePin } from '../viz';
import './charts.css';

const exact = new Intl.NumberFormat('en-US');
const na = 'Not available';
type Key = bigint | string | null;
export type Column<R> = { id: string; name: string; sort: (row: R) => Key; cell: (row: R) => ReactNode; numeric?: boolean; header?: boolean };
// A row without a mark cannot be pinned.
export type Row = { key: string; tool: LocalLogTool | null; mark: string | null; hook?: Record<string, string> };

// Missing values sort last in both directions.
function order(a: Key, b: Key, direction: 1 | -1) {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  return (a < b ? -1 : a > b ? 1 : 0) * direction;
}

export function Tool({ tool }: { tool: LocalLogTool }) {
  return <span className="charts-table-tool" data-tint={localLogToolTints[tool]}><i aria-hidden="true" />{localLogToolNames[tool]}</span>;
}

/** Exact tokens with a bar in the tool tint. The bar width is the share of the largest row. */
export function Tokens({ tokens, max, tool }: { tokens: string | null; max: bigint; tool: LocalLogTool }) {
  if (tokens === null) return <>{na}</>;
  const width = max > 0n ? Number(BigInt(tokens) * 10_000n / max) / 100 : 0;
  return <span className="charts-table-tokens"><span className="charts-table-bar" data-tint={localLogToolTints[tool]} aria-hidden="true"><i style={{ width: `${width}%` }} /></span>{exact.format(BigInt(tokens))}</span>;
}

// A table draws this many rows, and one button adds more.
const STEP = 200;
export function SortTable<R extends Row>({ caption, rows, columns, initial }: { caption: string; rows: R[]; columns: Column<R>[]; initial: [string, 1 | -1] }) {
  const [most, setMost] = useState(STEP);
  const [[by, direction], setSort] = useState(initial);
  const { setFocus } = useHighlight();
  const { pin, toggle } = usePin();
  const column = columns.find(c => c.id === by) ?? columns[0]!;
  const sorted = rows.map((row, index) => ({ row, index })).sort((a, b) => order(column.sort(a.row), column.sort(b.row), direction) || a.index - b.index).map(x => x.row);
  const press = (c: Column<R>) => setSort(c.id === by ? [by, direction === 1 ? -1 : 1] : [c.id, c.numeric ? -1 : 1]);
  return <table data-report-table={caption}>
    <caption className="sr-only">{caption}</caption>
    <thead><tr>{columns.map(c => <th key={c.id} scope="col" aria-sort={c.id === by ? direction === 1 ? 'ascending' : 'descending' : undefined} data-numeric={c.numeric ? '' : undefined}>
      <button type="button" className="charts-sort" onClick={() => press(c)} data-report-sort={c.id}>{c.name}<span aria-hidden="true">{c.id === by ? direction === 1 ? '↑' : '↓' : ''}</span></button></th>)}</tr></thead>
    <tbody>{sorted.slice(0, most).map(row => <tr key={row.key} data-pinned={row.mark !== null && pin === row.mark || undefined} data-static={row.mark === null || undefined} {...row.hook} onClick={() => { if (row.mark !== null) toggle(row.mark); }}
      onMouseEnter={() => setFocus(row.mark)} onMouseLeave={() => setFocus(null)}>
      {columns.map(c => c.header ? <th key={c.id} scope="row">{c.cell(row)}</th> : <td key={c.id} data-numeric={c.numeric ? '' : undefined}>{c.cell(row)}</td>)}</tr>)}{sorted.length > most && <tr><td colSpan={columns.length}><button type="button" className="charts-sort" data-report-more onClick={() => setMost(most + STEP)}>Show {Math.min(STEP, sorted.length - most)} more of {exact.format(sorted.length)}</button></td></tr>}</tbody>
  </table>;
}

export const big = (value: string | null) => value === null ? null : BigInt(value);
export const largest = (values: (string | null)[]) => values.reduce((m, v) => v !== null && BigInt(v) > m ? BigInt(v) : m, 0n);
export const sumOf = (values: (string | null)[]) => values.reduce((s, v) => s + (v === null ? 0n : BigInt(v)), 0n);

export const share = (tokens: string | null, total: bigint) => tokens === null ? na : percentText(BigInt(tokens), total);
export const toolColumn = <R extends Row & { tool: LocalLogTool }>(): Column<R> => ({ id: 'tool', name: 'Tool', sort: r => localLogToolNames[r.tool], cell: r => <Tool tool={r.tool} /> });
export function ModelRows({ view }: { view: LocalUsageView }) {
  const models = view.models.map(m => ({ ...m, key: `${m.tool}:${m.model}`, mark: `model:${m.tool}:${m.model}` })), max = largest(models.map(m => m.totalTokens)), sum = sumOf(models.map(m => m.totalTokens));
  return <SortTable caption="Models" rows={models} initial={['tokens', -1]} columns={[
    { id: 'model', name: 'Model', header: true, sort: r => r.model, cell: r => <bdi>{r.model}</bdi> }, toolColumn(),
    { id: 'tokens', name: 'Tokens', numeric: true, sort: r => big(r.totalTokens), cell: r => <Tokens tokens={r.totalTokens} max={max} tool={r.tool} /> },
    { id: 'share', name: 'Share', numeric: true, sort: r => big(r.totalTokens), cell: r => share(r.totalTokens, sum) },
    { id: 'value', name: 'Estimated value', numeric: true, sort: r => big(r.estimatedValueUsdMicros), cell: r => r.estimatedValueUsdMicros === null ? na : dollars(r.estimatedValueUsdMicros) },
  ]} />;
}
export function ProjectRows({ view }: { view: LocalUsageView }) {
  const projects = view.projects.map(p => ({ ...p, key: `${p.tool}:${p.project}`, mark: `project:${p.tool}:${p.project}` })), max = largest(projects.map(p => p.totalTokens)), sum = sumOf(projects.map(p => p.totalTokens));
  return <SortTable caption="Projects" rows={projects} initial={['tokens', -1]} columns={[
    { id: 'project', name: 'Project', header: true, sort: r => r.project, cell: r => <bdi>{r.project}</bdi> }, toolColumn(),
    { id: 'sessions', name: 'Sessions', numeric: true, sort: r => BigInt(r.sessions), cell: r => r.sessions },
    { id: 'tokens', name: 'Tokens', numeric: true, sort: r => BigInt(r.totalTokens), cell: r => <Tokens tokens={r.totalTokens} max={max} tool={r.tool} /> },
    { id: 'share', name: 'Share', numeric: true, sort: r => BigInt(r.totalTokens), cell: r => share(r.totalTokens, sum) },
  ]} />;
}
