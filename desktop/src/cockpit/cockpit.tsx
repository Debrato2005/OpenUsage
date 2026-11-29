import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota } from '../contracts';
import { localLogToolNames, localLogToolTints } from '../local-tools';
import { useHighlight } from '../viz';
import { addDays, slice, span, viewOf, weekdayNames, type Cube, type Dimension, type Filter, type Slice } from './cube';
import { recordsOf } from './records';
import { CockpitContext, dayText, ink, named, useCockpit, type Cockpit as Value } from './kit';
import { Focus, Rank, Stats, Strip } from './focus';
import { Board, Explore, Left } from './views';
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
  const text = (d: string) => dayText(d, { month: 'short', day: 'numeric' });
  return <div className="st-chips" aria-label="Filters" role="group" data-cockpit-filters={chips.map(c => c[0]).join(' ')}><span className="st-dates">{text(filter.from)}{filter.from !== filter.to && ` – ${text(filter.to)}`}<small>{sel.perDay.size} of {span(filter.from, filter.to)} days</small></span>{chips.map(([id, name, off, mark]) => <button key={id} type="button" {...mark} data-cockpit-chip={id} aria-label={`Remove ${name}`} onClick={off}><i aria-hidden="true" /><bdi>{name}</bdi><span aria-hidden="true">×</span></button>)}{(touched || chips.length > 0) && <button type="button" className="st-link" data-cockpit-reset onClick={reset}>Reset</button>}</div>;
}

export type Followed = { view: LocalUsageView | null; dated: LocalUsageView | null };
type Props = { cube: Cube; days: number; tool: Filter['tool']; setTool: (tool: Filter['tool']) => void; onFollow: (followed: Followed) => void; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>; active: boolean; onAccounts: () => void };
/** The selection in eight numbers, one large chart and one view at a time. A drag or a click filters all of them. */
export const Cockpit = memo(function Cockpit({ cube, days, tool, setTool, onFollow, profiles, quotas, active, onAccounts }: Props) {
  // The filter lives here, so a drag renders the cockpit and nothing under it.
  const { filter, set, sel, touched, reset, view, dated } = useSelection(cube, days, tool, setTool);
  useEffect(() => { onFollow({ view, dated }); }, [view, dated]);
  const { pin } = useHighlight();
  const records = useMemo(() => recordsOf(cube), [cube]);
  const cache = useRef<{ cube: Cube; filter: Filter; map: Map<string, Slice> } | null>(null);
  const but = (...without: Dimension[]) => { if (!cache.current || cache.current.cube !== cube || cache.current.filter !== filter) cache.current = { cube, filter, map: new Map() }; const key = without.join(); let value = cache.current.map.get(key); if (!value) { value = slice(cube, filter, without); cache.current.map.set(key, value); } return value; };
  const map = useMemo(() => sel && viewOf(cube, filter, sel), [cube, filter, sel]);
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => { if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]') || event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [role="listbox"]')) return; if (pin === null && touched) { reset(); event.preventDefault(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, pin, touched]);
  if (!sel || !map) return null;
  const value: Value = { cube, filter, set, sel, but, records, touched, reset };
  return <CockpitContext.Provider value={value}><div className="cockpit" data-cockpit data-cockpit-ready={cube.loaded === cube.wanted || undefined}>
    <Chips /><Stats /><div className="st-main"><Focus /><Strip /></div>
    <div className="st-columns"><Rank /><Board /><Left profiles={profiles} quotas={quotas} onAccounts={onAccounts} /></div>
    <Explore view={map} profiles={profiles} quotas={quotas} />
  </div></CockpitContext.Provider>;
}, (a, b) => a.cube === b.cube && a.days === b.days && a.tool === b.tool && a.active === b.active && JSON.stringify(a.quotas) === JSON.stringify(b.quotas) && a.profiles.length === b.profiles.length && a.profiles.every((p, i) => p === b.profiles[i]));
