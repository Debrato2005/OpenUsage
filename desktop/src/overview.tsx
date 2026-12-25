import type { AccountAction } from './account-actions';
import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './components/ui/button';
import type { LocalLogsView, LocalUsageView, MonitoringStatus, ProfileRecord } from './contracts';
import './overview.css';
import { AgentActivity, useAgentActivity } from './agent-activity';
import { useOpenDetail } from './detail-panel';
import { useDateFormat } from './time-display';
import { ArrowIcon, CardsIcon, PlusIcon, SearchIcon } from './icons';
import { HistoryScope, ScopeChoice, LocalUsed, monthDay } from './local-usage';
import { allTools, localLogToolNames, localLogToolTints, providerConnectionNames, type LocalLogTool } from './local-tools';
import { ShareButton } from './share';
import { StatStrip } from './overview-strip';
import { LayoutSheet, shownCards, useOverviewLayout } from './overview-layout';
import { FoundTools, ToolSheets, usePhone, type Dialog } from './overview-tools';
import { useUsage } from './overview-usage';
import { useProjectsRevision } from './projects/store';
import { sessionKey } from './report/session-field';
import { EntityDock, Find, type World } from './entity';
import { useAccountSlot } from './account-slots';
import { useAccountReadings } from './accounts/readings';
import { HighlightProvider, Segmented, TooltipProvider, useHighlight, usePin, useTooltip } from './viz';
import { SceneBar, useWheel } from './stage/bar';
import { UnitContext, pricedSessions, tokenUnit, valued, valueUnit } from './stage/measure';
import { addDays, narrow, span, until, upTo, useFacts, type Facts } from './stage/facts';
import { thin, useReplay, useSteps } from './stage/replay';
import { Legend, marked, none, range as rangeOf, sum, total, waiting as unlit, type Layout, type SceneId, type Scope, type Spot } from './stage/scenes';
import { Side } from './stage/side';
import { ghostControls } from './workbench/ghost-bar';
import { WeatherSwitch, useWeather, weatherFor, weatherLine } from './workbench/weather';
import { useCapacity, useLimitTimes } from './workbench/use-capacity';
import { Sheet } from './machine/parts';
import { Stage } from './stage/stage';
import { YearStrip } from './stage/strip';
import './stage/stage.css';

const loadPanels = () => import('./overview-panels');
type Panels = Awaited<ReturnType<typeof loadPanels>>;
const later = <Name extends keyof Panels>(name: Name) => lazy<Panels[Name]>(() => loadPanels().then(panels => ({ default: panels[name] })));
const AccountDonut = later('AccountDonut'), DayClock = later('DayClock'), Ledger = later('Ledger'), ModelRiver = later('ModelRiver'), Plans = later('Plans'), QuotaCompare = later('QuotaCompare'), QuotaLines = later('QuotaLines');
const ResetTrack = later('ResetTrack'), Rhythm = later('Rhythm'), SubscriptionEditor = later('SubscriptionEditor'), Sunburst = later('Sunburst'), TokenTypes = later('TokenTypes'), Workbench = later('Workbench'), YearAndMonths = later('YearAndMonths');
const loadingPanel = <p className="page-loading" role="status">Loading…</p>;

// The first picture needs none of the others, so they load after it, or when one of them opens.
type Gallery = typeof import('./stage/gallery');
let gallery: Gallery | null = null;
const loadGallery = async () => gallery ??= await import('./stage/gallery');

type Props = { scanButton: ReactNode; profiles: ProfileRecord[]; revision: number; onAccounts: () => void; onOpenAccount?: ((profileId: string) => void) | undefined; monitoring?: MonitoringStatus | null | undefined; onAccountAction?: (action: AccountAction) => void; connections?: LocalLogsView['connections']; tools?: LocalLogsView['tools'] | undefined; busy?: boolean; active?: boolean; expectedProfiles?: number; accountsFailed?: boolean; onFirstPicture?: () => void; /** The errors that stay, and what a finished action says. */ notices?: ReactNode };
const periods = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year']] as const;
type View = Exclude<SceneId, 'timeline'>;
const sceneNames: Record<View, string> = { total: 'Total', parts: 'Parts', days: 'Days', sessions: 'Sessions', map: 'Map', clock: 'Clock', week: 'Week', year: 'Year', table: 'Table', left: 'Left' };
const sceneOptions: Record<View, readonly (readonly [string, string])[]> = {
  total: [['total', 'Total']], parts: [['model', 'Models'], ['tool', 'Tools'], ['project', 'Projects'], ['type', 'Token types'], ['weekday', 'Weekdays'], ['race', 'Race'], ['waffle', 'Waffle'], ['sunburst', 'Sunburst']],
  days: [['columns', 'Columns'], ['ring', 'Ring'], ['fingerprint', 'Fingerprint'], ['records', 'Records'], ['bars', 'Bars'], ['models', 'Models']],
  sessions: [['days', 'Days'], ['day', 'One day'], ['agents', 'Agents'], ['blocks', 'Blocks'], ['timeline', 'Timeline'], ['tokens', 'Tokens'], ['duration', 'Duration']],
  map: [['model', 'Models'], ['project', 'Projects'], ['tool', 'Tools']], clock: [['hours', 'Hours']], week: [['hours', 'Hours'], ['review', 'Review'], ['average', 'Average']], year: [['calendar', 'Calendar'], ['records', 'Records'], ['months', 'Months']],
  table: [['rows', 'Rows']], left: [['now', 'Now'], ['forecast', 'Forecast'], ['history', 'History'], ['compare', 'Compare'], ['weather', 'Weather'], ['plans', 'Plans'], ['plan', 'Plan']],
};
const usageScenes: View[] = ['total', 'parts', 'days', 'sessions', 'map', 'clock', 'week', 'year', 'table'];
// These choices are charts in a panel. The others are keys on the board.
const charts = new Set(['parts:waffle', 'parts:sunburst', 'days:bars', 'days:models', 'week:average', 'year:months', 'left:plan']), records = new Set(['table:rows', 'sessions:timeline', 'sessions:tokens', 'sessions:duration']);
// Hours, token types and limits have no price, so those pictures count tokens only.
const unpriced = new Set(['parts:type', 'parts:waffle', 'days:fingerprint', 'days:records', 'sessions:agents', 'sessions:blocks', 'year:records']), tokensOnly = (scene: View | null, shown: string) => scene === 'clock' || scene === 'week' || scene === 'left' || unpriced.has(shown);
const priceDays = new Set(['days:columns', 'days:ring', 'days:bars', 'parts:weekday', 'parts:project', 'parts:sunburst']);
// A replay adds one day at a time. These pictures have no days of their own to add.
const still = new Set([...charts, 'days:records', 'week:review', 'year:records']);
const tall = new Set(['sessions:agents', 'sessions:blocks', 'week:review', 'year:records']);
type Colours = { days: 'tools' | 'models'; time: 'tools' | 'tokens' };
// A change of the accounts mounts the Overview again. The chosen view stays.
const place: { choice: View | null; picked: Partial<Record<View, string>>; column: Scope['column']; measure: 'tokens' | 'value'; colours: Colours } = { choice: null, picked: {}, column: 'weekday', measure: 'tokens', colours: { days: 'models', time: 'tools' } };
const measures = [['tokens', 'Tokens'], ['value', 'Estimated value']] as const;
const noUsage: LocalUsageView = { scope: 'combined', scopes: [], available: false, dated: false, startDate: '', endDate: '', timeZone: 'UTC', scannerVersions: [], tools: [], models: [], buckets: [], differences: [], activeDays: null, longestStreakDays: null, busiestDay: null, sessions: [], projects: [], startUtc: null, endUtc: null, hours: [], hourTools: [] };
const noFacts: Facts = { days: new Map(), daysReady: false, hours: [], hoursReady: false, failed: false };
const firstSpot: Spot = { record: 0, week: 0, block: null, moment: '' };
const keep = (lock: Map<string, unknown>): Scope['hold'] => (name, value) => { if (!lock.has(name)) lock.set(name, value); return lock.get(name) as typeof value; };
type Base = Omit<Scope, 'w' | 'h' | 'hold'>;

export function Overview(props: Props) {
  return <TooltipProvider><HighlightProvider><Dashboard {...props} /></HighlightProvider></TooltipProvider>;
}

function Dashboard({ scanButton, profiles, revision, onAccounts, onOpenAccount, monitoring, onAccountAction, connections = [], tools = [], busy = false, active = true, expectedProfiles = 0, accountsFailed = false, onFirstPicture, notices }: Props) {
  const activeProfiles = profiles.filter(profile => !profile.archived), ids = activeProfiles.map(profile => profile.id).join(','), profileKey = activeProfiles.map(profile => `${profile.id}:${profile.connectionState}:${profile.label}`).join('|');
  const [refresh, setRefresh] = useState(0);
  const { readings, reread } = useAccountReadings(ids, revision, refresh, active, null);
  useEffect(() => {
    if (!active || !ids) return;
    const timer = window.setInterval(() => setRefresh(value => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, [active, ids]);
  const suggestion = connections.find(hint => !activeProfiles.some(p => (p.provider ?? 'codex') === hint.connection && p.connectionState === 'connected'));
  const quotas = useMemo(() => Object.fromEntries(activeProfiles.map(profile => [profile.id, readings[profile.id]?.quota])), [ids, readings]);
  const synthetic = Object.values(readings).some(reading => reading.activity?.sourceKind === 'test_fixture' || reading.quota?.sourceKind === 'test_fixture');
  const pending = activeProfiles.some(profile => readings[profile.id]?.loading ?? active);
  const usage = useUsage(active), { custom, setCustom, view: localView, year: yearView, used: usedView, tool, length } = usage;
  const showUsed = !!localView && (custom !== null || !(localView.available && localView.tools.length === 0 && localView.scopes.length < 2)), showReport = showUsed && !!usedView?.available;

  // The views that have data. The first one opens, and a chosen one stays. All of them stand in the bar while the usage loads.
  const [choice, setChoice] = useState(place.choice), [picked, setPicked] = useState(place.picked), [wish, setColumn] = useState(place.column), [measure, setMeasure] = useState(place.measure), [colours, setColours] = useState(place.colours);
  useEffect(() => { Object.assign(place, { choice, picked, column: wish, measure, colours }); }, [choice, picked, wish, measure, colours]);
  const [span_, setSpan] = useState<'day' | 'week'>('day'), [day, setDay] = useState<string | null>(null), [spot, setSpot] = useState(firstSpot);
  const waiting = localView === null && !usage.failed, hasAccounts = activeProfiles.length > 0;
  const scenes: View[] = [...(showReport || waiting ? usageScenes : showUsed ? ['days' as const, 'sessions' as const, 'table' as const] : usage.failed || localView && hasAccounts ? ['table' as const] : []), ...(hasAccounts || waiting && expectedProfiles > 0 ? ['left' as const] : [])];
  const scene: View | null = choice && scenes.includes(choice) ? choice : waiting ? 'total' : showUsed ? scenes[0]! : hasAccounts ? 'left' : null;
  const listed = scene === null ? [] : !showReport && !waiting && scene === 'days' ? sceneOptions.days.filter(([id]) => id === 'bars') : !showReport && !waiting && scene === 'sessions' ? sceneOptions.sessions.filter(([id]) => records.has(`sessions:${id}`)) : sceneOptions[scene];
  const option = scene === null ? '' : listed.find(([id]) => id === picked[scene])?.[0] ?? listed[0]?.[0] ?? '', shown = `${scene}:${option}`, capacity = scene === 'left';
  const chart = charts.has(shown), ledger = records.has(shown), hold = waiting && !capacity;
  // The estimated value redraws every picture that has prices. The size of a session follows the switch.
  const off = tokensOnly(scene, shown), value = measure === 'value' && !off;
  const options = listed.map(([id, name]) => [id, id === 'tokens' && value ? 'Value' : name] as const);

  const [pictures, setPictures] = useState<Gallery | null>(gallery), needsGallery = scene !== null && scene !== 'total' && !hold && !chart && !ledger;
  const withGallery = (run?: (all: Gallery) => void) => { if (gallery) { run?.(gallery); if (!pictures) setPictures(() => gallery); } else void loadGallery().then(all => { setPictures(() => all); run?.(all); }, () => {}); };
  useEffect(() => { if (needsGallery && !pictures) withGallery(); }, [needsGallery, pictures]);
  // The first picture is on the screen, or there is none to wait for. The rest of the app loads after it.
  const told = useRef(false);
  const tell = () => { if (told.current) return; told.current = true; withGallery(); void loadPanels(); onFirstPicture?.(); };
  useEffect(() => { if (!hold && (chart || ledger || scene === null)) tell(); }, [hold, chart, ledger, scene]);

  const steps = useSteps(), [at, setAt] = steps, playing = at !== null, stop = () => setAt(null);
  const { pin, setPin, setFocus } = useHighlight(), { toggle } = usePin(), tip = useTooltip(), dates = useDateFormat(), openDetail = useOpenDetail(), times = useLimitTimes();
  const [returnTo, setReturnTo] = useState<{ range: typeof custom; scene: View; mode: string } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null), [finding, setFinding] = useState(false), phone = usePhone();
  const calm = () => { stop(); tip.hide(); setFocus(null); };
  const pick = (id: View, next: string) => { calm(); setPicked(now => ({ ...now, [id]: next })); };
  const goTo = (id: View, next?: string) => { calm(); setChoice(id); if (id === 'left') reread(); if (next) pick(id, next); };
  const select = (since: string, end: string) => { stop(); setCustom({ since, until: end }); if (capacity) goTo('days', 'columns'); };
  const unfold = (since: string, end: string) => { if (scene) setReturnTo({ range: custom, scene, mode: option }); setCustom({ since, until: end }); goTo('days', 'columns'); };
  const restore = () => { if (!returnTo) return; setCustom(returnTo.range); goTo(returnTo.scene, returnTo.mode); setReturnTo(null); };
  const canRestore = returnTo !== null && shown === 'days:columns';
  const acts = useRef({ toggle, openDetail, dates, select, unfold, goTo, onAccountAction, onAccounts }); acts.current = { toggle, openDetail, dates, select, unfold, goTo, onAccountAction, onAccounts };

  // A pin holds the name of its project, so it goes when the names change.
  const kind = pin?.split(':')[0], deep = kind === 'model' || kind === 'project', names = useProjectsRevision(), pinnedNames = useRef(names);
  useEffect(() => { if (pinnedNames.current !== names) { pinnedNames.current = names; if (pin?.startsWith('project:')) setPin(null); } }, [names]);
  // A pinned model or project is also the filter of the numbers, from exact day facts.
  const plays = playing && !capacity;
  const facts = useFacts(active && showReport, usedView, yearView, { days: deep || plays || ledger || shown === 'days:columns' || shown === 'days:ring' || scene === 'map' && option !== 'tool' || shown === 'sessions:days' || shown === 'sessions:day' || shown === 'week:review' || value && (priceDays.has(shown) || scene === 'map'), hours: scene === 'clock' || scene === 'table' && length <= 98 || shown === 'week:hours' || shown === 'sessions:blocks' });
  const yearFacts = useFacts(active && showReport && scene === 'year' && (deep || value), yearView, yearView, { days: true, hours: false });

  // The saved limits, the work blocks and the plans. Only the pictures that show them ask for them.
  const limited = capacity || shown === 'sessions:blocks' || shown === 'week:review', [minute, setMinute] = useState(() => Date.now() / 1000), [planRevision, setPlanRevision] = useState(0);
  useEffect(() => { if (!active || !limited) return; setMinute(Date.now() / 1000); const timer = window.setInterval(() => setMinute(Date.now() / 1000), 60_000); return () => window.clearInterval(timer); }, [active, limited]);
  const work = useCapacity(active && limited, activeProfiles, quotas, revision + planRevision, minute, shown === 'left:plans' || shown === 'left:history'), millis = Math.floor(minute * 1000);
  const weatherOn = activeProfiles.some(p => work.reports[p.id]?.weather), weather = useWeather(active && capacity, weatherOn, revision), read = hasAccounts && activeProfiles.every(p => work.data[p.id] !== undefined);
  const limitsAt = (all: Gallery, now: number) => all.limitsOf({ profiles: activeProfiles, quotas, now, stamp: time => acts.current.dates.format(time), work, weather: weather.view, open: detail => acts.current.openDetail(detail) });
  const limits = useMemo(() => limited && pictures ? limitsAt(pictures, millis) : [], [limited, pictures, profileKey, quotas, millis, work.reports, weather.view]);
  const plans = useMemo(() => { const lists = activeProfiles.map(profile => ({ profile, own: work.data[profile.id] })); return lists.some(l => l.own === undefined || l.own && l.own.subscriptions === undefined) ? null : lists.flatMap(({ profile, own }) => (own?.subscriptions ?? []).map(terms => ({ profile, terms }))); }, [profileKey, work.data]);
  const [planFor, setPlanFor] = useState<string | null>(null), openPlan = (id: string | null) => { setPlanFor(id); setDialog('plan'); };
  const [agents, setAgents] = useAgentActivity(active && !waiting && (shown === 'sessions:agents' || !scenes.includes('sessions')));

  // A replay shows the first day, then one more at each step, or one saved reading after the other.
  const history = shown === 'left:history', from = custom?.since ?? localView?.startDate, to = custom?.until ?? localView?.endDate, lastDay = yearView?.endDate || localView?.endDate;
  const marks = useMemo(() => { if (!localView?.dated || history) return []; const n = span(localView.startDate, localView.endDate), by = Math.max(1, Math.round(n / 90)); return Array.from({ length: n }, (_, i) => i).filter(i => (n - 1 - i) % by === 0).map(i => addDays(localView.startDate, i)); }, [localView, history]);
  const readingsOf = useMemo(() => history && pictures ? thin(pictures.moments(limits, millis - pictures.spanOf(span_), millis)) : [], [history, pictures, limits, millis, span_]);
  useReplay(steps, history ? readingsOf.length : marks.length, history ? !!pictures && read : usage.settled && facts.daysReady, active);
  useEffect(() => { if (playing && !history && facts.failed) stop(); }, [playing, history, facts.failed]);
  const step = at === null || at < 0 ? null : at, cutDay = step !== null && !history ? marks[step] ?? null : null, cutTime = step !== null && history ? readingsOf[step] ?? null : null;
  const replay = () => {
    if (playing) { stop(); return; }
    if (!history) {
      if (!showReport) return;
      if (scene === 'table' || capacity || chart && scene === 'days') goTo('days', 'columns'); else if (scene === 'sessions') pick('sessions', 'days'); else if (scene && still.has(shown)) pick(scene, sceneOptions[scene][0]![0]);
      if (custom && custom.since === custom.until) setCustom(null);
    }
    tip.hide(); setAt(-1);
  };

  const cutFacts = useMemo(() => cutDay ? upTo(facts, cutDay) : facts, [facts, cutDay]);
  const played = useMemo(() => cutDay && usedView?.available ? until(usedView, cutFacts, cutDay) : usedView, [usedView, cutFacts, cutDay]);
  const narrowed = useMemo(() => played?.available && deep ? narrow(played, cutFacts, pin) : played, [played, cutFacts, pin, deep]);
  const held = useRef<LocalUsageView | null>(null), shownView = narrowed ?? (facts.failed ? played : held.current ?? played);
  held.current = shownView;
  // The same data with each count replaced by its estimate. A part with no estimate has no count.
  const priced = useMemo(() => value && showReport && scene !== 'year' && shownView ? valued(shownView, cutFacts, deep ? pin : null) : null, [value, showReport, scene, shownView, cutFacts, deep, pin]);
  const pricedYear = useMemo(() => value && showReport && scene === 'year' && yearView ? valued(yearView, yearFacts, deep ? pin : null) : null, [value, showReport, scene, yearView, yearFacts, deep, pin]);
  const estimate = priced ?? pricedYear, unit = useMemo(() => value ? { ...valueUnit, missing: estimate?.missing ?? false, gaps: estimate?.gaps ?? new Set<string>() } : tokenUnit, [value, estimate]);
  const before = deep ? null : usage.previous, previous = useMemo(() => before && value ? valued(before, noFacts).view : before, [before, value]);

  // A colour step belongs to a model, not to a rank. The three largest models of the year in each tool have one.
  const inks = useMemo(() => { const out = new Map<string, string>(), all = yearView?.available && yearView.models.length ? yearView : localView; for (const own of allTools) (all?.models ?? []).filter(m => m.tool === own && m.totalTokens !== null).sort((a, b) => BigInt(b.totalTokens!) > BigInt(a.totalTokens!) ? 1 : -1).slice(0, 3).map(m => `model:${m.tool}:${m.model}`).sort().forEach((key, i) => out.set(key, `${localLogToolTints[own]}:${[3, 1, 2][i]}`)); return out; }, [yearView, localView]);
  const ink = useMemo(() => (key: string) => inks.get(key) ?? 'other', [inks]);
  // The dock reads entities from a view. A pinned session brings the sessions around it, because a year has too many to relate.
  const world = useMemo<World>(() => {
    const rest = { profiles: activeProfiles, quotas };
    if (!usedView?.available || !pin?.startsWith('session:') || usedView.sessions.some(s => sessionKey(s) === pin)) return { ...rest, view: usedView };
    const all = [...facts.days.values()].flatMap(d => d.sessions), own = all.find(s => sessionKey(s) === pin); if (!own) return { ...rest, view: usedView };
    const mates = all.filter(s => s.tool === own.tool && s.project === own.project), k = mates.indexOf(own);
    return { ...rest, view: { ...usedView, sessions: mates.slice(Math.max(0, k - 24), k + 25) } };
  }, [usedView, facts, pin, profileKey, quotas]);

  // A column of the Map must have room, so a long range has no weeks and one month has no months.
  const columns = ([['weekday', 'Weekdays'], ['week', 'Weeks'], ['month', 'Months']] as const).filter(([id]) => id === 'weekday' || (id === 'week' ? length > 7 && length <= 98 : !!localView?.dated && localView.startDate.slice(0, 7) !== localView.endDate.slice(0, 7))), column = columns.some(([id]) => id === wish) ? wish : 'weekday';
  const tints = shown === 'days:columns' ? [['tools', 'Tools'], ['models', 'Models']] as const : scene === 'clock' || shown === 'week:hours' || shown === 'year:calendar' ? [['tools', 'Tools'], ['tokens', 'Tokens']] as const : null;
  const colour = shown === 'days:columns' ? colours.days : tints ? colours.time : 'models';
  const base = useMemo<Base>(() => ({
    view: showReport ? priced?.view ?? shownView ?? noUsage : noUsage, previous, year: pricedYear?.view ?? yearView, facts: pricedYear?.facts ?? priced?.facts ?? (scene === 'year' && yearFacts.daysReady ? yearFacts : cutFacts), missing: estimate?.missing ?? false, gaps: estimate?.gaps ?? new Set<string>(),
    pin, tool, measure: value ? 'value' : 'tokens', today: yearView?.endDate ?? null, colour, column, day: day && localView && day >= localView.startDate && day <= localView.endDate ? day : null, ink, ...(cutDay ? { cut: cutDay } : {}), limits, work, now: millis,
    agents: { view: agents ?? undefined, set: setAgents }, spot, put: next => setSpot(now => ({ ...now, ...next })), unfold: (a, b) => acts.current.unfold(a, b), when: time => acts.current.dates.format(time), toggle: key => acts.current.toggle(key), select: (a, b) => acts.current.select(a, b), open: detail => acts.current.openDetail(detail),
    go: (id, next, date) => { if (date) setDay(date); acts.current.goTo(id as View, next); },
  }), [showReport, shownView, priced, previous, pricedYear, yearView, yearFacts, cutFacts, estimate, scene, pin, tool, value, colour, column, day, localView, ink, cutDay, limits, work.reports, work.pending, work.change, millis, agents, spot]);

  const connect = <Button disabled={busy} variant={scene === null ? 'default' : 'outline'} onClick={() => { const action: AccountAction = suggestion ? { kind: 'add', provider: suggestion.connection } : { kind: 'add' }, own = acts.current; if (own.onAccountAction) own.onAccountAction(action); else own.onAccounts(); }}
    data-overview-add-account data-connection-suggestion={suggestion?.connection}>{scene === null && (suggestion ? <ArrowIcon /> : <PlusIcon />)}{suggestion ? `Connect ${providerConnectionNames[suggestion.connection]}` : 'Add account'}</Button>;
  const accountsWaiting = expectedProfiles > 0 && profiles.length === 0 && !accountsFailed;
  // A first run has no logs and no accounts: the board stays dark, and one card has the one action.
  const welcome = <div className="overview-welcome" data-overview-welcome><h2>{usage.failed ? 'Saved usage could not be read' : expectedProfiles > 0 ? 'Accounts could not be loaded' : 'No usage found yet'}</h2>
    {usage.failed ? <p role="alert">OpenUsage could not read saved local usage. Try again.</p> : expectedProfiles === 0 && tools.length > 0 && <FoundTools tools={tools} />}
    {expectedProfiles > 0 ? <Button onClick={() => acts.current.onAccounts()}>Open Accounts</Button> : connect}</div>;

  const ghostOn = activeProfiles.some(p => work.reports[p.id]?.ghost), ghost = shown === 'left:now' ? ghostControls({ profiles: activeProfiles, work, openDetail }) : null;
  const whole = useRef<Base | null>(null), locks = useRef(new Map<string, Map<string, unknown>>());
  if (!cutDay) { whole.current = base; locks.current.clear(); }
  const make = useMemo<((w: number, h: number) => Layout) | null>(() => {
    if (hold || scene === null && accountsWaiting) return (w, h) => unlit(w, h, 'Loading…');
    if (scene === null) return (w, h) => ({ ...none(w, h, null), side: { kind: 'gate', node: welcome } });
    if (chart || ledger) return null;
    if (capacity) return (w, h) => {
      if (!pictures || !limits.length && pending) return unlit(w, h, 'Loading…');
      if (!limits.length && option !== 'plans') return pictures.empty(w, h);
      return pictures[option as 'now' | 'forecast' | 'history' | 'compare' | 'weather' | 'plans']({ w, h, rows: limits, now: millis, pin, ghost: ghostOn, times, toggle: key => acts.current.toggle(key), span: span_, cut: cutTime, plans, year: yearView, addPlan: () => openPlan(null), openPlan: plan => openPlan(plan.profile.id),
        weather: { on: weatherOn || (read ? false : null), settled: weather.settled, control: <WeatherSwitch profiles={activeProfiles} work={work} look="key" /> } });
    };
    const draw = scene === 'total' ? total : pictures?.drawing(scene, option);
    if (!draw) return (w, h) => unlit(w, h);
    return (w, h) => {
      if (!base.cut || !whole.current) return marked({ ...base, w, h, hold: (_, own) => own }, draw({ ...base, w, h, hold: (_, own) => own }));
      // Every scale of a replay comes from the whole period, so a key is worth the same from the first day to the last.
      const name = `${shown}:${w}:${h}`; let lock = locks.current.get(name);
      if (!lock) { lock = new Map(); locks.current.set(name, lock); draw({ ...whole.current, w, h, hold: keep(lock) }); }
      const own = { ...base, w, h, hold: keep(lock) }; return marked(own, draw(own));
    };
  }, [base, scene, option, hold, accountsWaiting, chart, ledger, capacity, pictures, limits, pending, plans, cutTime, span_, times, weatherOn, weather.settled, ghostOn, read, busy, suggestion?.connection, usage.failed, expectedProfiles, tools]);

  const reset = () => {
    if (playing) { stop(); return true; }
    if (canRestore) { restore(); return true; }
    if (pin !== null) { setFocus(null); setPin(null); return true; }
    if (custom || usage.tool) { setCustom(null); usage.setTool(null); return true; }
    return false;
  };
  const [stageNode, setStageNode] = useState<HTMLElement | null>(null), slot = useAccountSlot('workspace-tools');
  useWheel(stageNode, by => { const next = scenes[scenes.indexOf(scene ?? scenes[0]!) + by]; if (next) goTo(next); });
  const rangeName = custom ? custom.since === custom.until ? monthDay(custom.since) : `${monthDay(custom.since)} – ${monthDay(custom.until)}` : usage.days === 365 ? 'Last year' : `Last ${usage.days} days`;
  const tabs = scenes.map(id => ({ id, name: sceneNames[id] })), split = !usage.source && usage.separate.length === 0;
  const share = localView?.available && localView.tools.length > 0 && <ShareButton label="Share Story" scope={usage.history} {...(shown === 'days:fingerprint' && !tool && !deep && !custom ? { fingerprint: usage.days === 365 ? 'year' : `${usage.days as 7 | 30 | 90}d` } as const : {})} />;
  const boardOf = (id: 'plan' | 'history') => <Workbench state={work} profiles={activeProfiles} quotas={quotas} option={id} now={millis} change={mode => pick('left', mode === 'replay' ? 'history' : mode)} usage={yearView} inspect={date => { select(date, date); goTo('days', 'columns'); }} pin={pin} />;
  const panel = (): ReactNode => {
    if (shown === 'left:plan') return boardOf('plan');
    if (!usedView) return null;
    switch (shown) {
      case 'parts:waffle': return <TokenTypes view={usedView} />;
      case 'days:bars': return <LocalUsed view={priced?.view ?? usedView} range={rangeName} onOpen={() => goTo('table')} active={active} dates={usage.range} tool={tool} profileLabels={Object.fromEntries(activeProfiles.map(profile => [profile.id, profile.label]))} />;
      case 'days:models': return <ModelRiver view={usedView} active={active} measure={value ? 'value' : 'tokens'} />;
      case 'week:average': return <div className="explore-pair"><Rhythm view={usedView} active={active} days={usage.days as 7 | 30 | 90 | 365} tool={tool} /><DayClock active={active} tool={tool} /></div>;
      case 'year:months': return <YearAndMonths active={active} tool={tool} priced={value ? yearFacts.daysReady ? pricedYear?.view ?? null : null : undefined} />;
      case 'parts:sunburst': return <Sunburst view={priced ? { ...priced.view, sessions: pricedSessions(priced.view.sessions)[0] } : usedView} />;
    }
    return null;
  };
  // What stands under the board of a Left picture, in the same frame.
  const below = (): ReactNode => shown === 'left:history' ? <><div className="explore-pair"><ResetTrack profiles={activeProfiles} quotas={quotas} /><QuotaLines profiles={activeProfiles} revision={revision} active={active} autoLoad /></div>{boardOf('history')}</>
    : shown === 'left:compare' ? <><div className="left-donuts">{activeProfiles.map(profile => { const limit = quotas[profile.id]?.limits[0]; return <AccountDonut key={profile.id} label={profile.label} provider={profile.provider ?? 'codex'} window={limit?.primary ?? limit?.secondary ?? null} />; })}</div><QuotaCompare profiles={activeProfiles} revision={revision} readings={readings} monitoring={monitoring} onOpenAccount={onOpenAccount} /></>
    : shown === 'left:plans' && plans?.length ? <Plans state={work} profiles={activeProfiles} now={millis} replay={(a, b) => { work.select({ from: a, to: b }); pick('left', 'history'); }} /> : null;
  const under = capacity && below();
  // A view change leaves these parts as they are, so only the stage renders again.
  const openWindow = useRef((_key: string) => {}); openWindow.current = key => withGallery(all => limitsAt(all, Date.now()).find(row => row.key === key)?.inspect());
  const accounts = accountsFailed ? 'failed' as const : accountsWaiting || pending ? 'loading' as const : 'ready' as const, connects = scene !== null && !waiting && (!!suggestion || !hasAccounts && !accountsWaiting);
  const layout = useOverviewLayout(), cards = useMemo(() => shownCards(layout.layout), [layout.layout]);
  const side = useMemo(() => <Side view={showReport ? played : null} previous={cutDay || deep ? null : usage.previous} facts={cutFacts} cut={cutDay} profiles={activeProfiles} quotas={quotas} ink={ink} active={active} loading={waiting} accounts={accounts} onWindow={key => openWindow.current(key)} connect={connects && connect} cards={cards.side} />,
    [cards, showReport, played, cutDay, deep, usage.previous, cutFacts, profileKey, quotas, ink, active, waiting, accounts, connects, busy, suggestion?.connection]);
  const stats = useMemo(() => cards.summary.length > 0 && <div className="deck-stats"><StatStrip cells={cards.summary} view={showReport ? shownView : null} previous={cutDay || deep ? null : usage.previous} periodName={custom ? `${length} ${length === 1 ? 'day' : 'days'}` : usage.days === 365 ? 'year' : `${usage.days} days`} profiles={activeProfiles} quotas={quotas} loading={waiting} accounts={accounts} /></div>, [cards, showReport, shownView, cutDay, deep, usage.previous, custom, length, usage.days, profileKey, quotas, waiting, accounts]);
  const strip = <YearStrip year={showReport && yearView?.dated ? yearView : null} tool={tool} from={from ?? ''} to={to ?? ''} cut={cutDay} playing={playing} onRange={select} onDrag={usage.setDragging} onReplay={replay} />;
  const extra = <>
    {canRestore && <Button className="stage-key" variant="outline" onClick={restore}>Back to {returnTo.mode === 'fingerprint' ? 'Fingerprint' : 'Records'}</Button>}
    {tints && !hold && <Segmented label="Color by" value={colour as string} options={tints as readonly (readonly [string, string])[]} onChange={next => setColours(now => scene === 'days' ? { ...now, days: next as Colours['days'] } : { ...now, time: next as Colours['time'] })} />}
    {scene === 'map' && !hold && columns.length > 1 && <Segmented label="Columns" value={column} options={columns} onChange={setColumn} />}
    {history && <Segmented label="Time" value={span_} options={[['day', 'Day'], ['week', 'Week']] as const} onChange={next => { stop(); setSpan(next); }} />}
  </>;
  const legend = (layout: Layout | null) => !capacity && showReport && localView && shownView ? <Legend all={localView} view={priced?.view ?? shownView} amounts={layout?.amounts} tool={tool} u={value ? valueUnit : tokenUnit} onTool={split ? next => { stop(); usage.setTool(next); } : null} /> : <></>;
  const counted = priced?.view ?? shownView, note = showReport && !capacity && counted?.dated && scene !== 'year' && (chart || scene === 'table') ? <><b>{unit.exact(sum(counted.tools.map(t => BigInt(t.totalTokens))))}</b> {unit.word}, {rangeOf(counted.startDate, counted.endDate)}</> : null;
  const setPeriod = (days: number) => { stop(); setCustom(null); usage.setDays(days); };
  const find = <Button variant="outline" onClick={() => setFinding(true)} aria-keyshortcuts="Control+K" data-find-open><SearchIcon />Find</Button>;
  const deck = <>
    {synthetic && <p className="overview-fixture-label">Synthetic test data</p>}
    {phone ? <>
      <Button variant="outline" disabled={off} aria-label={value ? 'Estimated value, switch to tokens' : 'Tokens, switch to estimated value'} onClick={() => setMeasure(value ? 'tokens' : 'value')}>{value ? 'Estimated value' : 'Tokens'}</Button>
      <Button variant="outline" aria-haspopup="dialog" onClick={() => setDialog('period')}>{custom ? rangeName : periods.find(([days]) => days === usage.days)![1]}</Button>
    </> : <>
      <Segmented label="Measure" value={value ? 'value' : 'tokens'} options={measures} off={off ? ['value'] : []} onChange={setMeasure} data-overview-measure="" />
      <Segmented label="Period" value={custom ? 0 : usage.days} options={periods} onChange={setPeriod} />
    </>}
    {!ledger && usage.separate.length > 0 && usage.combined && <ScopeChoice view={{ ...usage.combined, scopes: usage.combined.scopes.filter(s => s.kind === 'combined' || s.timeZone !== null) }} scope={usage.history} onChange={id => { stop(); usage.selectScope(id === 'combined' ? null : id); usage.setTool(null); setPin(null); }} />}
    {split && usage.tools.length > 0 && <Segmented<LocalLogTool | 'all'> label="Tool" value={tool ?? 'all'} options={[['all', <><span className="deck-long">All tools</span><span className="deck-short" aria-hidden="true">All</span></>], ...usage.tools.map(t => [t, <><i data-tint={localLogToolTints[t]} aria-hidden="true" />{localLogToolNames[t]}</>] as const)]} onChange={next => { stop(); usage.setTool(next === 'all' ? null : next); }} />}
    {!phone && <><Button variant="outline" className="deck-dates" aria-haspopup="dialog" aria-pressed={!!custom} disabled={!from} onClick={() => setDialog('dates')}>Dates</Button>{scanButton}</>}
  </>;
  const loaded = !hold && (chart || ledger);
  return <HistoryScope.Provider value={usage.history}><section className="overview-dashboard deck" aria-label="Usage overview" data-overview data-overview-scene={scene ?? undefined} data-facts={facts.daysReady ? 'ready' : undefined} aria-busy={pending || waiting}>
    {slot && active && createPortal(phone ? <>{scanButton}{share}<Button variant="outline" className="menu-key" aria-label="Menu" aria-haspopup="dialog" onClick={() => setDialog('menu')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg></Button></> : <>{find}<Button variant="outline" aria-haspopup="dialog" data-overview-layout-open onClick={() => setDialog('cards')}><CardsIcon />Cards</Button>{share}</>, slot)}
    <Find world={world} sections={tabs} active={active} shown={finding} onShown={setFinding} onSection={id => goTo(id as View)} onEntity={found => found === 'Account' ? onAccounts() : goTo(found === 'Window' ? 'left' : found === 'Session' ? 'sessions' : found === 'Weekday' || found === 'Token type' ? 'parts' : 'map', found === 'Weekday' ? 'weekday' : found === 'Token type' ? 'type' : found === 'Project' ? 'project' : found === 'Model' ? 'model' : undefined)} />
    <ToolSheets open={dialog} onOpen={setDialog} periods={periods} period={custom ? 0 : usage.days} onPeriod={setPeriod} dates={from && to && lastDay ? { since: from, until: to, last: lastDay } : null} onRange={next => select(next.since, next.until)} onFind={() => setFinding(true)} share={share} />
    <LayoutSheet open={dialog === 'cards'} onClose={() => setDialog(null)} layout={layout.layout} onChange={layout.change} failed={layout.failed} />
    <Sheet title="Plans" size="medium" open={dialog === 'plan'} onClose={() => { setDialog(null); setPlanRevision(n => n + 1); }}><PlanSheet profiles={activeProfiles} first={planFor} /></Sheet>
    <SceneBar scenes={tabs} scene={scene} active={active} onScene={id => goTo(id as View)} onReset={reset} onReplay={replay}>{deck}</SceneBar>
    <div className="deck-notices">{notices}{!waiting && !scenes.includes('sessions') && <AgentActivity view={agents} />}</div>
    <div className="deck-stage" tabIndex={-1} ref={setStageNode} data-stage-panel={scene === 'sessions' && !loaded && !under ? shown : undefined}>
      <Stage id={hold || scene === null && accountsWaiting ? 'waiting' : scene === null ? 'empty' : ledger && scene !== 'table' ? null : scene} option={option} make={make} hidden={loaded} flow={usage.dragging || step !== null} options={hold ? [] : options} onOption={next => scene && pick(scene, next)} onDrawn={tell} extra={extra} legend={legend} note={note}
        room={capacity || tall.has(shown) ? 'tall' : scene === 'year' || scene === 'clock' || scene === 'week' || scene === 'map' || scene === 'days' && option !== 'columns' ? 'mid' : undefined}
        head={shown === 'left:now' && pictures && limits.length > 0 && <pictures.Lead rows={limits} pin={pin} now={millis} onUnpin={() => { setFocus(null); setPin(null); }} tools={<>{ghost?.toggle}{ghost?.help}<WeatherSwitch profiles={activeProfiles} work={work} look="toggle" /></>} weather={row => weatherLine(weatherFor(weather.view, row.profile.id, row.minutes), weather.settled && row.weatherOn)} />}
        below={under && <div className="stage-panel" key={shown} data-stage-panel={shown}><Suspense fallback={loadingPanel}>{under}</Suspense></div>}>
        {loaded && ledger && <div className="stage-panel records" key="records" data-stage-panel={shown}><Suspense fallback={loadingPanel}><Ledger active={active} mode={scene === 'table' ? 'rows' : 'picture'} picture={option} range={usage.range} view={localView} failed={usage.failed} facts={facts} tool={tool} value={value} /></Suspense></div>}
        {loaded && chart && <div className="stage-panel" key={shown} data-stage-panel={shown}><UnitContext.Provider value={unit}><Suspense fallback={loadingPanel}>{panel()}</Suspense></UnitContext.Provider></div>}
      </Stage>
    </div>
    {shown !== 'left:plan' && <div className="deck-dock"><EntityDock world={world} active={active} /></div>}
    <div className="deck-strip">{strip}</div>
    {stats}
    {side}
  </section></HistoryScope.Provider>;
}

function PlanSheet({ profiles, first }: { profiles: ProfileRecord[]; first: string | null }) {
  const [busy, setBusy] = useState(false);
  return <Suspense fallback={loadingPanel}><SubscriptionEditor profiles={profiles} first={first} busy={busy} setBusy={setBusy} /></Suspense>;
}
