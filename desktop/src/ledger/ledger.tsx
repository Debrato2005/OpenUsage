import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../components/ui/button';
import type { LocalSession, LocalUsageDays, LocalUsagePeriod } from '../contracts';
import { useAccountSlot } from '../account-slots';
import { EntityDock } from '../entity';
import { SearchIcon } from '../icons';
import { ScopeChoice, UnavailableHistory, customRange, dateRanges, monthDay, useLocalUsage } from '../local-usage';
import { localLogToolNames } from '../local-tools';
import { compactCount } from '../overview-charts';
import { ModelRows, ProjectRows } from '../report/usage-tables';
import { sessionKey } from '../report/session-field';
import { useDateFormat } from '../time-display';
import { HighlightProvider, Segmented, TooltipProvider, useHighlight, usePin } from '../viz';
import { useOpenDetail } from '../detail-panel';
import { ShareButton } from '../share';
import { at, useFacts } from '../stage/facts';
import { useRange } from '../stage/range';
import type { Field } from '../stage/field';
import { inZone, type Scope, type SceneId } from '../stage/scenes';
import { shared } from '../stage/side';
import { Stage } from '../stage/stage';
import { YearStrip } from '../stage/strip';
import { HourRows, PeriodRows, SessionRows, ToolKey, ToolRows } from './rows';
import './ledger.css';

type Dates = LocalUsageDays | 'custom';
type Rows = 'sessions' | 'hours' | 'days' | 'weeks' | 'months' | 'models' | 'projects' | 'tools';
const pictures = [['timeline', 'Timeline'], ['tokens', 'Tokens'], ['duration', 'Duration'], ['value', 'Value']] as const;
const periods: Partial<Record<Rows, LocalUsagePeriod>> = { hours: 'hour', weeks: 'week', months: 'month' };
const HOUR = 3_600_000, POOL = 1200;
const none: LocalSession[] = [];

/** The first instant of a saved day in the zone of the view. Geometry only. */
function instant(date: string, zone: string) {
  const utc = at(date), local = Date.parse(`${new Date(utc).toLocaleString('sv-SE', { timeZone: zone }).replace(' ', 'T')}Z`);
  return utc - (local - utc);
}

export function Ledger(props: { active: boolean; source: ReactNode }) {
  return <TooltipProvider><HighlightProvider><Device {...props} /></HighlightProvider></TooltipProvider>;
}

/** The records of this device: every session on one timeline, and the rows under it. Overview draws sums, and this page lists. */
function Device({ active, source }: { active: boolean; source: ReactNode }) {
  const [days, setDays] = useState<Dates>(30);
  const [custom, setCustom] = useState({ start: '', end: '' });
  const [scope, setScope] = useState('combined');
  const [choice, setChoice] = useState<Rows>('sessions');
  const [picture, setPicture] = useState<string>('timeline');
  const [query, setQuery] = useState('');
  const [floor, setFloor] = useState(0);
  const [seen, setSeen] = useState<[number, number] | null>(null);
  const [moving, setMoving] = useState(false);
  const range = days === 'custom' ? customRange(custom.start, custom.end) : { days };
  const length = !range ? 0 : 'days' in range ? range.days : Math.round((at(range.until) - at(range.since)) / 86_400_000) + 1;
  // Hours cover at most 7 days. A longer range falls back to days (SC-021).
  const hourly = length > 0 && length <= 7, combined = scope === 'combined', asked = choice === 'hours' && !hourly ? 'days' : choice, period = periods[asked] ?? 'day';
  // Dates that are not valid keep the last valid ones, and the page says so.
  const good = useRef(range ?? { days: 30 as LocalUsageDays }); if (range) good.current = range;
  const whole = useRange(active && combined, good.current), one = useLocalUsage(active && !combined, range, 'day', scope);
  const view = combined ? whole.view : one.view, failed = combined ? whole.failed : one.failed, dated = !!view?.available && view.dated;
  const grouped = useLocalUsage(active && period !== 'day', range, period, scope), listing = period === 'day' ? view : grouped.view;
  const { view: year } = useLocalUsage(active && combined, { days: 365 }, 'day', 'combined', true);
  const facts = useFacts(active && combined && dated, view, year, { days: true, hours: false });
  // Rust gives at most 100 sessions of a range, and each day read gives the sessions of its day.
  const all = useMemo(() => { if (!view?.available) return none; const from = [...(combined && facts.daysReady ? [...facts.days.values()].flatMap(d => d.sessions) : []), ...view.sessions]; return [...new Map(from.map(s => [sessionKey(s), s])).values()]; }, [view, facts, combined]);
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
  const stage = useMemo<Omit<Scope, 'w' | 'h'> | null>(() => view?.available && view.dated ? { view, year: null, facts: { days: new Map(), daysReady: false, hours: [], hoursReady: false, failed: false }, pin: null, tool: null, by: 'model', side: 'model', measure: picture === 'duration' || picture === 'value' ? picture : 'tokens', today: null, ink: () => 'other', profiles: [], quotas: {}, gate: null, now: 0,
    when: time => acts.current.dates.format(time), toggle: key => acts.current.toggle(key), select: () => {}, open: detail => acts.current.openDetail(detail), records: { list, from, to, slots: slots.current, pool: POOL, names } } : null, [view, list, from, to, picture, names]);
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
  }, [picture, stage === null]);
  const drag = useRef<{ x: number; moved: number } | null>(null);
  const keys = (event: React.KeyboardEvent) => { if (picture !== 'timeline' || event.target !== event.currentTarget) return; const act = { '+': () => zoom(.6), '=': () => zoom(.6), '-': () => zoom(1 / .6), '0': () => setSeen(null), ...(seen && pin === null ? { Escape: () => setSeen(null) } : {}), ArrowLeft: () => pan(-plot() * .15), ArrowRight: () => pan(plot() * .15) }[event.key]; if (act) { event.preventDefault(); act(); } };

  const openCustom = () => { if (view && !custom.start) setCustom({ start: view.startDate, end: view.endDate }); setDays('custom'); };
  const ready = !!view?.available && (view.tools.length > 0 || view.sessions.length > 0), placed = !scope.startsWith('unplaced:');
  const options = ([['sessions', 'Sessions', (view?.sessions.length ?? 0) > 0 || all.length > 0], ['hours', 'Hours', dated && hourly], ['days', 'Days', dated], ['weeks', 'Weeks', dated], ['months', 'Months', dated], ['models', 'Models', true], ['projects', 'Projects', (view?.projects.length ?? 0) > 0], ['tools', 'Tools', true]] as [Rows, string, boolean][]).filter(([, , on]) => on).map(([id, name]) => [id, name] as [Rows, string]);
  const rows = options.some(([id]) => id === asked) ? asked : options[0]?.[0] ?? 'models', title = options.find(([id]) => id === rows)?.[1] ?? 'Models';
  // The dock reads entities from a view. A pinned session brings the sessions around it, because a year has too many to relate.
  const world = useMemo(() => { if (!view?.available) return { view: null, profiles: [], quotas: {} }; const i = pin?.startsWith('session:') ? all.findIndex(s => sessionKey(s) === pin) : -1; if (i < 0) return { view: { ...view, sessions: view.sessions.slice(0, 60) }, profiles: [], quotas: {} }; const own = all[i]!, mates = all.filter(s => s.tool === own.tool && s.project === own.project), k = mates.indexOf(own); return { view: { ...view, sessions: mates.slice(Math.max(0, k - 24), k + 25) }, profiles: [], quotas: {} }; }, [view, all, pin]);
  const where = view && (seen ? `${inZone(zone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(from)} – ${inZone(zone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(to)}` : view.dated ? `${monthDay(view.startDate)} – ${monthDay(view.endDate)}` : 'No date');
  // The stage moves with the hand. The rows follow it when there is time.
  const listed = useDeferredValue(visible);
  const slot = useAccountSlot('workspace-tools');
  const total = listed.reduce((sum, s) => sum + BigInt(s.totalTokens), 0n);
  return <section className="overview-dashboard deck ledger" aria-label="This device" data-local-usage data-ready={ready || undefined} data-ledger={rows} data-facts={facts.daysReady ? 'ready' : undefined}>
    {slot && active && ready && view!.dated && view!.tools.length > 0 && createPortal(<ShareButton scope={view!.scope} />, slot)}
    <header className="deck-bar ledger-bar">{source}
      {placed && <Segmented label="Dates" value={days} options={[...dateRanges, ['custom', 'Custom']] as [Dates, string][]} onChange={value => value === 'custom' ? openCustom() : setDays(value)} />}
      {days === 'custom' && placed && <div className="local-date-range" role="group" aria-label="Custom dates">
        <label>From<input type="date" value={custom.start} max={custom.end || undefined} onChange={e => setCustom({ ...custom, start: e.target.value })} /></label>
        <label>To<input type="date" value={custom.end} min={custom.start || undefined} onChange={e => setCustom({ ...custom, end: e.target.value })} /></label>
        {!range && <p className="operation-error" role="alert">Choose a start and an end at most 366 days apart.</p>}
      </div>}
      <div className="deck-tools">{view && <ScopeChoice view={view} scope={scope} onChange={setScope} />}
        {all.length > 0 && <label className="ledger-search"><SearchIcon /><span className="sr-only">Filter sessions</span><input type="search" placeholder="Project, tool or day" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} /></label>}
      </div>
    </header>
    {failed && <p className="operation-error ledger-message" role="alert">OpenUsage could not read saved local usage. Try again.</p>}
    {!view ? !failed && <p className="overview-dim ledger-message" role="status">Loading…</p> : !view.available ? <div className="ledger-message"><UnavailableHistory view={view} /></div> : !ready ? <div className="empty-state ledger-message"><h3>{view.dated ? 'No saved local usage for these dates' : 'No saved undated usage'}</h3></div> : <>
      {view.dated && all.some(s => s.endUtc !== null) && <div className="deck-stage ledger-stage" ref={host} role="group" tabIndex={0} aria-label="Session timeline" data-ledger-window={seen ? `${Math.round(from)}:${Math.round(to)}` : 'all'} onKeyDown={keys}
        onPointerDown={event => { if (picture !== 'timeline' || event.button !== 0 || (event.target as Element).closest('button, input, label')) return; drag.current = { x: event.clientX, moved: 0 }; }}
        onPointerMove={event => { const d = drag.current; if (!d) return; const dx = event.clientX - d.x; d.x = event.clientX; d.moved += Math.abs(dx); if (d.moved > 4) { if (!moving) { setMoving(true); event.currentTarget.setPointerCapture(event.pointerId); } pan(-dx); } }}
        onPointerUp={() => { drag.current = null; setMoving(false); }} onPointerCancel={() => { drag.current = null; setMoving(false); }}>
        <Stage id={(picture === 'timeline' ? 'timeline' : 'sessions') as Exclude<SceneId, 'accounts'>} scope={stage} hidden={false} drag={moving} option={picture} options={pictures} onOption={setPicture} pool={POOL} handle={engine}>
          <div className="ledger-tools"><label>At least<input type="range" min={0} max={95} value={floor} aria-label="Smallest session" aria-valuetext={floor === 0 ? 'All sessions' : `${compactCount(limit)} tokens`} onChange={event => setFloor(Number(event.target.value))} /><output>{floor === 0 ? 'All' : compactCount(limit)}</output></label>
            {picture === 'timeline' && <div className="viz-segmented" role="group" aria-label="Zoom"><Button variant="ghost" aria-label="Zoom out" disabled={!seen} onClick={() => zoom(1 / .6)}>−</Button><Button variant="ghost" aria-label="Zoom in" onClick={() => zoom(.6)}>+</Button>{seen && <Button variant="ghost" data-ledger-fit onClick={() => setSeen(null)}>Fit</Button>}</div>}</div>
        </Stage>
      </div>}
      <section className="ledger-rows" aria-label="Rows" data-report-tables>
        <div className="ledger-rows-head"><Segmented label="Table" value={rows} options={options} onChange={setChoice} /><ToolKey view={view} /><p data-ledger-where><b>{rows === 'sessions' ? `${listed.length} ${listed.length === 1 ? 'session' : 'sessions'}, ${compactCount(total)} tokens` : ''}</b> {rows === 'sessions' ? where : view.dated ? `${monthDay(view.startDate)} – ${monthDay(view.endDate)}` : ''}</p></div>
        <div role="region" aria-label={title} tabIndex={0} className="ledger-table" {...(rows === 'projects' ? { 'data-local-projects': '' } : rows === 'sessions' ? { 'data-local-sessions': '' } : {})}>
          {rows === 'sessions' ? <SessionRows view={view} sessions={listed} /> : rows === 'models' ? <ModelRows view={view} /> : rows === 'projects' ? <ProjectRows view={view} /> : rows === 'tools' ? <ToolRows view={view} /> : !listing ? <p className="overview-dim ledger-message" role="status">{grouped.failed ? 'Not available' : 'Loading…'}</p> : rows === 'hours' ? <HourRows view={listing} /> : <PeriodRows view={listing} period={rows === 'weeks' ? 'week' : rows === 'months' ? 'month' : 'day'} facts={facts} />}
        </div>
      </section>
      <div className="deck-dock"><EntityDock world={world} active={active} /></div>
      {combined && year?.dated && view.dated && <YearStrip year={year} tool={null} from={view.startDate} to={view.endDate} onRange={(start, end) => { setCustom({ start, end }); setDays('custom'); }} onDrag={setMoving} onReset={() => setDays(30)} />}
    </>}
  </section>;
}
