import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { invoke, type LinkedProject, type ProjectDetail, type ProjectPart, type ProjectRange, type ProjectRow, type ProjectsReport } from '../contracts';
import { Mark } from '../detail-panel';
import { dollars, monthDay } from '../local-usage';
import { localLogToolNames, type LocalLogTool } from '../local-tools';
import { SortTable, Tokens, Tool, largest, big } from '../report/usage-tables';
import { addDays, span } from '../stage/facts';
import { presentation } from '../presentation';
import { Modal } from './modal';
import { projectsChanged, useProjectsRevision } from './store';

const exact = new Intl.NumberFormat('en-US');
const na = 'Not available';
const count = (value: string | null) => value === null ? na : exact.format(BigInt(value));
const toolNames = (tools: LocalLogTool[]) => tools.map(t => localLogToolNames[t]).join(', ');
const days = (from: string, to: string) => from === to ? monthDay(from) : `${monthDay(from)} – ${monthDay(to)}`;
const named = (project: LinkedProject) => `${project.alias}, ${toolNames(project.tools)}`;
const signed = (value: string) => value.startsWith('-') ? `−${value.slice(1)}` : `+${value}`;
function change(row: ProjectRow) {
  if (row.changeTokens === null) return na;
  if (row.changeTokens === '0') return '0';
  const tokens = row.changeTokens.startsWith('-') ? `−${count(row.changeTokens.slice(1))}` : `+${count(row.changeTokens)}`;
  return row.changePercent === null ? tokens : `${tokens} (${signed(row.changePercent)}%)`;
}
const value = (row: ProjectRow) => row.estimatedValueUsdMicros === null ? na : <>{dollars(row.estimatedValueUsdMicros)}{!row.estimateComplete && <> <Mark>Incomplete</Mark></>}</>;

/** The exact Rust split of a range. The last one stays on screen until the next one is here. */
export function useProjects(range: ProjectRange | null) {
  const key = range && JSON.stringify(range), revision = useProjectsRevision();
  const [state, setState] = useState<{ key: string | null; report: ProjectsReport | null; failed: boolean }>({ key: null, report: null, failed: false });
  useEffect(() => {
    if (!key) return;
    let current = true;
    const load = () => void invoke('load_projects', JSON.parse(key) as ProjectRange)
      .then(report => { if (current) setState({ key, report, failed: false }); })
      .catch(() => { if (current) setState({ key, report: null, failed: true }); });
    load();
    window.addEventListener('openusage:scanned', load);
    return () => { current = false; window.removeEventListener('openusage:scanned', load); };
  }, [key, revision]);
  useEffect(() => {
    const hide = () => setState({ key: null, report: null, failed: false });
    window.addEventListener('openusage:names-hidden', hide);
    return () => window.removeEventListener('openusage:names-hidden', hide);
  }, []);
  return { report: state.report, failed: state.failed && state.key === key };
}

export function ProjectTable({ report, range, query }: { report: ProjectsReport; range: ProjectRange; query: string }) {
  const [open, setOpen] = useState<ProjectRow | null>(null);
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const rows = report.projects.filter(p => words.every(word => `${p.alias} ${toolNames(p.tools)}`.toLocaleLowerCase().includes(word)))
    .map(p => ({ ...p, key: p.id ?? 'unknown', mark: null, tool: p.tools[0] ?? null }));
  const max = largest(report.projects.map(p => p.tokens));
  // The rest without a project stays last in every order.
  const known = <T,>(row: ProjectRow, key: T) => row.id === null ? null : key;
  return <>
    <SortTable caption="Projects" rows={rows} initial={['tokens', -1]} columns={[
      { id: 'project', name: 'Project', header: true, sort: r => known(r, r.alias.toLocaleLowerCase()), cell: r => r.id === null ? r.alias : <button type="button" className="ledger-cell" aria-haspopup="dialog" onClick={() => setOpen(r)}><bdi>{r.alias}</bdi></button> },
      { id: 'tool', name: 'Tool', sort: r => known(r, toolNames(r.tools)), cell: r => r.tools.length ? <span className="project-tools">{r.tools.map(t => <Tool key={t} tool={t} />)}</span> : na },
      { id: 'sessions', name: 'Sessions', numeric: true, sort: r => r.sessions === null ? null : BigInt(r.sessions), cell: r => r.sessions ?? na },
      { id: 'tokens', name: 'Tokens', numeric: true, sort: r => known(r, BigInt(r.tokens)), cell: r => r.tool ? <Tokens tokens={r.tokens} max={max} tool={r.tool} /> : count(r.tokens) },
      { id: 'share', name: 'Share', numeric: true, sort: r => known(r, BigInt(r.tokens)), cell: r => `${r.sharePercent}%` },
      { id: 'value', name: 'Estimated value', numeric: true, sort: r => known(r, big(r.estimatedValueUsdMicros)), cell: value },
      { id: 'change', name: 'Change', numeric: true, sort: r => known(r, big(r.changeTokens)), cell: change },
    ]} />
    {open?.id && <ProjectDialog id={open.id} name={open.alias} range={range} onClose={() => setOpen(null)} />}
  </>;
}

function Parts({ caption, columns, rows }: { caption: string; columns: string[]; rows: ReactNode[][] }) {
  return <table className="project-parts"><caption>{caption}</caption>
    <thead><tr>{columns.map((name, i) => <th key={name} scope="col" data-numeric={i === columns.length - 1 ? '' : undefined}>{name}</th>)}</tr></thead>
    <tbody>{rows.map((cells, row) => <tr key={row}>{cells.map((cell, i) => <td key={i} data-numeric={i === cells.length - 1 ? '' : undefined}>{cell}</td>)}</tr>)}</tbody>
  </table>;
}
const parts = (rows: ProjectPart[], name: (part: string) => string) => rows.map(r => [r.name === null ? 'Unknown model' : name(r.name), count(r.tokens)]);

// More candidates than this need a search.
const LINKS = 5;
function ProjectDialog({ id, name, range, onClose }: { id: string; name: string; range: ProjectRange; onClose: () => void }) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState(false);
  const [alias, setAlias] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const revision = useProjectsRevision(), key = JSON.stringify(range), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let current = true;
    void invoke('load_project', { id, range: JSON.parse(key) as ProjectRange })
      .then(next => { if (current) { setDetail(next); setFailed(false); } }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [id, key, revision]);
  async function save(request: () => Promise<null>) {
    if (saving) return;
    setSaving(true); setProblem(false);
    try { await request(); projectsChanged(); if (alive.current) setAlias(null); }
    catch { if (alive.current) setProblem(true); }
    finally { if (alive.current) setSaving(false); }
  }
  const rename = (event: FormEvent) => { event.preventDefault(); const next = alias?.trim(); if (next) void save(() => invoke('rename_project', { id: detail?.row.id ?? id, alias: next })); };
  const row = detail?.row, length = span(range.since, range.until);
  const found = detail?.others.filter(other => named(other).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) ?? [];
  // The panel opens with its numbers, so nothing in it jumps.
  if (!detail && !failed) return null;
  return <Modal title={row?.alias ?? name} size="medium" close busy={saving} onClose={onClose}>
    {failed ? <p className="operation-error" role="alert">OpenUsage could not read this project. Try again.</p> : detail && row && <div className="project-detail">
      {alias === null ? <div><Button variant="outline" disabled={saving || presentation() === true} onClick={() => setAlias(row.alias)}>Rename</Button></div>
        : <form className="project-rename" onSubmit={rename}>
          <label htmlFor="project-name">Project name</label>
          <Input nativeInput id="project-name" autoFocus required maxLength={120} value={alias} disabled={saving} onChange={event => setAlias(event.target.value)} />
          <Button type="submit" disabled={saving || !alias.trim()}>Save</Button><Button type="button" variant="outline" disabled={saving} onClick={() => setAlias(null)}>Cancel</Button>
        </form>}
      {problem && <p className="operation-error" role="alert">OpenUsage could not save this change. Try again.</p>}
      <dl className="detail-rows">
        <dt>Dates</dt><dd>{days(range.since, range.until)}</dd>
        <dt>Tokens</dt><dd>{count(row.tokens)}</dd>
        <dt>Share</dt><dd>{row.sharePercent}%</dd>
        <dt>Change</dt><dd>{change(row)}{row.changeTokens !== null && ` from ${days(addDays(range.since, -length), addDays(range.since, -1))}`}</dd>
        <dt>Estimated value</dt><dd>{value(row)}</dd>
        <dt>Uncached input</dt><dd>{count(detail.inputTokens)}</dd>
        <dt>Output</dt><dd>{count(detail.outputTokens)}</dd>
        <dt>Cache reads</dt><dd>{count(detail.cacheReadTokens)}</dd>
        <dt>Cache writes</dt><dd>{count(detail.cacheWriteTokens)}</dd>
      </dl>
      <Parts caption="Tools" columns={['Tool', 'Tokens']} rows={parts(detail.tools, tool => localLogToolNames[tool as LocalLogTool] ?? tool)} />
      <Parts caption="Models" columns={['Model', 'Tokens']} rows={parts(detail.models, model => model)} />
      <Parts caption="Sessions" columns={['Tool', 'Dates', 'Tokens']} rows={detail.sessions.map(s => [localLogToolNames[s.tool], days(s.startDate, s.endDate), count(s.tokens)])} />
      <Parts caption="Days" columns={['Date', 'Tokens']} rows={detail.days.map(d => [days(d.startDate, d.endDate), count(d.tokens)])} />
      {detail.linked.length > 0 && <section><h3>Linked projects</h3><ul className="project-links">{detail.linked.map(other => <li key={other.id}>
        <Button variant="outline" disabled={saving} onClick={() => { void save(() => invoke('unlink_project', { id: other.id })); }}>Unlink {named(other)}</Button></li>)}</ul></section>}
      {detail.others.length > 0 && <section><h3>Same project under another name</h3>
        {detail.others.length > LINKS && <Input nativeInput type="search" aria-label="Find a project" placeholder="Find a project" value={query} onChange={event => setQuery(event.target.value)} />}
        <ul className="project-links">{found.slice(0, LINKS).map(other => <li key={other.id}>
          <Button variant="outline" disabled={saving} onClick={() => { void save(() => invoke('link_projects', { id: row.id ?? id, other: other.id })); }}>Link with {named(other)}</Button></li>)}</ul></section>}
    </div>}
  </Modal>;
}

/** The names leave the app only in a file that the person asks for (OU-PROJ-003). */
export function ProjectExport({ range }: { range: ProjectRange }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<{ fileName: string; directory: string } | null>(null);
  const save = (format: 'csv' | 'json') => {
    setSaving(true); setFailed(false);
    void invoke('export_projects', { format, range }).then(setSaved).catch(() => setFailed(true)).finally(() => setSaving(false));
  };
  const close = () => setOpen(false);
  return <>
    <button type="button" className="deck-chip" onClick={() => { setSaved(null); setFailed(false); setOpen(true); }}><span>Export projects</span></button>
    {open && <Modal title="Export projects" busy={saving} onClose={close} foot={saved ? <Button onClick={close}>Close</Button> : <>
      <Button variant="outline" disabled={saving} onClick={close}>Cancel</Button>
      <Button variant="outline" disabled={saving} onClick={() => save('json')}>Save JSON</Button>
      <Button disabled={saving} onClick={() => save('csv')}>Save CSV</Button>
    </>}>
      {saved ? <p role="status">Saved <strong>{saved.fileName}</strong><br />{saved.directory}</p> : <dl className="detail-rows">
        <dt>Dates</dt><dd>{days(range.since, range.until)}</dd>
        <dt>Fields</dt><dd>Project names, tools and token totals</dd>
        <dt>Folder</dt><dd>Downloads/OpenUsage</dd>
        <dt>Protection</dt><dd>Not encrypted</dd>
      </dl>}
      {failed && <p className="operation-error" role="alert">OpenUsage could not save the export. Check your Downloads folder and free space, then try again.</p>}
    </Modal>}
  </>;
}
