import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota } from '../contracts';
import { localLogToolNames, localLogToolTints } from '../local-tools';
import { FlowMap } from '../report/flow-map';
import { useHighlight } from '../viz';
import { addDays, at, slice, span, viewOf, weekdayNames, type Cube, type Dimension, type Filter, type Slice } from './cube';
import { gameOf } from './game';
import { CockpitContext, Panel, ink, named, useBox, useCockpit, type Cockpit as Value } from './kit';
import { Duel, Hero, Level, Models, Tiles, Timeline, Types } from './panels-a';
import { Badges, Board, Calendar, Dots, Ghost, Histogram, Left, Projects, Punch, Scale, Ticker } from './panels-b';
import './cockpit.css';

/** The filter of the whole page. The period and the tool of the report bar are its defaults. */
function useSelection(cube: Cube | null, days: number, tool: Filter['tool'], setTool: (tool: Filter['tool']) => void) {
  const [custom, setCustom] = useState<Omit<Filter, 'tool'> | null>(null);
  useEffect(() => { setCustom(null); }, [days]);
  const from = cube ? [addDays(cube.end, 1 - days), cube.start].sort().at(-1)! : '', to = cube?.end ?? '';
  const filter = useMemo<Filter>(() => ({ from, to, weekday: null, hour: null, model: null, project: null, ...custom, tool }), [from, to, custom, tool]);
  const touched = custom !== null && (filter.from !== from || filter.to !== to || filter.weekday !== null || filter.model !== null || filter.project !== null);
  const set = (patch: Partial<Filter>) => { if ('tool' in patch) setTool(patch.tool ?? null); const { tool: _tool, ...rest } = patch; const { tool: _now, ...now } = filter; setCustom({ ...now, ...rest }); };
  const sel = useMemo<Slice | null>(() => cube && slice(cube, filter), [cube, filter]);
  // The report below follows when the hand rests. A drag would ask it for every frame.
  const [rest, setRest] = useState(filter);
  useEffect(() => { const timer = window.setTimeout(() => setRest(filter), 220); return () => window.clearTimeout(timer); }, [filter]);
  const view = useMemo(() => cube && touched ? viewOf(cube, rest, slice(cube, rest)) : null, [cube, rest, touched]);
  // Models over time reads whole days, so it follows the dates and the tool only.
  const dated = useMemo(() => cube && touched ? (f => viewOf(cube, f, slice(cube, f)))({ ...rest, weekday: null, model: null, project: null }) : null, [cube, rest, touched]);
  return { filter, set, sel, touched, view, dated, reset: () => { setCustom(null); setTool(null); } };
}

function Chips() {
  const { filter, set, touched, reset, cube, sel } = useCockpit();
  const chips: [string, string, () => void, object][] = [];
  if (filter.tool) chips.push(['tool', localLogToolNames[filter.tool], () => set({ tool: null }), { 'data-tint': localLogToolTints[filter.tool] }]);
  if (filter.model) chips.push(['model', named(filter.model), () => set({ model: null }), ink(cube, filter.model, null)]);
  if (filter.project) chips.push(['project', named(filter.project), () => set({ project: null }), {}]);
  if (filter.weekday !== null) chips.push(['weekday', weekdayNames[filter.weekday]!, () => set({ weekday: null }), {}]);
  const text = (d: string) => new Date(at(d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return <div className="ck-chips" aria-label="Filters" role="group" data-cockpit-filters={chips.map(c => c[0]).join(' ')}><span className="ck-dates">{text(filter.from)}{filter.from !== filter.to && ` – ${text(filter.to)}`}<small>{sel.perDay.size} of {span(filter.from, filter.to)} days</small></span>{chips.map(([id, name, off, mark]) => <button key={id} type="button" {...mark} data-cockpit-chip={id} aria-label={`Remove ${name}`} onClick={off}><i aria-hidden="true" /><bdi>{name}</bdi><span aria-hidden="true">×</span></button>)}{(touched || chips.length > 0) && <button type="button" className="ck-link" data-cockpit-reset onClick={reset}>Reset</button>}</div>;
}

function MapPanel({ view, profiles, quotas }: { view: LocalUsageView } & Pick<Props, 'profiles' | 'quotas'>) {
  const { cube, sel } = useCockpit();
  const [ref, , height] = useBox<HTMLDivElement>();
  return <Panel id="map" title="Map" mark={!sel.splits.models ? 'Not split' : sel.partial ? 'Incomplete' : null}>{view.tools.length > 0 ? <div className="ck-map" ref={ref}><FlowMap key={sel.splits.models ? 'model' : 'project'} start={sel.splits.models ? 'model' : 'project'} view={view} profiles={profiles} quotas={quotas} dense={Math.max(160, height - 34)} slots={cube.slots} /></div> : <p className="ck-empty">No saved usage</p>}</Panel>;
}

export type Followed = { view: LocalUsageView | null; dated: LocalUsageView | null };
type Props = { cube: Cube; days: number; tool: Filter['tool']; setTool: (tool: Filter['tool']) => void; onFollow: (followed: Followed) => void; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>; active: boolean; onAccounts: () => void };
/** One screen of linked panels. A drag or a click in any of them filters all the others. */
export const Cockpit = memo(function Cockpit({ cube, days, tool, setTool, onFollow, profiles, quotas, active, onAccounts }: Props) {
  // The filter lives here, so a drag renders the cockpit and nothing under it.
  const { filter, set, sel, touched, reset, view, dated } = useSelection(cube, days, tool, setTool);
  useEffect(() => { onFollow({ view, dated }); }, [view, dated]);
  const [expanded, expand] = useState<string | null>(null);
  const { pin } = useHighlight();
  const game = useMemo(() => gameOf(cube), [cube]);
  const cache = useRef<{ cube: Cube; filter: Filter; map: Map<string, Slice> } | null>(null);
  const but = (...without: Dimension[]) => { if (!cache.current || cache.current.cube !== cube || cache.current.filter !== filter) cache.current = { cube, filter, map: new Map() }; const key = without.join(); let value = cache.current.map.get(key); if (!value) { value = slice(cube, filter, without); cache.current.map.set(key, value); } return value; };
  const map = useMemo(() => sel && viewOf(cube, filter, sel), [cube, filter, sel]);
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => { if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]') || event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [role="listbox"]')) return; if (expanded) expand(null); else if (pin === null && touched) reset(); else return; event.preventDefault(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, expanded, pin, touched]);
  if (!sel || !map) return null;
  const value: Value = { cube, filter, set, sel, but, game, expanded, expand, touched, reset };
  return <CockpitContext.Provider value={value}><div className="cockpit" data-cockpit data-cockpit-ready={cube.loaded === cube.wanted || undefined} data-expanded={expanded ?? undefined}>
    <Ticker /><Chips />
    <div className="ck-grid"><Hero /><Tiles /><Level /><Timeline /><Models />
      <MapPanel view={map} profiles={profiles} quotas={quotas} />
      <Board /><Duel /><Punch /><Dots /><Ghost /><Projects /><Types /><Histogram /><Scale /><Left profiles={profiles} quotas={quotas} onAccounts={onAccounts} /><Calendar /><Badges /></div>
  </div></CockpitContext.Provider>;
}, (a, b) => a.cube === b.cube && a.days === b.days && a.tool === b.tool && a.active === b.active && JSON.stringify(a.quotas) === JSON.stringify(b.quotas) && a.profiles.length === b.profiles.length && a.profiles.every((p, i) => p === b.profiles[i]));
