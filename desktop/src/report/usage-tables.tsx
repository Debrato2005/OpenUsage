import { useState, type ReactNode } from 'react';
import type { LocalUsageView } from '../contracts';
import { dollars } from '../local-usage';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { Segmented, matches, percentText, useHighlight, usePin } from '../viz';
import './charts.css';

const exact = new Intl.NumberFormat('en-US');
const na = 'Not available';
type Key = bigint | string | null;
type Column<R> = { id: string; name: string; sort: (row: R) => Key; cell: (row: R) => ReactNode; numeric?: boolean; header?: boolean };
type Row = { key: string; tool: LocalLogTool; mark: string; hook?: Record<string, string> };

// Missing values sort last in both directions.
function order(a: Key, b: Key, direction: 1 | -1) {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  return (a < b ? -1 : a > b ? 1 : 0) * direction;
}

function Tool({ tool }: { tool: LocalLogTool }) {
  return <span className="charts-table-tool" data-tint={localLogToolTints[tool]}><i aria-hidden="true" />{localLogToolNames[tool]}</span>;
}

/** Exact tokens with a bar in the tool tint. The bar width is the share of the largest row. */
function Tokens({ tokens, max, tool }: { tokens: string | null; max: bigint; tool: LocalLogTool }) {
  if (tokens === null) return <>{na}</>;
  const width = max > 0n ? Number(BigInt(tokens) * 10_000n / max) / 100 : 0;
  return <span className="charts-table-tokens"><span className="charts-table-bar" data-tint={localLogToolTints[tool]} aria-hidden="true"><i style={{ width: `${width}%` }} /></span>{exact.format(BigInt(tokens))}</span>;
}

function SortTable<R extends Row>({ caption, rows, columns, initial }: { caption: string; rows: R[]; columns: Column<R>[]; initial: [string, 1 | -1] }) {
  const [[by, direction], setSort] = useState(initial);
  const { focus, setFocus } = useHighlight();
  const { pin, toggle } = usePin();
  const column = columns.find(c => c.id === by) ?? columns[0]!;
  const sorted = rows.map((row, index) => ({ row, index })).sort((a, b) => order(column.sort(a.row), column.sort(b.row), direction) || a.index - b.index).map(x => x.row);
  const press = (c: Column<R>) => setSort(c.id === by ? [by, direction === 1 ? -1 : 1] : [c.id, c.numeric ? -1 : 1]);
  return <table data-report-table={caption}>
    <caption className="sr-only">{caption}</caption>
    <thead><tr>{columns.map(c => <th key={c.id} scope="col" aria-sort={c.id === by ? direction === 1 ? 'ascending' : 'descending' : undefined} data-numeric={c.numeric ? '' : undefined}>
      <button type="button" className="charts-sort" onClick={() => press(c)} data-report-sort={c.id}>{c.name}<span aria-hidden="true">{c.id === by ? direction === 1 ? '↑' : '↓' : ''}</span></button></th>)}</tr></thead>
    <tbody>{sorted.map(row => <tr key={row.key} className="viz-dimmable" data-dim={matches(focus, row.mark) ? undefined : ''} data-pinned={pin === row.mark || undefined} {...row.hook} onClick={() => toggle(row.mark)}
      onMouseEnter={() => setFocus(`tool:${row.tool}`)} onMouseLeave={() => setFocus(null)}>
      {columns.map(c => c.header ? <th key={c.id} scope="row">{c.cell(row)}</th> : <td key={c.id} data-numeric={c.numeric ? '' : undefined}>{c.cell(row)}</td>)}</tr>)}</tbody>
  </table>;
}

const big = (value: string | null) => value === null ? null : BigInt(value);
const largest = (values: (string | null)[]) => values.reduce((m, v) => v !== null && BigInt(v) > m ? BigInt(v) : m, 0n);
const sumOf = (values: (string | null)[]) => values.reduce((s, v) => s + (v === null ? 0n : BigInt(v)), 0n);

/** Sortable Models, Projects and Sessions tables with inline bars. */
export function UsageTables({ view }: { view: LocalUsageView }) {
  const options = [['models', 'Models'], ...(view.projects.length ? [['projects', 'Projects']] : []), ...(view.sessions.length ? [['sessions', 'Sessions']] : [])] as [string, string][];
  const [chosen, setChosen] = useState('models');
  const shown = options.some(([id]) => id === chosen) ? chosen : 'models';
  const name = options.find(([id]) => id === shown)![1];
  const when = (utc: string) => new Date(utc).toLocaleString('en-US', { timeZone: view.timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const tool: Column<Row> = { id: 'tool', name: 'Tool', sort: r => localLogToolNames[r.tool], cell: r => <Tool tool={r.tool} /> };

  const models = view.models.map(m => ({ ...m, key: `${m.tool}:${m.model}`, mark: `model:${m.tool}:${m.model}` }));
  const modelMax = largest(models.map(m => m.totalTokens)), modelSum = sumOf(models.map(m => m.totalTokens));
  const projects = view.projects.map(p => ({ ...p, key: `${p.tool}:${p.project}`, mark: `project:${p.tool}:${p.project}` }));
  const projectMax = largest(projects.map(p => p.totalTokens)), projectSum = sumOf(projects.map(p => p.totalTokens));
  const sessions = view.sessions.slice(0, 100).map((s, index) => ({ ...s, key: `${s.tool}:${s.key}:${index}`, mark: `session:${s.tool}:${s.key}`, hook: { 'data-local-session': s.tool } }));
  const sessionMax = largest(sessions.map(s => s.totalTokens)), sessionSum = sumOf(sessions.map(s => s.totalTokens));
  const share = (tokens: string | null, total: bigint) => tokens === null ? na : percentText(BigInt(tokens), total);

  return <section className="charts-tables local-models" aria-label="Usage tables" data-report-tables>
    <Segmented label="Table" value={shown} options={options} onChange={setChosen} data-report-table-choice="" />
    <div role="region" aria-label={name} className="charts-table-region" {...(shown === 'projects' ? { 'data-local-projects': '' } : shown === 'sessions' ? { 'data-local-sessions': '' } : {})}>
      {shown === 'models' && <SortTable caption="Models" rows={models} initial={['tokens', -1]} columns={[
        { id: 'model', name: 'Model', header: true, sort: r => r.model, cell: r => <bdi>{r.model}</bdi> }, tool,
        { id: 'tokens', name: 'Tokens', numeric: true, sort: r => big(r.totalTokens), cell: r => <Tokens tokens={r.totalTokens} max={modelMax} tool={r.tool} /> },
        { id: 'share', name: 'Share', numeric: true, sort: r => big(r.totalTokens), cell: r => share(r.totalTokens, modelSum) },
        { id: 'value', name: 'Estimated value', numeric: true, sort: r => big(r.estimatedValueUsdMicros), cell: r => r.estimatedValueUsdMicros === null ? na : dollars(r.estimatedValueUsdMicros) },
      ]} />}
      {shown === 'projects' && <SortTable caption="Projects" rows={projects} initial={['tokens', -1]} columns={[
        { id: 'project', name: 'Project', header: true, sort: r => r.project, cell: r => <bdi>{r.project}</bdi> }, tool,
        { id: 'sessions', name: 'Sessions', numeric: true, sort: r => BigInt(r.sessions), cell: r => r.sessions },
        { id: 'tokens', name: 'Tokens', numeric: true, sort: r => BigInt(r.totalTokens), cell: r => <Tokens tokens={r.totalTokens} max={projectMax} tool={r.tool} /> },
        { id: 'share', name: 'Share', numeric: true, sort: r => BigInt(r.totalTokens), cell: r => share(r.totalTokens, projectSum) },
      ]} />}
      {shown === 'sessions' && <SortTable caption="Sessions" rows={sessions} initial={['ended', -1]} columns={[
        { id: 'ended', name: 'Ended', header: true, sort: r => r.endUtc, cell: r => r.endUtc === null ? na : <time dateTime={r.endUtc}>{when(r.endUtc)}</time> }, tool,
        { id: 'project', name: 'Project', sort: r => r.project, cell: r => r.project === null ? na : <bdi>{r.project}</bdi> },
        { id: 'started', name: 'Started', sort: r => r.startUtc, cell: r => r.startUtc === null ? na : <time dateTime={r.startUtc}>{when(r.startUtc)}</time> },
        { id: 'tokens', name: 'Tokens', numeric: true, sort: r => BigInt(r.totalTokens), cell: r => <Tokens tokens={r.totalTokens} max={sessionMax} tool={r.tool} /> },
        { id: 'share', name: 'Share', numeric: true, sort: r => BigInt(r.totalTokens), cell: r => share(r.totalTokens, sessionSum) },
        { id: 'reasoning', name: 'Reasoning', numeric: true, sort: r => big(r.reasoningTokens), cell: r => r.reasoningTokens === null ? na : exact.format(BigInt(r.reasoningTokens)) },
        { id: 'value', name: 'Estimated value', numeric: true, sort: r => big(r.estimatedValueUsdMicros), cell: r => r.estimatedValueUsdMicros === null ? na : dollars(r.estimatedValueUsdMicros) },
      ]} />}
    </div>
  </section>;
}
