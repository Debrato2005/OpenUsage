import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import type { LocalSession, LocalUsagePeriod, LocalUsageRange, LocalUsageView } from '../contracts';
import { SearchIcon } from '../icons';
import { ScopeChoice, UnavailableHistory, scopeView, useLocalUsage } from '../local-usage';
import { localLogToolNames, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { ModelRows, ProjectRows } from '../report/usage-tables';
import { sessionKey } from '../report/session-field';
import { useDateFormat } from '../time-display';
import { Segmented, useHighlight, usePin } from '../viz';
import { useOpenDetail } from '../detail-panel';
import { ProjectExport, ProjectTable, useProjects } from '../projects/table';
import { useProjectSwitches } from '../projects/store';
import { ShareButton } from '../share';
import { at, type Facts } from '../stage/facts';
import type { Field } from '../stage/field';
import { inZone } from '../stage/kit';
import { points, timeline } from '../stage/pictures';
import type { Layout, Scope } from '../stage/scenes';
import { shared } from '../stage/side';
import { Stage } from '../stage/stage';
import { HourRows, PeriodRows, SessionRows, ToolKey, ToolRows } from './rows';
import './ledger.css';

type Rows = 'sessions' | 'hours' | 'days' | 'weeks' | 'months' | 'models' | 'projects' | 'tools';
const periods: Partial<Record<Rows, LocalUsagePeriod>> = { hours: 'hour', weeks: 'week', months: 'month' };
const HOUR = 3_600_000, POOL = 1200;
const none: LocalSession[] = [];
const noFacts: Facts = { days: new Map(), daysReady: false, hours: [], hoursReady: false, failed: false };

/** The first instant of a saved day in the zone of the view. Geometry only. */
function instant(date: string, zone: string) {
  const utc = at(date), local = Date.parse(`${new Date(utc).toLocaleString('sv-SE', { timeZone: zone }).replace(' ', 'T')}Z`);
  return utc - (local - utc);
}

type Props = { active: boolean; mode: 'picture' | 'rows'; picture: string; range: LocalUsageRange; view: LocalUsageView | null; failed: boolean; facts: Facts; tool: LocalLogTool | null; value?: boolean };
/** The records of this device: every session on one timeline, and the exact rows under it. */
export function Ledger({ active, mode, picture, range, view: saved, failed: broken, facts, tool, value = false }: Props) {
  const [choiceScope, setScope] = useState('combined');
  const scope = saved && saved.scope !== 'combined' ? saved.scope : choiceScope;
  const [choice, setChoice] = useState<Rows>('sessions');
  const [query, setQuery] = useState('');
  const [sought, setSought] = useState('');
  const [floor, setFloor] = useState(0);
  const [seen, setSeen] = useState<[number, number] | null>(null);
  const [moving, setMoving] = useState(false);
  const length = 'days' in range ? range.days : Math.round((at(range.until) - at(range.since)) / 86_400_000) + 1;
  // Hours cover at most 7 days. A longer range falls back to days (SC-021).
  const hourly = length > 0 && length <= 7, combined = scope === (saved?.scope ?? 'combined'), asked = choice === 'hours' && !hourly ? 'days' : choice, period = periods[asked] ?? 'day';
  const own = useMemo(() => saved && scopeView(saved, tool), [saved, tool]), one = useLocalUsage(active && !combined, range, 'day', scope);
  const view = combined ? own : one.view, failed = combined ? broken : one.failed, dated = !!view?.available && view.dated;
  const grouped = useLocalUsage(active && period !== 'day', range, period, scope), listing = period === 'day' ? view : grouped.view && scopeView(grouped.view, combined ? tool : null);
  // Rust gives at most 100 sessions of a range, and each day read gives the sessions of its day.
  const all = useMemo(() => { if (!view?.available) return none; const from = [...(combined && facts.daysReady ? [...facts.days.values()].flatMap(d => d.sessions).filter(s => tool === null || s.tool === tool) : []), ...view.sessions]; return [...new Map(from.map(s => [sessionKey(s), s])).values()]; }, [view, facts, combined, tool]);
  const largest = useMemo(() => all.reduce((m, s) => Math.max(m, Number(s.totalTokens)), 1), [all]), limit = floor === 0 ? 0n : BigInt(Math.round(largest ** (floor / 100)));
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean), zone = view?.timeZone ?? 'UTC';
  const list = useMemo(() => all.filter(s => BigInt(s.totalTokens) >= limit && words.every(word => `${s.project ?? ''} ${localLogToolNames[s.tool]} ${s.endUtc ? inZone(zone, { weekday: 'long', month: 'short', day: 'numeric' }).format(Date.parse(s.endUtc)) : ''}`.toLocaleLowerCase().includes(word))), [all, limit, query, zone]);
  const edge = useMemo<[number, number]>(() => view?.dated ? [instant(view.startDate, view.timeZone), instant(view.endDate, view.timeZone) + 24 * HOUR] : [0, 1], [view?.startDate, view?.endDate, view?.timeZone]);
  useEffect(() => { setSeen(null); }, [edge]);
  const [from, to] = seen ?? edge;
  const visible = useMemo(() => seen ? list.filter(s => s.endUtc !== null && Date.parse(s.endUtc) >= seen[0] && Date.parse(s.startUtc ?? s.endUtc) <= seen[1]) : list, [list, seen]);

  const { pin } = useHighlight(), { toggle } = usePin(), openDetail = useOpenDetail(), dates = useDateFormat();
  const slots = useRef(new Map<string, number>()), engine = useRef<Field | null>(null), host = useRef<HTMLDivElement>(null);
  const names = useMemo(() => { const cut = shared([...new Set(all.flatMap(s => s.project === null ? [] : [s.project]))]); return (key: string) => key.split(':').slice(2).join(':').slice(cut); }, [all]);
  const acts = useRef({ toggle, openDetail, dates }); acts.current = { toggle, openDetail, dates };
  const make = useMemo<((w: number, h: number) => Layout) | null>(() => {
    if (!view?.available || !view.dated) return null;
    const scope: Omit<Scope, 'w' | 'h'> = { view, previous: null, year: null, facts: noFacts, pin: null, tool: null, measure: picture === 'duration' ? picture : value ? 'value' : 'tokens', today: null, colour: 'tools', column: 'weekday', day: null, ink: () => 'other', hold: (_, own) => own, go: () => {},
      when: time => acts.current.dates.format(time), toggle: key => acts.current.toggle(key), select: () => {}, open: detail => acts.current.openDetail(detail), records: { list, from, to, slots: slots.current, pool: POOL, names } };
    return (w, h) => (picture === 'timeline' ? timeline : points)({ ...scope, w, h });
  }, [view, list, from, to, picture, value, names]);
  const inset = () => (host.current?.clientWidth ?? 0) < 700 ? 104 : 150, plot = () => Math.max(1, (host.current?.clientWidth ?? 1) - inset() - 24);
  const move = (a: number, b: number) => { const width = Math.max(3 * HOUR, Math.min(edge[1] - edge[0], b - a)); let start = a; if (start + width > edge[1]) start = edge[1] - width; if (start < edge[0]) start = edge[0]; setSeen(width >= edge[1] - edge[0] - 1000 ? null : [start, start + width]); return start; };
  const zoom = (factor: number, middle = .5) => { const width = Math.max(3 * HOUR, Math.min(edge[1] - edge[0], (to - from) * factor)), centre = from + (to - from) * middle; move(centre - width * middle, centre - width * middle + width); };
  const pan = (pixels: number) => { const ms = pixels / plot() * (to - from), start = move(from + ms, to + ms); engine.current?.shift(-(start - from) / (to - from) * plot()); };
  const latest = useRef({ zoom, pan }); latest.current = { zoom, pan };
  useEffect(() => {
    const node = host.current;
    if (!node || picture !== 'timeline') return;
    let rest = 0;
    const onWheel = (event: WheelEvent) => { event.preventDefault(); setMoving(true); window.clearTimeout(rest); rest = window.setTimeout(() => setMoving(false), 160); const box = node.getBoundingClientRect(); if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) latest.current.pan(event.deltaX); else latest.current.zoom(Math.exp(Math.max(-240, Math.min(240, event.deltaY)) * .0016), Math.max(0, Math.min(1, (event.clientX - box.left - inset()) / plot()))); };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => { node.removeEventListener('wheel', onWheel); window.clearTimeout(rest); };
  }, [picture, mode, make === null]);
  const drag = useRef<{ x: number; moved: number } | null>(null);
  const keys = (event: React.KeyboardEvent) => { if (picture !== 'timeline' || event.target !== event.currentTarget) return; const act = { '+': () => zoom(.6), '=': () => zoom(.6), '-': () => zoom(1 / .6), '0': () => setSeen(null), ...(seen && pin === null ? { Escape: () => setSeen(null) } : {}), ArrowLeft: () => pan(-plot() * .15), ArrowRight: () => pan(plot() * .15) }[event.key]; if (act) { event.preventDefault(); act(); } };

  // Without a switch that is on, the table shows only what the view itself reports.
  const named = !!useProjectSwitches(active)?.some(s => s.on) && dated;
  const projectTool = combined ? tool : null, projectRange = named && view ? { since: view.startDate, until: view.endDate, ...(view.scope !== 'combined' && { scope: view.scope }), ...(projectTool && { tool: projectTool }) } : null;
  const split = useProjects(active && mode === 'rows' ? projectRange : null);
  const ready = !!view?.available && (view.tools.length > 0 || view.sessions.length > 0);
  const options = ([['sessions', 'Sessions', (view?.sessions.length ?? 0) > 0 || all.length > 0], ['hours', 'Hours', dated && hourly], ['days', 'Days', dated], ['weeks', 'Weeks', dated], ['months', 'Months', dated], ['models', 'Models', true], ['projects', 'Projects', named || (view?.projects.length ?? 0) > 0], ['tools', 'Tools', true]] as [Rows, string, boolean][]).filter(([, , on]) => on).map(([id, name]) => [id, name] as [Rows, string]);
  const rows = options.some(([id]) => id === asked) ? asked : options[0]?.[0] ?? 'models', title = options.find(([id]) => id === rows)?.[1] ?? 'Models';
  const clock = inZone(zone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), where = `${clock.format(from)} – ${clock.format(to)}`;
  // The stage moves with the hand. The rows follow it when there is time.
  const listed = useDeferredValue(visible);
  const total = listed.reduce((sum, s) => sum + BigInt(s.totalTokens), 0n);
  const choose = saved?.scope === 'combined' && view && (view.scopes.length > 1 || !combined) ? <ScopeChoice view={view} scope={scope} onChange={setScope} /> : null;
  const search = all.length > 0 && <label className="ledger-search"><SearchIcon /><span className="sr-only">Filter sessions</span><input type="search" placeholder="Project, tool or day" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} /></label>;
  const sessions = mode === 'picture' || rows === 'sessions';
  const summary = (mode === 'rows' || seen) && <p data-ledger-where>{sessions && <b>{listed.length} {listed.length === 1 ? 'session' : 'sessions'}, {compactCount(total)} tokens</b>} {sessions && seen ? where : ''}</p>;
  return <section className="ledger" aria-label="This device" data-local-usage data-ready={ready || undefined} data-ledger={mode === 'rows' ? rows : picture} data-facts={combined && facts.daysReady ? 'ready' : undefined}>
    {failed && <p className="operation-error ledger-message" role="alert">OpenUsage could not read saved local usage. Try again.</p>}
    {!ready && choose && <div className="ledger-scope">{choose}</div>}
    {!view ? !failed && <p className="overview-dim ledger-message" role="status">Loading…</p> : !view.available ? <div className="ledger-message"><UnavailableHistory view={view} /></div> : !ready ? <div className="empty-state ledger-message"><h3>{view.dated ? 'No saved local usage for these dates' : 'No saved undated usage'}</h3></div> : mode === 'picture' ? !view.dated || !all.some(s => s.endUtc !== null) ? <><div className="ledger-scope">{choose}</div><p className="overview-dim ledger-message" role="status">{facts.daysReady || !combined ? 'No dated sessions' : 'Loading…'}</p></> :
      <div className="ledger-stage" ref={host} role="group" tabIndex={0} aria-label="Session timeline" data-ledger-window={seen ? `${Math.round(from)}:${Math.round(to)}` : 'all'} onKeyDown={keys}
        onPointerDown={event => { if (picture !== 'timeline' || event.button !== 0 || (event.target as Element).closest('button, input, label')) return; drag.current = { x: event.clientX, moved: 0 }; }}
        onPointerMove={event => { const d = drag.current; if (!d) return; const dx = event.clientX - d.x; d.x = event.clientX; d.moved += Math.abs(dx); if (d.moved > 4) { if (!moving) { setMoving(true); event.currentTarget.setPointerCapture(event.pointerId); } pan(-dx); } }}
        onPointerUp={() => { drag.current = null; setMoving(false); }} onPointerCancel={() => { drag.current = null; setMoving(false); }}>
        <Stage bare id={picture === 'timeline' ? 'timeline' : 'sessions'} make={make} hidden={false} flow={moving} option={picture} handle={engine}>
          <div className="ledger-tools">{summary}{choose}{search}<label>At least<input type="range" min={0} max={95} value={floor} aria-label="Smallest session" aria-valuetext={floor === 0 ? 'All sessions' : `${compactCount(limit)} tokens`} onChange={event => setFloor(Number(event.target.value))} /><output>{floor === 0 ? 'All' : compactCount(limit)}</output></label>
            {picture === 'timeline' && <div className="viz-segmented" role="group" aria-label="Zoom"><Button variant="ghost" aria-label="Zoom out" disabled={!seen} onClick={() => zoom(1 / .6)}>−</Button><Button variant="ghost" aria-label="Zoom in" onClick={() => zoom(.6)}>+</Button>{seen && <Button variant="ghost" data-ledger-fit onClick={() => setSeen(null)}>Fit</Button>}</div>}</div>
        </Stage>
      </div> :
      <section className="ledger-rows" aria-label="Rows" data-report-tables>
        <div className="ledger-rows-head"><Segmented label="Table" value={rows} options={options} onChange={setChoice} /><ToolKey view={view} />{choose}{!combined && view.dated && view.tools.length > 0 && <ShareButton scope={view.scope} />}{rows === 'sessions' && search}{rows === 'projects' && split.report && projectRange && <><label className="ledger-search"><SearchIcon /><span className="sr-only">Search projects</span><input type="search" placeholder="Project or tool" autoComplete="off" value={sought} onChange={event => setSought(event.target.value)} /></label><ProjectExport range={projectRange} /></>}{rows === 'sessions' && (seen || floor > 0) && <button type="button" className="deck-chip" data-ledger-all onClick={() => { setSeen(null); setFloor(0); }}><span>All sessions</span></button>}{summary}</div>
        <div role="region" aria-label={title} tabIndex={0} className="ledger-table" {...(rows === 'projects' ? { 'data-local-projects': '' } : rows === 'sessions' ? { 'data-local-sessions': '' } : {})}>
          {rows === 'sessions' ? <SessionRows view={view} sessions={listed} /> : rows === 'models' ? <ModelRows view={view} /> : rows === 'projects' ? split.report && projectRange ? <ProjectTable report={split.report} range={projectRange} query={sought} /> : named && !split.failed ? <p className="overview-dim ledger-message" role="status">Loading…</p> : <ProjectRows view={view} /> : rows === 'tools' ? <ToolRows view={view} /> : !listing ? <p className="overview-dim ledger-message" role="status">{grouped.failed ? 'Not available' : 'Loading…'}</p> : rows === 'hours' ? <HourRows view={listing} /> : <PeriodRows view={listing} period={rows === 'weeks' ? 'week' : rows === 'months' ? 'month' : 'day'} facts={combined ? facts : noFacts} />}
        </div>
      </section>}
  </section>;
}
