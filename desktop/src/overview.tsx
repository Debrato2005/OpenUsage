import type { AccountAction } from './account-actions';
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './components/ui/button';
import type { LocalLogsView, ProfileRecord } from './contracts';
import './overview.css';
import { useOpenDetail } from './detail-panel';
import { useDateFormat } from './time-display';
import { ArrowIcon, PlusIcon } from './icons';
import { LocalUsed, customRange, monthDay, scopeView, useLocalUsage } from './local-usage';
import { allTools, localLogToolNames, localLogToolTints, providerConnectionFor, providerConnectionNames, type LocalLogTool } from './local-tools';
import type { LocalUsageDays, LocalUsageRange, LocalUsageView } from './contracts';
import { ShareButton } from './share';
import { StatStrip } from './overview-strip';
import { TokenTypes } from './report/token-types';
import { Rhythm } from './report/rhythm';
import { YearHeatmap } from './report/year-heatmap';
import { Monthly } from './report/monthly';
import { accountKey, gatedTool } from './report/flow-map';
import { Ledger } from './ledger/ledger';
import { ModelRiver } from './report/model-river';
import { Sunburst, sessionKey } from './report/session-field';
import { QuotaCompare } from './quota-compare';
import { DayClock } from './report/day-clock';
import { QuotaLines, ResetTrack } from './report/limit-charts';
import { EntityDock, Find, type World } from './entity';
import { useAccountSlot } from './account-slots';
import { useAccountReadings } from './accounts/readings';
import { HighlightProvider, Segmented, Tall, TooltipProvider, useHighlight, usePin, useTooltip } from './viz';
import { SceneBar, useWheel } from './stage/bar';
import { UnitContext, pricedSessions, tokenUnit, valued, valueUnit } from './stage/measure';
import { narrow, span, useFacts } from './stage/facts';
import { useRange } from './stage/range';
import { type By, type MapColumn, type MapRow, type SceneId, type Scope } from './stage/scenes';
import { Side } from './stage/side';
import { calendar, milestones } from './stage/calendar';
import { radial, recordName, recordPicture } from './stage/art';
import { leading, savedLimits, unavailable } from './workbench/limits';
import { LimitMenu } from './stage/left';
import { Workbench } from './workbench/panel';
import { useCapacity } from './workbench/use-capacity';
import { Stage } from './stage/stage';
import { YearStrip } from './stage/strip';
import './stage/stage.css';

type Props = { profiles: ProfileRecord[]; revision: number; onAccounts: () => void; onAccountAction?: (action: AccountAction) => void; connections?: LocalLogsView['connections']; busy?: boolean; active?: boolean; expectedProfiles?: number; notices?: ReactNode };
const periods = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year']] as const;
// The tool that its provider connection gates.
const accountTool = allTools.find(tool => providerConnectionFor(tool) === 'codex') ?? null;
function YearAndMonths({ active, tool, priced }: { active: boolean; tool: LocalLogTool | null; priced?: LocalUsageView | null | undefined }) {
  const tall = useContext(Tall);
  return <div className="stage-stack"><YearHeatmap active={active} tool={tool} priced={priced} /><Tall.Provider value={tall === null ? null : tall - 300}><Monthly active={active} tool={tool} priced={priced} /></Tall.Provider></div>;
}
// Each view is one picture of the squares. Its other pictures are the charts that show the same data in full.
type View = Exclude<SceneId, 'timeline' | 'accounts'>;
const sceneNames: Record<View, string> = { total: 'Total', parts: 'Parts', days: 'Days', sessions: 'Sessions', map: 'Map', clock: 'Clock', week: 'Week', year: 'Year', table: 'Table', left: 'Limits' };
const sceneOptions: Record<View, readonly (readonly [string, string])[]> = {
  total: [['squares', 'Squares']], parts: [['model', 'Model'], ['tool', 'Tool'], ['project', 'Project'], ['type', 'Type'], ['weekday', 'Weekday'], ['waffle', 'Waffle'], ['sunburst', 'Sunburst']], days: [['squares', 'Squares'], ['fingerprint', 'Fingerprint'], ['records', 'Records'], ['bars', 'Bars'], ['models', 'Models']],
  sessions: [['timeline', 'Timeline'], ['tokens', 'Tokens'], ['duration', 'Duration']], map: [['model', 'Model'], ['project', 'Project'], ['tool', 'Tool']], table: [['rows', 'Rows']], clock: [['squares', 'Squares']], week: [['squares', 'Squares'], ['average', 'Average']],
  year: [['squares', 'Squares'], ['months', 'Months']], left: [['squares', 'Squares'], ['time', 'Over time'], ['compare', 'Compare'], ['planner', 'Planner'], ['replay', 'Replay'], ['review', 'Review']]
};
// A change of the accounts mounts the Overview again. The chosen view stays.
const place: { choice: View | null; picked: Partial<Record<View, string>>; column: MapColumn; measure: 'tokens' | 'value' } = { choice: null, picked: {}, column: 'weekday', measure: 'tokens' };
const measures = [['tokens', 'Tokens'], ['value', 'Estimated value']] as const;
// Hours and token types have no price, so those pictures count tokens only.
const tokensOnly = (scene: View | null, option: string) => option === 'fingerprint' || option === 'records' || scene === 'clock' || scene === 'week' || scene === 'left' || scene === 'parts' && (option === 'type' || option === 'waffle');
const drawn = ['squares', 'fingerprint', 'records', 'model', 'tool', 'project', 'type', 'weekday'];
const usageScenes: View[] = ['total', 'parts', 'days', 'sessions', 'map', 'clock', 'week', 'year', 'table'];
const dayBefore = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

function DateRange({ from, to, lastDay, onRange }: { from: string; to: string; lastDay: string; onRange: (from: string, to: string) => void }) {
  const details = useRef<HTMLDetailsElement>(null);
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const shown = draft ?? { from, to };
  const range = customRange(shown.from, shown.to);
  const valid = range !== null && range.until <= lastDay;
  return <details ref={details} className="deck-dates" onToggle={event => { if (!event.currentTarget.open) setDraft(null); }}>
    <summary>Dates</summary>
    <form className="local-date-range" aria-label="Dates" onSubmit={event => {
      event.preventDefault();
      if (!valid || !details.current) return;
      onRange(range.since, range.until);
      details.current.open = false;
      details.current.querySelector('summary')?.focus();
    }}>
      <label>From<input type="date" value={shown.from} max={lastDay} required onChange={event => setDraft({ ...shown, from: event.currentTarget.value })} /></label>
      <label>To<input type="date" value={shown.to} max={lastDay} required onChange={event => setDraft({ ...shown, to: event.currentTarget.value })} /></label>
      <Button type="submit" variant="outline" disabled={!valid}>Apply</Button>
    </form>
  </details>;
}

export function Overview(props: Props) {
  return <TooltipProvider><HighlightProvider><Dashboard {...props} /></HighlightProvider></TooltipProvider>;
}

function Dashboard({ profiles, revision, onAccounts, onAccountAction, connections = [], busy = false, active = true, expectedProfiles = 0, notices }: Props) {
  const activeProfiles = profiles.filter(profile => !profile.archived);
  const ids = activeProfiles.map(profile => profile.id).join(',');
  const profileKey = activeProfiles.map(profile => `${profile.id}:${profile.connectionState}:${profile.label}`).join('|');
  const [refresh, setRefresh] = useState(0);
  const [periodDays, setPeriodDays] = useState<number>(30);
  const { readings } = useAccountReadings(ids, revision, refresh, active, null);
  useEffect(() => {
    if (!active || !ids) return;
    const timer = window.setInterval(() => setRefresh(value => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, [active, ids]);
  const act = (action: AccountAction) => onAccountAction ? onAccountAction(action) : onAccounts();
  const suggestion = activeProfiles.some(profile => profile.connectionState === 'connected') ? undefined : connections[0];
  const accountAction = () => suggestion ? onAccounts() : act({ kind: 'add' });
  const connectionLabel = suggestion ? `Connect ${providerConnectionNames[suggestion.connection]}` : null;
  const loadedQuotas = useMemo(() => Object.fromEntries(activeProfiles.map(profile => [profile.id, readings[profile.id]?.quota])), [ids, readings]);
  const pending = activeProfiles.some(profile => readings[profile.id]?.loading ?? active);
  const openDetail = useOpenDetail();
  const periodName = periodDays === 365 ? 'year' : `${periodDays} days`;
  // One period drives the local Used data. The year strip can select any days, and the tool control scopes every Used number.
  const localDays = ([7, 30, 90, 365].includes(periodDays) ? periodDays : 30) as LocalUsageDays;
  const [custom, setCustom] = useState<{ since: string; until: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const range: LocalUsageRange = custom ?? { days: localDays };
  const { view: localView, failed: localFailed, settled } = useRange(active, range);
  const { view: yearView } = useLocalUsage(active, { days: 365 }, 'day', 'combined', true);
  const length = localView?.dated ? span(localView.startDate, localView.endDate) : localDays;
  const previousRange = localView?.dated && settled && !dragging ? { since: dayBefore(localView.startDate, length), until: dayBefore(localView.startDate, 1) } : null;
  const { view: previousView } = useLocalUsage(active, previousRange, 'day', 'combined', true);
  const [toolChoice, setToolChoice] = useState<LocalLogTool | null>(null);
  const savedTools = yearView?.available && yearView.tools.length ? yearView.tools.map(t => t.tool) : localView?.available ? localView.tools.map(t => t.tool) : [];
  const tool = toolChoice && savedTools.includes(toolChoice) ? toolChoice : null;
  const usedView = useMemo(() => localView && scopeView(localView, tool), [localView, tool]);
  const showUsed = !!localView && (custom !== null || !(localView.available && localView.tools.length === 0 && localView.scopes.length < 2));
  const showReport = showUsed && !!usedView?.available;

  // The views that have data. The first one opens, and a chosen one stays.
  const [choice, setChoice] = useState(place.choice);
  const [picked, setPicked] = useState(place.picked);
  const [wish, setColumn] = useState(place.column);
  const [measure, setMeasure] = useState(place.measure);
  useEffect(() => { place.choice = choice; place.picked = picked; place.column = wish; place.measure = measure; }, [choice, picked, wish, measure]);
  const scenes = [...(showReport ? usageScenes : showUsed ? ['days' as const, 'sessions' as const, 'table' as const] : localFailed || (localView && activeProfiles.length > 0) ? ['table' as const] : []), ...(activeProfiles.length > 0 ? ['left' as const] : [])];
  const waiting = localView === null && !localFailed;
  // Choose once, from actual accepted readings. A late response may reveal
  // a limit but must never redirect someone already interacting with Usage.
  const [landing, setLanding] = useState<View | null>(null);
  const preferred = choice && scenes.includes(choice) ? choice : landing && scenes.includes(landing) ? landing : null;
  const capacityReady = !preferred && savedLimits(activeProfiles, loadedQuotas, accountTool)
    .some(row => row.quota.accepted && !unavailable(row, Date.now() / 1000));
  const scene: View | null = preferred ?? (capacityReady ? 'left' : waiting ? null : showUsed ? scenes[0]! : activeProfiles.length > 0 ? 'left' : null);
  const keepLanding = () => { if (scene && !choice && !landing) setLanding(scene); };
  useEffect(() => {
    if (!pending && !waiting && scene && !choice && !landing && active) setLanding(scene);
  }, [pending, waiting, scene, choice, landing, active]);
  const listed = scene === null ? [] : !showReport && scene === 'days' ? sceneOptions.days.filter(([id]) => id === 'bars') : sceneOptions[scene];
  const option = scene === null ? '' : listed.find(([id]) => id === picked[scene])?.[0] ?? listed[0]?.[0] ?? '';
  // The estimated value redraws every picture that has prices. The size of a session follows the switch.
  const off = tokensOnly(scene, option), value = measure === 'value' && !off;
  const options = listed.map(([id, name]) => id === 'tokens' && scene === 'sessions' && value ? [id, 'Value'] as const : [id, name] as const);
  const pick = (id: View, value: string) => { tip.hide(); setPicked(now => ({ ...now, [id]: value })); };
  const goTo = (id: View, value?: string) => { tip.hide(); setFocus(null); setChoice(id); if (value) pick(id, value); };
  const hasPicture = scene !== null && drawn.includes(option), records = scene === 'sessions' || scene === 'table';
  // A column of the Map must have room, so a long range has no weeks and one month has no months.
  const columns = ([['weekday', 'Weekday'], ['week', 'Week'], ['month', 'Month']] as [MapColumn, string][]).filter(([id]) => id === 'weekday' || (id === 'week' ? length > 7 && length <= 98 : !!localView?.dated && localView.startDate.slice(0, 7) !== localView.endDate.slice(0, 7))), column = columns.some(([id]) => id === wish) ? wish : 'weekday';

  // A pinned model or project is also the filter of the numbers, from exact day facts.
  const { pin, setPin, setFocus } = useHighlight();
  const { toggle } = usePin();
  const tip = useTooltip();
  const dates = useDateFormat();
  const kind = pin?.split(':')[0], deep = kind === 'model' || kind === 'project';
  const priceDays = value && (scene === 'days' && option !== 'models' || scene === 'map' || scene === 'parts' && ['weekday', 'project', 'sunburst'].includes(option));
  const facts = useFacts(active && showReport, usedView, yearView, { days: deep || hasPicture && (scene === 'days' || scene === 'map' && option !== 'tool') || records || priceDays, hours: hasPicture && (scene === 'clock' || scene === 'week') });
  const yearFacts = useFacts(active && showReport && scene === 'year' && (deep || value), yearView, yearView, { days: true, hours: false });
  const narrowed = useMemo(() => usedView?.available && deep ? narrow(usedView, facts, pin) : usedView, [usedView, facts, pin, deep]);
  const held = useRef<LocalUsageView | null>(null);
  const shownView = narrowed ?? (facts.failed ? usedView : held.current ?? usedView);
  held.current = shownView;
  // The same data with each count replaced by its estimate. A part with no estimate has no count.
  const priced = useMemo(() => value && showReport && scene !== 'year' && shownView ? valued(shownView, facts, deep ? pin : null) : null, [value, showReport, scene, shownView, facts, deep, pin]);
  const pricedYear = useMemo(() => value && showReport && scene === 'year' && yearView ? valued(yearView, yearFacts, deep ? pin : null) : null, [value, showReport, scene, yearView, yearFacts, deep, pin]);
  const unit = useMemo(() => value ? { ...valueUnit, missing: (priced ?? pricedYear)?.missing ?? false, gaps: (priced ?? pricedYear)?.gaps ?? new Set<string>() } : tokenUnit, [value, priced, pricedYear]);

  // A colour step belongs to a model, not to a rank. The three largest models of the year in each tool have one.
  const steps = useMemo(() => { const out = new Map<string, string>(), from = yearView?.available && yearView.models.length ? yearView : localView; for (const own of allTools) (from?.models ?? []).filter(m => m.tool === own && m.totalTokens !== null).sort((a, b) => BigInt(b.totalTokens!) > BigInt(a.totalTokens!) ? 1 : -1).slice(0, 3).map(m => `model:${m.tool}:${m.model}`).sort().forEach((key, i) => out.set(key, `${localLogToolTints[own]}:${i}`)); return out; }, [yearView, localView]);
  const ink = useMemo(() => (key: string) => steps.get(key) ?? 'other', [steps]);
  const [minute, setMinute] = useState(() => Date.now() / 1000);
  useEffect(() => { if (!active || scene !== 'left') return; setMinute(Date.now() / 1000); const timer = window.setInterval(() => setMinute(Date.now() / 1000), 60_000); return () => window.clearInterval(timer); }, [active, scene]);
  // The dock reads entities from a view. A pinned session brings the sessions around it, because a year has too many to relate.
  const world = useMemo<World>(() => {
    const rest = { profiles: activeProfiles, quotas: loadedQuotas };
    if (!usedView?.available || !pin?.startsWith('session:') || usedView.sessions.some(s => sessionKey(s) === pin)) return { ...rest, view: usedView };
    const all = [...facts.days.values()].flatMap(d => d.sessions), own = all.find(s => sessionKey(s) === pin); if (!own) return { ...rest, view: usedView };
    const mates = all.filter(s => s.tool === own.tool && s.project === own.project), k = mates.indexOf(own);
    return { ...rest, view: { ...usedView, sessions: mates.slice(Math.max(0, k - 24), k + 25) } };
  }, [usedView, facts, pin, profileKey, loadedQuotas]);
  const gate = gatedTool(usedView) ?? accountTool;
  const acts = useRef({ toggle, openDetail, dates }); acts.current = { toggle, openDetail, dates };
  const select = (since: string, until: string) => setCustom({ since, until });
  const from = custom?.since ?? localView?.startDate;
  const to = custom?.until ?? localView?.endDate;
  const lastDay = yearView?.endDate || localView?.endDate;
  const empty = useMemo<LocalUsageView | null>(() => showReport ? null : { scope: 'combined', scopes: [], available: false, dated: false, startDate: '', endDate: '', timeZone: 'UTC', scannerVersions: [], tools: [], models: [], buckets: [], differences: [], activeDays: null, longestStreakDays: null, busiestDay: null, sessions: [], projects: [], startUtc: null, endUtc: null, hours: [], hourTools: [] }, [showReport]);
  const stageView = showReport ? priced?.view ?? shownView : empty;
  const work = useCapacity(active && scene === 'left', activeProfiles, loadedQuotas, revision, minute, option === 'review');
  const limits = scene === 'left' ? savedLimits(activeProfiles, loadedQuotas, gate) : [];
  const selected = leading(limits, pin, minute);
  const pinnedAccount = activeProfiles.find(p => accountKey(gate, p.id) === pin)?.id ?? (pin && selected?.key === pin ? selected.profile.id : null);
  // Don't move the currently edited plan or paused replay to another account when
  // an unrelated limit becomes lower.
  const [entry, setEntry] = useState<{ mode: string; id: string } | null>(null);
  const first = scene !== 'left' ? null : entry?.mode === option && activeProfiles.some(p => p.id === entry.id)
    ? entry.id : pinnedAccount ?? selected?.profile.id ?? null;
  useEffect(() => {
    if (!first) setEntry(null);
    else if (entry?.mode !== option || entry.id !== first) setEntry({ mode: option, id: first });
  }, [first, option, entry]);
  const chosen = pinnedAccount ?? first ?? undefined;
  const chooseAccount = (id: string) => { setFocus(null); setPin(accountKey(gate, id)); work.select(null); };
  const [stageNode, setStageNode] = useState<HTMLElement | null>(null);
  const openTask = (task: string) => {
    pick('left', task);
    requestAnimationFrame(() => {
      if (!stageNode) return;
      stageNode.scrollTo(0, 0);
      const first = stageNode.querySelector<HTMLElement>('.stage-panel select, .stage-panel button:not(:disabled)');
      (first ?? stageNode).focus({ preventScroll: true });
      if (stageNode.getBoundingClientRect().top < 0) stageNode.scrollIntoView({ block: 'start' });
    });
  };
  const scope = useMemo<Omit<Scope, 'w' | 'h'> | null>(() => stageView && ({
    view: stageView, year: pricedYear?.view ?? yearView, facts: pricedYear?.facts ?? priced?.facts ?? (scene === 'year' ? yearFacts : facts), missing: (priced ?? pricedYear)?.missing ?? false, gaps: (priced ?? pricedYear)?.gaps ?? new Set<string>(), pin, tool, by: (scene === 'parts' && drawn.includes(option) ? option : 'model') as By, side: 'model', row: (scene === 'map' ? option : 'model') as MapRow, column, measure: option === 'duration' && scene === 'sessions' ? 'duration' : value ? 'value' : 'tokens',
    openTask, capacity: { reports: work.reports, pending: work.pending, change: work.change, error: work.error },
    today: yearView?.endDate ?? null, ink, profiles: activeProfiles, quotas: loadedQuotas, gate, now: minute, when: time => acts.current.dates.format(time), toggle: key => acts.current.toggle(key), select, open: detail => acts.current.openDetail(detail),
  }), [stageView, yearView, facts, yearFacts, priced, pricedYear, value, pin, tool, scene, option, column, ink, profileKey, loadedQuotas, gate, minute, stageNode, work.reports, work.pending, work.change, work.error]);
  const step = (by: number) => { const next = scenes[scenes.indexOf(scene ?? scenes[0]!) + by]; if (next) goTo(next); };
  useWheel(scene === 'left' ? null : stageNode, step);
  const art = scene === 'days' && (option === 'fingerprint' || option === 'records');
  const days = useMemo(() => {
    if (!art || !stageView) return [];
    const retained = new Set(stageView.tools.filter(t => t.logsGone).map(t => t.tool));
    return calendar(stageView.startDate, stageView.endDate, stageView.buckets.map(row => ({ ...row, retained: retained.has(row.tool) })));
  }, [art, stageView]);
  const timeline = useMemo(() => milestones(days), [days]);
  const [moment, setMoment] = useState('');
  const [returnTo, setReturnTo] = useState<{ range: typeof custom; mode: string } | null>(null);
  const selectedDay = days.findIndex(day => day.date === moment);
  const selectedRecord = timeline.findIndex(m => m.name + m.date === moment);
  const recordIndex = selectedRecord < 0 ? timeline.length - 1 : selectedRecord;
  const milestone = timeline[recordIndex];
  const unfold = (since: string, until = since) => {
    setReturnTo({ range: custom, mode: option });
    select(since, until);
    goTo('days', 'squares');
  };
  const restoreArt = () => {
    if (!returnTo) return;
    setCustom(returnTo.range);
    goTo('days', returnTo.mode);
    setReturnTo(null);
  };
  const makeArt = useMemo(() => !art ? undefined : (w: number, h: number) =>
    option === 'records' ? recordPicture(w, h, timeline, recordIndex)
      : radial(w, h, days, selectedDay, day => unfold(day.date)),
    [art, option, timeline, recordIndex, days, selectedDay, custom]);
  const reset = () => { if (returnTo && scene === 'days' && option === 'squares') { restoreArt(); return true; } if (pin !== null) { setFocus(null); setPin(null); return true; } if (custom || toolChoice) { setCustom(null); setToolChoice(null); return true; } return false; };
  const slot = useAccountSlot('workspace-tools');
  const rangeName = custom ? custom.since === custom.until ? monthDay(custom.since) : `${monthDay(custom.since)} – ${monthDay(custom.until)}` : periodDays === 365 ? 'Last year' : `Last ${periodDays} days`;
  const tabs = scenes.map(id => ({ id, name: sceneNames[id] }));
  const insideTask = scene === 'left' && option !== 'squares';
  const navigate = (id: View) => {
    goTo(id, id === 'left' ? 'squares' : undefined);
    if (insideTask && id === 'left') requestAnimationFrame(() => {
      const origin = option === 'planner' ? '[data-limit-plan]' : '.leading-number';
      stageNode?.querySelector<HTMLElement>(origin)?.focus({ preventScroll: true });
    });
  };
  const connect = <Button disabled={busy} variant={scene === null ? 'default' : 'outline'} onClick={accountAction}
    data-overview-add-account data-connection-suggestion={suggestion?.connection}>
    {scene === null && (suggestion ? <ArrowIcon /> : <PlusIcon />)}{connectionLabel ?? 'Add OpenAI account'}
  </Button>;

  // A first run has no logs and no accounts: one calm state with the one action.
  const welcome = expectedProfiles > 0 ? <p className="overview-meta" role="status">Loading accounts…</p> : <section className="overview-welcome" aria-labelledby="overview-welcome-heading" data-overview-welcome>
    <h2 id="overview-welcome-heading">No accounts</h2>
    {localFailed && <p className="overview-meta" role="alert">OpenUsage could not read saved local usage. Try again.</p>}
    {connect}
  </section>;
  const panel = (): ReactNode => {
    if (scene === 'left' && ['planner', 'replay', 'review'].includes(option)) {
      return <Workbench state={work} profiles={activeProfiles} quotas={loadedQuotas} option={option} now={Math.floor(minute * 1000)}
        change={openTask} usage={yearView} inspect={date => { select(date, date); goTo('days', 'squares'); }} selected={chosen} choose={chooseAccount} />;
    }
    if (scene === 'left') {
      if (option === 'compare') return <QuotaCompare profiles={activeProfiles} readings={readings} now={minute}
        selection={selected?.window} plan={id => { chooseAccount(id); openTask('planner'); }} />;
      const profile = activeProfiles.find(p => p.id === chosen) ?? activeProfiles[0];
      const quota = profile && loadedQuotas[profile.id] || null;
      return <div className="limits-history">
        {profile && <QuotaLines key={profile.id + quota?.bindingId} profiles={activeProfiles} profile={profile}
          quota={quota} revision={revision} active={active} report={work.reports[profile.id]} choose={chooseAccount} />}
        <ResetTrack limits={limits} now={minute} />
      </div>;
    }
    if (!usedView) return null;
    switch (`${scene}:${option}`) {
      case 'parts:waffle': return <TokenTypes view={usedView} />;
      case 'days:bars': return <LocalUsed view={priced?.view ?? usedView} range={rangeName} onOpen={() => goTo('table')} active={active} dates={range} tool={tool} />;
      case 'days:models': return <ModelRiver view={usedView} active={active} {...(value ? { measure: 'value' as const } : { measure: 'tokens' as const })} />;
      case 'week:average': return <div className="explore-pair"><Rhythm view={usedView} active={active} days={localDays} tool={tool} /><DayClock active={active} tool={tool} /></div>;
      case 'year:months': return <YearAndMonths active={active} tool={tool} priced={value ? yearFacts.daysReady ? pricedYear?.view ?? null : null : undefined} />;
      case 'parts:sunburst': return <Sunburst view={priced ? { ...priced.view, sessions: pricedSessions(priced.view.sessions)[0] } : usedView} />;
    }
    return null;
  };
  const showStats = activeProfiles.length > 0 || showReport;
  // A view change leaves these parts as they are, so only the stage renders again.
  const side = useMemo(() => showReport && usedView && <Side view={usedView} profiles={activeProfiles} quotas={loadedQuotas} gate={gate} ink={ink} onScene={(id, by) => {
    goTo(id, id === 'left' ? 'squares' : by);
    if (id === 'left' && stageNode) {
      requestAnimationFrame(() => {
        stageNode.focus({ preventScroll: true });
        stageNode.scrollIntoView({ block: 'start' });
      });
    }
  }} />, [showReport, usedView, profileKey, loadedQuotas, gate, ink, stageNode]);
  const capacity = scene === 'left';
  const strip = !capacity && showReport && yearView?.dated && localView?.dated && <YearStrip year={yearView} tool={tool} from={custom?.since ?? localView.startDate} to={custom?.until ?? localView.endDate} onRange={select} onDrag={setDragging} onReset={() => setCustom(null)} />;
  const stats = useMemo(() => showStats && <div className="deck-stats"><StatStrip view={shownView} previous={deep ? null : previousView && scopeView(previousView, tool)} periodName={custom ? `${length} ${length === 1 ? 'day' : 'days'}` : periodName} profiles={activeProfiles} quotas={loadedQuotas} /></div>, [showStats, shownView, deep, previousView, tool, custom, length, periodName, profileKey, loadedQuotas]);
  return <section className="overview-dashboard deck" onPointerDownCapture={keepLanding} onKeyDownCapture={keepLanding} onFocusCapture={keepLanding} aria-label="Usage overview" data-overview data-overview-scene={scene ?? undefined} data-limits-task={capacity ? option : undefined} data-facts={facts.daysReady ? 'ready' : undefined} data-has-side={!capacity && showReport || undefined} data-has-strip={!!strip || undefined} aria-busy={pending}>
    {slot && active && createPortal(<><Find world={world} sections={tabs} active={active} onSection={id => navigate(id as View)} onEntity={kind => kind === 'Account' ? onAccounts() : goTo(kind === 'Window' ? 'left' : kind === 'Session' ? 'sessions' : kind === 'Weekday' || kind === 'Token type' ? 'parts' : 'map', kind === 'Window' ? 'squares' : kind === 'Weekday' ? 'weekday' : kind === 'Token type' ? 'type' : kind === 'Project' ? 'project' : kind === 'Model' ? 'model' : undefined)} />{localView?.available && localView.tools.length > 0 && <ShareButton {...(art && option === 'fingerprint' && !tool && !deep && !custom && localDays !== 90
      ? { fingerprint: localDays === 365 ? 'year' : localDays === 7 ? '7d' : '30d' } as const : {})} />}</>, slot)}
    <SceneBar scenes={tabs} scene={scene} active={active} onScene={id => navigate(id as View)} onReset={reset} back={insideTask}>
      {capacity ? <LimitMenu mode={option} title={option === 'squares' ? 'More views' : listed.find(([id]) => id === option)![1]}
        selected={selected} state={work} open={openTask} /> : <>
        {custom && <button type="button" className="deck-chip" data-range-chip aria-label={`Remove ${rangeName}`} onClick={() => setCustom(null)}><span>{rangeName}</span><span aria-hidden="true">×</span></button>}
        {(scene !== null || waiting) && <Segmented label="Measure" value={value ? 'value' : 'tokens'} options={measures} off={off ? ['value'] : []} onChange={setMeasure} data-overview-measure="" />}
        {(scene !== null || waiting) && <Segmented label="Period" value={custom ? 0 : periodDays} options={periods} onChange={days => { setCustom(null); setPeriodDays(days); }} />}
        {savedTools.length > 0 && <Segmented label="Tool" value={tool ?? 'all'} options={[['all', <><span className="deck-long">All tools</span><span className="deck-short" aria-hidden="true">All</span></>], ...savedTools.map(t => [t, <><i data-tint={localLogToolTints[t]} aria-hidden="true" />{localLogToolNames[t]}</>] as const)]} onChange={value => setToolChoice(value === 'all' ? null : value)} />}
        {localView?.dated && from && to && lastDay && <DateRange from={from} to={to} lastDay={lastDay} onRange={select} />}
      </>}
      {scene !== null && (suggestion || !activeProfiles.length) && connect}
    </SceneBar>
    <div className="deck-stage" tabIndex={-1} ref={setStageNode}>
      {notices}
      <Stage {...(makeArt ? { make: makeArt } : {})} id={hasPicture ? scene as Exclude<View, 'table'> : null} scope={scope} hidden={!hasPicture} drag={dragging} option={option} options={capacity ? [] : options} onOption={value => scene && pick(scene, value)}>
        {returnTo && scene === 'days' && option === 'squares' && <div className="stage-tools">
          <Button variant="outline" onClick={restoreArt}>Back to {returnTo.mode === 'fingerprint' ? 'Fingerprint' : 'Records'}</Button>
        </div>}
        {art && days.length > 0 && <div className="art-dock">
          {option === 'fingerprint' ? <>
            <select aria-label="Fingerprint day" value={selectedDay < 0 ? '' : moment} onChange={event => setMoment(event.target.value)}>
              <option value="">All days</option>
              {days.map(day => <option key={day.date} value={day.date}>{day.date} · {day.total?.toLocaleString('en-US') ?? 'Not available'}</option>)}
            </select>
            <Button variant="outline" disabled={selectedDay < 0} onClick={() => unfold(moment)}>Open day</Button>
          </> : milestone && <>
            <select aria-label="Personal record" value={milestone.name + milestone.date} onChange={event => setMoment(event.target.value)}>
              {timeline.map(m => <option key={m.name + m.date} value={m.name + m.date}>{recordName(m)} · {m.date}</option>)}
            </select>
            <Button variant="outline" onClick={() => unfold(milestone.from, milestone.date)}>Open days</Button>
            {milestone.ties.length > 0 && <Button variant="outline" onClick={() => openDetail({
              title: recordName(milestone), label: 'Tied dates', content: <ul>{[milestone.date, ...milestone.ties].map(date => <li key={date}>{date}</li>)}</ul>
            })}>Ties</Button>}
          </>}
        </div>}
        {scene === 'map' && hasPicture && columns.length > 1 && <div className="stage-tools"><Segmented label="Columns" value={column} options={columns} onChange={setColumn} /></div>}
        {records && <div className="stage-panel records" key="records" data-stage-panel={`${scene}:${option}`} data-options={!capacity && options.length > 1 || undefined}><Ledger active={active} mode={scene === 'table' ? 'rows' : 'picture'} picture={option} range={range} view={localView} failed={localFailed} facts={facts} tool={tool} value={value} /></div>}
        {scene === null && !waiting && <div className="stage-panel" key="welcome" data-stage-panel="welcome">{welcome}</div>}
        {scene !== null && !hasPicture && !records && <div className="stage-panel" key={`${scene}:${option}`} data-stage-panel={`${scene}:${option}`} data-options={!capacity && options.length > 1 || undefined}><UnitContext.Provider value={unit}>{panel()}</UnitContext.Provider></div>}
      </Stage>
    </div>
    {(!capacity || option === 'time' && pin?.startsWith('window:')) && <div className="deck-dock"><EntityDock world={world} active={active} /></div>}
    {!capacity && side}
    {strip}
    {!capacity && stats}
  </section>;
}
