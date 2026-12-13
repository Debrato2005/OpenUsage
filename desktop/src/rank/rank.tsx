import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type LeaderboardFieldBin, type LeaderboardMetric, type LeaderboardPeriod, type LeaderboardRank, type LeaderboardRow, type LeaderboardView, type LocalUsageView } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { SearchIcon } from '../icons';
import { LeaderboardSettings, failure } from '../leaderboard';
import { dollars, useLocalUsage } from '../local-usage';
import { localLogToolTints } from '../local-tools';
import { Roll } from '../stage/roll';
import { apportion } from '../report/groups';
import { useDateFormat } from '../time-display';
import { Segmented } from '../viz';
import { compactCount } from '../overview-charts';
import { Duel } from './duel';
import { FieldChart } from './chart';
import { displayScore, Face, includesScore, localTotals, money, nice, scaleText, score, whole, wouldBe, type Mine } from './field';
import '../ledger/ledger.css';
import '../overview-strip.css';
import './rank.css';

const exact = new Intl.NumberFormat('en-US');
// A last-active day is a calendar date, so no time zone may move it.
const dayFormat = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const day = (text: string) => dayFormat.format(new Date(`${text}T00:00:00Z`));
const na = 'Not available';
const estimate = (value: bigint | null) => value === null ? na : `${money(String(value))} at public API prices, not money paid`;
const price = (value: bigint | null) => value === null ? na : value > 0n && value < 5_000n ? '<$0.01' : dollars(value);
const periods = [['7d', '7 days'], ['30d', '30 days'], ['all', 'All time']] as const;
const metrics = [['tokens', 'Tokens'], ['value', 'Estimated value']] as const;
const sent = ['Date', 'Tool', 'Model', 'Token counts', 'Estimated value', 'Random device ID'], kept = ['Prompts', 'Code', 'Paths', 'Project names', 'Emails', 'Account IDs'];
const views = [['field', 'Field'], ['board', 'Board']] as const;
// The chosen view stays when the page closes and opens again.
const prefs = { view: 'field' as (typeof views)[number][0] };
const targetPlaces = [10n, 5n, 1n];
const initials = (login: string) => login.slice(0, 2).toUpperCase();
// The service reads one rank at a time, so a new choice waits for the last reply.
let tail: Promise<void> = Promise.resolve();

type Read = { key: string; rank: LeaderboardRank | null; error: string | null };
/** One read for the chosen scope. It runs only when the page is open and the user has chosen a scope or asked again. */
function useRank(on: boolean, joined: boolean, period: LeaderboardPeriod, metric: LeaderboardMetric, again: number) {
  const [state, setState] = useState<Read | null>(null);
  const key = `${joined}:${period}:${metric}:${again}`;
  useEffect(() => {
    if (!on) { setState(null); return; }
    let current = true;
    tail = tail.then(async () => {
      if (!current) return;
      try { const rank = await invoke('load_leaderboard_rank', { period, metric, board: true }); if (current) setState({ key, rank, error: null }); }
      catch (cause) { if (current) setState({ key, rank: null, error: failure(cause) }); }
    });
    return () => { current = false; };
  }, [on, key]);
  // The last reply stays on screen while the next one loads, so rows can move to their new places.
  return { read: on ? state : null, loading: on && state?.key !== key };
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
type Entry = { key: string; kind: 'row' | 'me' | 'ghost'; rank: string | null; login: string; tokens: bigint | null; value: bigint | null; row: LeaderboardRow | null };
const entryOf = (row: LeaderboardRow, kind: 'row' | 'me'): Entry => ({ key: row.login, kind, rank: row.rank, login: row.login, tokens: BigInt(row.totalTokens), value: row.estimatedValueMicros === null ? null : BigInt(row.estimatedValueMicros), row });
const pointOf = (entry: Entry, metric: LeaderboardMetric) => metric === 'tokens' ? entry.tokens : entry.value;
// A local projection never renumbers the public standings or claims a second public row at that rank.
const placeKey = (entry: Entry) => entry.kind === 'ghost' ? 'local' : entry.rank;
const placeLabel = (entry: Entry) => entry.rank === null ? '–' : (entry.kind === 'ghost' ? '~' : '') + whole(entry.rank);

export function Rank(props: { busy: boolean }) { return <Page {...props} />; }

/** The self-reported leaderboard. The public standings load when the page opens or its scope changes, never before (SC-035). */
function Page({ busy }: { busy: boolean }) {
  const [period, setPeriod] = useState<LeaderboardPeriod>('30d');
  const [metric, setMetric] = useState<LeaderboardMetric>('tokens');
  const [again, setAgain] = useState(0);
  const [view, setView] = useState<LeaderboardView | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [shape, setShape] = useState(prefs.view);
  const [jump, setJump] = useState<{ row: LeaderboardRow | null } | null>(null);
  const [inspect, setInspect] = useState<LeaderboardFieldBin | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const [finding, setFinding] = useState(false);
  const findButton = useRef<HTMLButtonElement>(null), search = useRef<HTMLInputElement>(null), results = useRef<HTMLOListElement>(null);
  const showList = shape === 'field' || finding;
  useLayoutEffect(() => { if (finding) search.current?.focus(); }, [finding]);
  const chooseShape = (next: typeof prefs.view) => {
    prefs.view = next;
    setShape(next);
    setFinding(false);
    setFind('');
    setInspect(null);
    setHighlight(null);
  };
  const [room, setRoom] = useState(300);
  const joined = view?.configured === true && view.enrollment === 'joined';
  const unavailable = view !== null && (!view.configured || !['not_joined', 'pending', 'joined'].includes(view.enrollment));
  const { read, loading } = useRank(view !== null && !unavailable, joined, period, metric, again);
  const week = useLocalUsage(true, { days: 7 }, 'day', 'combined', true).view, month = useLocalUsage(true, { days: 30 }, 'day', 'combined', true).view;
  // A year of local history is not an all-time total.
  const localOf = (p: LeaderboardPeriod): LocalUsageView | null => p === '7d' ? week : p === '30d' ? month : null;
  // A confirmed upload changes the rank.
  const upload = view?.operation?.phase === 'finished' && view.operation.kind === 'sync' && view.operation.outcome.state === 'synced' ? view.operation.id : null;
  useEffect(() => { if (upload) setAgain(n => n + 1); }, [upload]);
  const dates = useDateFormat(), openDetail = useOpenDetail();

  // What the rows show belongs to the last reply, so the scope of that reply decides the arithmetic.
  const rank = read?.rank ?? null, scope = rank?.metric ?? metric, board = rank?.board ?? null, listed = board ?? [], own = joined ? rank?.entry ?? null : null;
  const mine: Mine | null = !joined && rank && rank.period !== 'all' ? localTotals(localOf(rank.period)) : null;
  const mineScore = mine ? scope === 'tokens' ? mine.tokens : mine.value : null;
  const spot = !joined && board && mineScore !== null ? wouldBe(board, scope, mineScore) : null;
  // The public board and own rank arrive from separate reads. A place alone cannot identify the person.
  const entries: Entry[] = listed.map(row => entryOf(row, own?.login === row.login ? 'me' : 'row'));
  if (own && !listed.some(row => row.login === own.login)) entries.push(entryOf(own, 'me'));
  if (spot && mine) entries.splice(spot.index, 0, { key: ':local', kind: 'ghost', rank: spot.below ? null : String(spot.index + 1), login: 'You, not joined', tokens: mine.tokens, value: mine.value, row: null });
  const youAt = entries.findIndex(entry => entry.kind !== 'row');
  const needle = find.trim().toLowerCase().replace(/^@/, '');
  const matches = needle ? entries.filter(entry => entry.login.toLowerCase().includes(needle)) : entries;
  const highlighted = entries.find(entry => entry.key === highlight);
  // One tab stop per list, not 200 stops between the controls and the summary.
  const activeKey = focused ?? entries[youAt]?.key;
  const stop = (list: Entry[]) => list.some(entry => entry.key === activeKey) ? activeKey : list[0]?.key;
  const boardStop = stop(entries), listStop = stop(matches);

  const place = own ? BigInt(own.rank) : spot ? BigInt(spot.index + 1) : null, ownScore = own ? score(own, scope) : mineScore;
  const otherMetric = scope === 'tokens' ? 'value' : 'tokens';
  const listMetric = shape === 'board' && entries.some(e => pointOf(e, otherMetric) !== null) ? otherMetric : scope;
  const people = rank?.totalParticipants ? BigInt(rank.totalParticipants) : null;
  const percent = own && place !== null && people !== null && people > 1n ? (people - place) * 1000n / (people - 1n) : null;
  // Exact distances. A row without an estimate gives none.
  const away = (row: LeaderboardRow | null) => { if (!row || ownScore === null) return null; const a = score(row, scope); return a === null ? null : a > ownScore ? a - ownScore : ownScore - a; };
  const full = (value: bigint | null) => value === null ? na : scope === 'tokens' ? exact.format(value) : money(String(value));
  const targets = place === null ? [] : [place - 1n, ...targetPlaces].filter((r, i, all) => r > 0n && r < place && all.indexOf(r) === i).flatMap(r => listed.filter(row => row.login !== own?.login && BigInt(row.rank) === r));
  const placeText = loading ? 'Loading…' : own ? `#${whole(own.rank)}` : spot ? spot.below ? `Below #${listed.length}` : `#${spot.index + 1}` : null;
  const name = periods.find(([id]) => id === (rank?.period ?? period))![1];

  const scopeRows = rank && <><dt>Period</dt><dd>{name}</dd><dt>Rank by</dt><dd>{metrics.find(([id]) => id === rank.metric)![1]}</dd>{rank.snapshotAt && <><dt>Snapshot</dt><dd><time dateTime={rank.snapshotAt} title={rank.snapshotAt}>{dates.format(new Date(rank.snapshotAt))}</time></dd></>}<dt>Source</dt><dd>Self-reported. The service cannot prove a total.</dd></>;
  const openEntry = (entry: Entry) => {
    if (entry.kind === 'ghost') {
      openDetail({ label: 'Your place details', title: 'You, not joined', content: <dl className="detail-rows"><dt>Place</dt><dd>{spot?.below ? `Below #${listed.length}` : `#${spot!.index + 1}`}</dd><dt>Tokens on this device</dt><dd>{exact.format(entry.tokens!)}</dd><dt>Estimated value</dt><dd>{estimate(entry.value)}</dd>{scopeRows}<dt>Sent to the service</dt><dd>Nothing</dd></dl> });
      return;
    }
    const row = entry.row!, mineRow = entry.kind === 'me';
    const you = entries[youAt];
    const rival = mineRow ? entries.find(e => e.kind === 'row') : you;
    openDetail({ label: mineRow ? 'Self-reported rank' : `${row.login} details`, title: mineRow ? 'Self-reported rank' : <bdi>{row.login}</bdi>, content: <>
      {rival && <Duel first={mineRow ? entry : { ...rival, personal: true, login: 'You' }} second={mineRow ? rival : entry} initial={scope} />}
      <dl className="detail-rows">
      <dt>Rank</dt><dd>{whole(row.rank)}</dd><dt>Account</dt><dd><bdi>@{row.login}</bdi></dd>
      <dt>Total tokens</dt><dd>{whole(row.totalTokens)}</dd><dt>Estimated value</dt><dd>{estimate(entry.value)}</dd>
      <dt>Active days</dt><dd>{whole(row.activeDays)}</dd><dt>Last active</dt><dd>{day(row.lastActive)}</dd>
      {!mineRow && ownScore !== null && <><dt>From you</dt><dd>{full(away(row))}{scope === 'tokens' && ' tokens'}</dd></>}
      {mineRow && people !== null && <><dt>Participants</dt><dd>{exact.format(people)}</dd></>}{scopeRows}
    </dl></> });
  };

  // Rows and bars. One square is a round number that lets the longest bar fit.
  const head = useRef<HTMLSpanElement>(null), scroll = useRef<HTMLDivElement>(null), join = useRef<HTMLButtonElement>(null), step = useRef(44);
  useLayoutEffect(() => { const node = head.current; if (!node) return; const watch = new ResizeObserver(() => setRoom(node.getBoundingClientRect().width)); watch.observe(node); return () => watch.disconnect(); }, [shape]);
  const columns = Math.max(1, Math.floor((room - 12) / 10)), top = entries.reduce((m, e) => { const v = pointOf(e, scope); return v !== null && v > m ? v : m; }, 0n), one = nice((top + BigInt(columns * 2) - 1n) / BigInt(columns * 2));
  const reveal = (index: number, smooth: boolean, always = true) => { const box = scroll.current; if (!box || index < 0 || !always && (index + 1) * step.current <= box.clientHeight) return; box.scrollTo({ top: Math.max(0, index * step.current - box.clientHeight / 2 + step.current / 2), behavior: smooth && !still() ? 'smooth' : 'auto' }); };
  // A new board shows the own row, and it scrolls only when the row would stay out of view.
  useEffect(() => { if (!jump) reveal(youAt, true, false); }, [rank, shape]);
  // Transfer focus after mounting the Board. Enter opens details, and Escape returns to the same row.
  useEffect(() => {
    if (shape !== 'board' || !jump) return;
    setJump(null);
    const index = jump.row ? entries.findIndex(entry => entry.key === jump.row?.login) : youAt;
    const entry = entries[index];
    if (!entry) return;
    scroll.current?.querySelectorAll<HTMLButtonElement>('[data-rank-row] button')[index]?.focus({ preventScroll: true });
    scroll.current?.scrollIntoView({ block: 'nearest' });
    reveal(index, true);
    setFlash(entry.key);
  }, [shape, jump]);
  const pickField = (you: boolean, row: LeaderboardRow | null) => { setJump(you ? { row: null } : row ? { row } : null); chooseShape('board'); };
  useEffect(() => { if (flash === null) return; const timer = window.setTimeout(() => setFlash(null), 1600); return () => window.clearTimeout(timer); }, [flash]);
  const arrows = (event: KeyboardEvent<HTMLOListElement>) => {
    const keys: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity };
    if (!(event.key in keys)) return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')], at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    event.preventDefault();
    const next = buttons[Math.max(0, Math.min(buttons.length - 1, at + keys[event.key]!))]!;
    next.focus({ preventScroll: true }); next.scrollIntoView({ block: 'nearest' });
  };
  const squares = (entry: Entry): ReactNode => {
    const value = pointOf(entry, scope);
    if (value === null) return null;
    const n = value === 0n ? 0 : Math.max(1, Number((value + one / 2n) / one));
    const split = entry.kind === 'ghost' && scope === 'tokens' ? mine : null;
    if (split && n > 0) {
      const counts = apportion(split.tools.map(t => t.tokens), n);
      return <span className="rank-sq" data-squares={n}>{split.tools.flatMap((t, i) => Array.from({ length: counts[i]! }, (_, k) => <i key={`${t.tool}${k}`} data-tint={localLogToolTints[t.tool]} />))}</span>;
    }
    return <span className="rank-run" data-squares={n}><i style={{ '--c': Math.floor(n / 2) } as CSSProperties} />{n % 2 === 1 && <i style={{ '--c': 1, '--r': 1 } as CSSProperties} />}</span>;
  };
  const rowOf = (entry: Entry, i: number) => {
    const tokens = entry.tokens === null ? na : exact.format(entry.tokens);
    return <li key={entry.key} ref={i === 0 ? node => { if (node?.offsetHeight) step.current = node.offsetHeight; } : null}
      data-rank-row={placeKey(entry)} data-you={entry.kind === 'row' ? undefined : entry.kind === 'ghost' ? 'local' : 'joined'}
      data-flash={flash === entry.key || undefined} data-top={entry.rank !== null && Number(entry.rank) <= 3 && entry.kind !== 'ghost' || undefined}
      style={{ '--i': i } as CSSProperties}>
      <button type="button" aria-haspopup="dialog" tabIndex={entry.key === boardStop ? 0 : -1}
        onFocus={() => setFocused(entry.key)} onClick={() => openEntry(entry)}>
        <span className="rank-place">{placeLabel(entry)}</span>
        <span className="rank-person" title={entry.login}><Face login={entry.login} /><bdi>{entry.login}</bdi></span>
        <span className="rank-barcell" aria-hidden="true">{squares(entry)}</span>
        <span className="rank-amount" data-primary={scope === 'tokens' || undefined} title={tokens}>
          <span className="sr-only">Tokens: </span>
          <span className="rank-full">{tokens}</span><span className="rank-short">{displayScore(entry.tokens, 'tokens')}</span>
        </span>
        <span className="rank-amount" data-primary={scope === 'value' || undefined} data-missing={entry.value === null || undefined} title={estimate(entry.value)}>
          <span className="sr-only">Estimated value: </span>
          <span className="rank-full">{price(entry.value)}</span><span className="rank-short">{displayScore(entry.value, 'value')}</span>
        </span>
        <span>{entry.row && <span className="sr-only">Active days: </span>}{entry.row ? whole(entry.row.activeDays) : '–'}</span>
        <span>{entry.row && <span className="sr-only">Last active: </span>}{entry.row ? day(entry.row.lastActive) : '–'}</span>
      </button>
    </li>;
  };

  const message = view === null ? 'Loading…' : unavailable ? 'Leaderboard not available' : read?.error && !joined ? 'Leaderboard not available' : rank === null && loading ? 'Loading…' : rank && entries.length === 0 ? 'No people in this period' : null;
  const fieldBins = rank?.field && rank.field.length > 0 ? rank.field : null;
  const lead = mine?.tools.reduce((a, t) => t.tokens > a.tokens ? t : a, mine.tools[0]!);
  const next = targets[0] ?? null;
  const local = localTotals(localOf(period)), canJoin = view?.configured && !view.busy && ['not_joined', 'pending'].includes(view.enrollment);
  const behind = place === null ? null : own ? listed.find(row => row.login !== own.login && BigInt(row.rank) === place + 1n) ?? null : spot && !spot.below ? listed[spot.index] ?? null : null;
  const crowd = fieldBins ? fieldBins.reduce((sum, bin) => sum + BigInt(bin.count), 0n) : null;
  const shownMine = mine ?? (unavailable || (!joined && read?.error) ? local : null);
  const tokensNow = own ? BigInt(own.totalTokens) : shownMine?.tokens ?? null;
  const valueNow = own ? (own.estimatedValueMicros === null ? null : BigInt(own.estimatedValueMicros)) : shownMine?.value ?? null;
  const pickList = (entry: Entry) => { if (entry.kind === 'row') pickField(false, entry.row); else pickField(true, null); };
  const closeFind = () => {
    setFind('');
    setFinding(false);
    setHighlight(null);
    findButton.current?.focus();
  };
  const searchKeys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && matches[0]) {
      event.preventDefault();
      pickList(matches[0]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const buttons = results.current?.querySelectorAll('button');
      const button = buttons && buttons[event.key === 'ArrowDown' ? 0 : buttons.length - 1];
      button?.focus();
    }
  };
  const member = useRef<HTMLDialogElement>(null);
  const openMember = () => { if (member.current && !member.current.open) member.current.showModal(); };
  const tabs = useRef<HTMLDivElement>(null), line = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = tabs.current, mark = line.current;
    if (!node || !mark) return;
    const put = () => { const on = node.querySelector<HTMLElement>('[aria-pressed="true"]'); mark.style.width = `${on?.offsetWidth ?? 0}px`; mark.style.transform = `translateX(${on?.offsetLeft ?? 0}px)`; };
    put();
    const watch = new ResizeObserver(put); watch.observe(node);
    return () => watch.disconnect();
  }, [shape]);
  const show = (text: string | null): ReactNode => text === null ? <bdi>{na}</bdi> : text;
  const cell = (id: string, name: string, shown: ReactNode, context: ReactNode, details: ReactNode, own?: boolean) =>
    <div className="overview-strip-cell" data-rank-strip={id}>
      <button type="button" aria-haspopup="dialog" onClick={() => openDetail({ label: `${name} details`, title: name, content: <dl className="detail-rows">{details}</dl> })}>
        <span className="overview-strip-name"><span className="overview-strip-title">{name}</span></span>
        <span className="overview-strip-value" data-own-rank-value={own || undefined}>{shown}</span>
        {context && <span className="overview-strip-context">{context}</span>}
      </button>
    </div>;
  const gap = (row: LeaderboardRow | null) => {
    const distance = away(row);
    return distance === null ? null : displayScore(distance, scope);
  };
  const profile = joined ? `@${view?.login}` : 'Off';
  return <section className="deck rank" aria-label="Self-reported leaderboard" data-rank={joined ? 'joined' : 'local'} data-list={showList || undefined} aria-busy={loading}>
    <header className="deck-bar rank-bar" data-scene-bar><h2>Rank</h2>
      <div className="deck-scenes" role="group" aria-label="Views" ref={tabs}>{views.map(([id, label]) => <button key={id} type="button" aria-pressed={id === shape} data-scene={id} onClick={() => chooseShape(id)}>{label}</button>)}<i ref={line} aria-hidden="true" /></div>
      <div className="deck-tools"><Segmented label="Period" value={period} options={periods} onChange={setPeriod} /><Segmented label="Rank by" value={metric} options={metrics} onChange={setMetric} /><Button variant="ghost" className="rank-refresh" disabled={loading || view === null || unavailable} onClick={() => setAgain(n => n + 1)}>Refresh</Button>
        {shape === 'board' && entries.length > 0 && <Button ref={findButton} variant="ghost" className="rank-refresh"
          aria-expanded={finding} aria-controls="rank-people" onClick={() => finding ? closeFind() : setFinding(true)}>
          <SearchIcon />Find
        </Button>}
        {canJoin && <Button className="rank-refresh" disabled={busy} onClick={() => { openMember(); join.current?.click(); }} data-rank-join>{view.enrollment === 'pending' ? 'Continue with GitHub' : 'Join with GitHub'}</Button>}
        {joined && <Button className="rank-refresh" onClick={openMember} data-rank-member>Membership</Button>}</div>
    </header>
    {shape === 'field' ? <div className="rank-stage rank-field" data-loading={loading || undefined}>
      {read?.error && joined ? <p className="operation-error ledger-message" role="alert">{read.error}</p>
        : message && !fieldBins ? <p className="overview-dim ledger-message" role={message === 'Loading…' ? 'status' : undefined}>{message}</p>
        : !fieldBins ? <div className="rank-empty">
          <p role="status">{rank?.field?.length === 0 && scope === 'value' && listed.every(row => row.estimatedValueMicros === null) ? 'No estimates for this period' : 'Field not available'}</p>
          {entries.length > 0 && <Button variant="ghost" className="rank-refresh" onClick={() => pickList(entries[0]!)}>Show Board</Button>}
        </div> : <>
        <div className="rank-field-head">
          <small>{placeText ? joined ? 'Your rank' : 'You would be' : scope === 'value' ? 'People with estimates' : 'People in the Field'}</small>
          <strong data-field-place>{placeText ?? (crowd !== null ? compactCount(crowd) : na)}</strong>
          {!placeText && <p>Your rank is not available</p>}
          {next && gap(next) !== null && <button type="button" onClick={() => pickField(false, next)}>
            {away(next) === 0n ? 'Tied with ' : <><b>{gap(next)}{scope === 'tokens' && ' tokens'}</b> behind </>}<bdi>{next.login}</bdi> <span aria-hidden="true">↗</span>
          </button>}
        </div>
        <FieldChart bins={fieldBins} metric={scope} mark={ownScore} joined={own !== null}
          tint={scope === 'tokens' && lead ? localLogToolTints[lead.tool] : undefined}
          listed={listed} onPick={pickField} inspect={setInspect} highlight={highlighted ? pointOf(highlighted, scope) : null} />
      </>}
    </div> : <div className="rank-stage" data-loading={loading || undefined}>
      <div className="rank-head" aria-hidden="true">
        <span>#</span><span><span className="rank-prefix">Person · </span>Self-reported</span>
        <span ref={head}>{top > 0n && <>One square, <b>{scaleText(one, scope)}</b></>}</span>
        <span data-primary={scope === 'tokens' || undefined}>Tokens</span>
        <span data-primary={scope === 'value' || undefined}>Est. value</span>
        <span>Active days</span><span>Last active</span>
      </div>
      <div className="rank-scroll" ref={scroll}>
        {read?.error && joined ? <p className="operation-error ledger-message" role="alert">{read.error}</p> : message ? <p className="overview-dim ledger-message" role={message === 'Loading…' ? 'status' : undefined}>{message}</p> : null}
        {rank && !board && joined && <p className="overview-dim ledger-message" role="status">Board not available</p>}
        <ol aria-label="Leaderboard" aria-keyshortcuts="ArrowDown ArrowUp Home End" data-rank-board style={{ '--n': message || read?.error ? 0 : entries.length } as CSSProperties} onKeyDown={arrows}>{message || read?.error ? null : entries.map(rowOf)}</ol>
      </div>
    </div>}
    <aside className="rank-list" aria-label="Self-reported" id="rank-people" hidden={!showList} onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (find || !finding) { setFind(''); search.current?.focus(); }
      else closeFind();
    }}>
      {showList && <>
      <div className="rank-list-head">
        <h3>Self-reported · {listMetric === 'tokens' ? 'Tokens' : 'Estimated value'}</h3>
        {entries.length > 0 && <label className="ledger-search"><SearchIcon />
          <input ref={search} type="search" aria-label="Find a person" placeholder="Find a person" autoComplete="off"
            value={find} onChange={event => setFind(event.currentTarget.value)} onKeyDown={searchKeys} />
        </label>}
      </div>
      {entries.length > 0 && matches.length === 0 && <p className="overview-dim ledger-message" role="status">No matching people</p>}
      <ol ref={results} data-rank-list aria-keyshortcuts="ArrowDown ArrowUp Home End" onKeyDown={arrows}>{message || read?.error ? null : matches.map(entry => <li key={entry.key}
        data-list-row={placeKey(entry)} data-you={entry.kind === 'row' ? undefined : entry.kind === 'ghost' ? 'local' : 'joined'}
        data-in-range={inspect && fieldBins?.includes(inspect) && includesScore(inspect, pointOf(entry, scope)) || undefined}>
        <button type="button" tabIndex={entry.key === listStop ? 0 : -1} onClick={() => pickList(entry)}
          onMouseEnter={() => setHighlight(entry.key)} onMouseLeave={() => setHighlight(null)}
          onFocus={() => { setFocused(entry.key); setHighlight(entry.key); }} onBlur={() => setHighlight(null)}>
          <span>{placeLabel(entry)}</span>
          <i aria-hidden="true">{initials(entry.login)}</i><bdi>{entry.login}</bdi>
          <b>{listMetric === 'value' ? price(entry.value) : displayScore(entry.tokens, 'tokens')}</b>
        </button>
      </li>)}</ol>
      </>}
    </aside>
    <div className="overview-strip rank-strip" role="group" aria-label="Summary" data-cells="8">
      {cell('rank', spot ? 'Projected rank' : 'Rank', placeText === null ? <bdi>{na}</bdi> : /\d/.test(placeText) ? <Roll text={placeText} /> : <bdi>{placeText}</bdi>, placeText && name,
        <><dt>Place</dt><dd>{placeText ?? na}</dd>{scopeRows}</>, true)}
      {cell('people', 'People', show(crowd === null ? null : compactCount(crowd)), crowd !== null && name,
        <><dt>People</dt><dd>{crowd === null ? na : exact.format(crowd)}</dd>{people !== null && <><dt>Participants</dt><dd>{exact.format(people)}</dd></>}</>)}
      {cell('ahead', 'Ahead of', show(percent === null ? null : `${percent / 10n}.${percent % 10n}%`), percent !== null && 'of people',
        <><dt>Ahead of</dt><dd>{percent === null ? na : `${percent / 10n}.${percent % 10n}% of people`}</dd></>)}
      {cell('pass', next ? `To pass ${next.login}` : 'To pass', show(gap(next)), next && (place !== null && BigInt(next.rank) + 1n === place ? 'the next person' : `rank #${next.rank}`),
        <>{targets.length === 0 ? <><dt>Person</dt><dd>{na}</dd></> : targets.map(row => <span className="detail-row-pair" key={row.rank}><dt>#{row.rank} <bdi>{row.login}</bdi></dt><dd data-rank-target={row.rank}>{full(away(row))}</dd></span>)}</>)}
      {cell('behind', behind ? `Ahead of ${behind.login}` : 'Ahead of person behind', show(gap(behind)), behind && 'the person behind',
        <><dt>Person</dt><dd>{behind ? <bdi>{behind.login}</bdi> : na}</dd><dt>Distance</dt><dd>{behind ? full(away(behind)) : na}</dd></>)}
      {cell('tokens', 'Tokens', show(tokensNow === null ? null : compactCount(tokensNow)), tokensNow !== null && name,
        <><dt>Exact value</dt><dd>{tokensNow === null ? na : exact.format(tokensNow)}</dd><dt>Source</dt><dd>{own ? 'Self-reported. The service cannot prove a total.' : 'Tokens on this device'}</dd></>)}
      {cell('value', 'Estimated value', show(valueNow === null ? null : price(valueNow)), valueNow !== null && 'At public API prices',
        <><dt>Exact value</dt><dd>{estimate(valueNow)}</dd></>)}
      <div className="overview-strip-cell" data-rank-strip="profile">
        <button type="button" aria-haspopup="dialog" onClick={openMember}><span className="overview-strip-name"><span className="overview-strip-title">Public profile</span></span><span className="overview-strip-value" title={profile}>{profile}</span><span className="overview-strip-context">{joined ? 'Self-reported' : 'Only you see it'}</span></button>
      </div>
    </div>
    <dialog className="rank-member" ref={member} aria-label="Membership" onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="rank-member-bar"><h2>Public profile</h2><Button variant="ghost" className="rank-refresh" onClick={() => member.current?.close()}>Close</Button></div>
      <dl className="detail-rows">{([['An upload has', sent], ['It never has', kept]] as const).map(([title, items]) => <span className="detail-row-pair" key={title}><dt>{title}</dt><dd>{items.join(', ')}</dd></span>)}</dl>
      <LeaderboardSettings busy={busy || loading} onView={setView} join={join} />
    </dialog>
  </section>;
}
