import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type LeaderboardMetric, type LeaderboardPeriod, type LeaderboardRank, type LeaderboardRow, type LeaderboardView, type LocalUsageView } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { LeaderboardSettings, failure } from '../leaderboard';
import { dollars, useLocalUsage } from '../local-usage';
import { localLogToolTints } from '../local-tools';
import { Roll } from '../stage/roll';
import { apportion } from '../report/groups';
import { useDateFormat } from '../time-display';
import { Segmented } from '../viz';
import { FieldChart } from './chart';
import { Face, brief, localTotals, money, nice, score, unitText, whole, wouldBe, type Mine } from './field';
import '../ledger/ledger.css';
import './rank.css';

const exact = new Intl.NumberFormat('en-US');
// A last-active day is a calendar date, so no time zone may move it.
const dayFormat = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const day = (text: string) => dayFormat.format(new Date(`${text}T00:00:00Z`));
const na = 'Not available';
const periods = [['7d', '7 days'], ['30d', '30 days'], ['all', 'All time']] as const;
const metrics = [['tokens', 'Tokens'], ['value', 'Estimated value']] as const;
const sent = ['Date', 'Tool', 'Model', 'Token counts', 'Estimated value', 'Random device ID'], kept = ['Prompts', 'Code', 'Paths', 'Project names', 'Emails', 'Account IDs'];
const views = [['field', 'Field'], ['board', 'Board']] as const;
// The chosen view stays when the page closes and opens again.
const prefs = { view: 'field' as (typeof views)[number][0] };
const targetPlaces = [10n, 5n, 1n];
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
  const chooseShape = (next: typeof prefs.view) => { prefs.view = next; setShape(next); };
  const [room, setRoom] = useState(300);
  const joined = view?.configured === true && view.enrollment === 'joined';
  const unavailable = view !== null && (!view.configured || !['not_joined', 'pending', 'joined'].includes(view.enrollment));
  const { read, loading } = useRank(view !== null && !unavailable, joined, period, metric, again);
  const week = useLocalUsage(true, { days: 7 }, 'day', 'combined', true).view, month = useLocalUsage(true, { days: 30 }, 'day', 'combined', true).view, year = useLocalUsage(true, { days: 365 }, 'day', 'combined', true).view;
  const localOf = (p: LeaderboardPeriod): LocalUsageView | null => p === '7d' ? week : p === '30d' ? month : year;
  // A confirmed upload changes the rank.
  const upload = view?.operation?.phase === 'finished' && view.operation.kind === 'sync' && view.operation.outcome.state === 'synced' ? view.operation.id : null;
  useEffect(() => { if (upload) setAgain(n => n + 1); }, [upload]);
  const dates = useDateFormat(), openDetail = useOpenDetail();

  // What the rows show belongs to the last reply, so the scope of that reply decides the arithmetic.
  const rank = read?.rank ?? null, scope = rank?.metric ?? metric, board = rank?.board ?? null, listed = board ?? [], own = joined ? rank?.entry ?? null : null;
  const mine: Mine | null = !joined && rank && rank.period !== 'all' ? localTotals(localOf(rank.period)) : null;
  const mineScore = mine ? scope === 'tokens' ? mine.tokens : mine.value : null;
  const spot = !joined && board && mineScore !== null ? wouldBe(board, scope, mineScore) : null;
  const entries: Entry[] = listed.map(row => entryOf(row, own?.rank === row.rank ? 'me' : 'row'));
  if (own && !listed.some(row => row.rank === own.rank)) entries.push(entryOf(own, 'me'));
  if (spot && mine) entries.splice(spot.index, 0, { key: 'you', kind: 'ghost', rank: spot.below ? null : String(spot.index + 1), login: 'You, not joined', tokens: mine.tokens, value: mine.value, row: null });
  const youAt = entries.findIndex(entry => entry.kind !== 'row');

  const place = own ? BigInt(own.rank) : spot ? BigInt(spot.index + 1) : null, ownScore = own ? score(own, scope) : mineScore;
  const people = rank?.totalParticipants ? BigInt(rank.totalParticipants) : null;
  const percent = own && place !== null && people !== null && people > 1n ? (people - place) * 1000n / (people - 1n) : null;
  // Exact distances. A row without an estimate gives none.
  const away = (row: LeaderboardRow | null) => { if (!row || ownScore === null) return null; const a = score(row, scope); return a === null ? null : a > ownScore ? a - ownScore : ownScore - a; };
  const full = (value: bigint | null) => value === null ? na : scope === 'tokens' ? exact.format(value) : money(String(value));
  const targets = place === null ? [] : [place - 1n, ...targetPlaces].filter((r, i, all) => r > 0n && r < place && all.indexOf(r) === i).flatMap(r => listed.filter(row => BigInt(row.rank) === r));
  const placeText = loading ? 'Loading…' : own ? `#${whole(own.rank)}` : spot ? spot.below ? `Below #${listed.length}` : `#${spot.index + 1}` : null;
  const name = periods.find(([id]) => id === (rank?.period ?? period))![1];

  const scopeRows = rank && <><dt>Period</dt><dd>{name}</dd><dt>Rank by</dt><dd>{metrics.find(([id]) => id === rank.metric)![1]}</dd>{rank.snapshotAt && <><dt>Snapshot</dt><dd><time dateTime={rank.snapshotAt} title={rank.snapshotAt}>{dates.format(new Date(rank.snapshotAt))}</time></dd></>}<dt>Source</dt><dd>Self-reported. The service cannot prove a total.</dd></>;
  const openEntry = (entry: Entry) => {
    if (entry.kind === 'ghost') {
      openDetail({ label: 'Your place details', title: 'You, not joined', content: <dl className="detail-rows"><dt>Place</dt><dd>{spot?.below ? `Below #${listed.length}` : `#${spot!.index + 1}`}</dd><dt>Tokens on this device</dt><dd>{exact.format(entry.tokens!)}</dd><dt>Estimated value</dt><dd>{entry.value === null ? na : `${dollars(entry.value)}, not money paid`}</dd>{scopeRows}<dt>Sent to the service</dt><dd>Nothing</dd></dl> });
      return;
    }
    const row = entry.row!, mineRow = entry.kind === 'me';
    openDetail({ label: mineRow ? 'Self-reported rank' : `${row.login} details`, title: mineRow ? 'Self-reported rank' : <bdi>{row.login}</bdi>, content: <dl className="detail-rows"><dt>Rank</dt><dd>{whole(row.rank)}</dd><dt>Account</dt><dd><bdi>@{row.login}</bdi></dd><dt>Total tokens</dt><dd>{whole(row.totalTokens)}</dd><dt>Estimated value</dt><dd>{money(row.estimatedValueMicros)}</dd>{!mineRow && ownScore !== null && <><dt>From you</dt><dd>{full(away(row))}</dd></>}{mineRow && people !== null && <><dt>Participants</dt><dd>{exact.format(people)}</dd></>}{scopeRows}</dl> });
  };

  // Rows and bars. One square is a round number that lets the longest bar fit.
  const head = useRef<HTMLSpanElement>(null), scroll = useRef<HTMLDivElement>(null), join = useRef<HTMLButtonElement>(null), step = useRef(44);
  useLayoutEffect(() => { const node = head.current; if (!node) return; const watch = new ResizeObserver(() => setRoom(node.getBoundingClientRect().width)); watch.observe(node); return () => watch.disconnect(); }, [shape]);
  const columns = Math.max(4, Math.floor(room / 10)), top = entries.reduce((m, e) => { const v = pointOf(e, scope) ?? 0n; return v > m ? v : m; }, 1n), one = nice((top + BigInt(columns * 2) - 1n) / BigInt(columns * 2));
  const reveal = (index: number, smooth: boolean, always = true) => { const box = scroll.current; if (!box || index < 0 || !always && (index + 1) * step.current <= box.clientHeight) return; box.scrollTo({ top: Math.max(0, index * step.current - box.clientHeight / 2 + step.current / 2), behavior: smooth && !still() ? 'smooth' : 'auto' }); };
  // A new board shows the own row, and it scrolls only when the row would stay out of view.
  useEffect(() => { reveal(youAt, true, false); }, [rank]);
  const goTo = (row: LeaderboardRow) => { reveal(entries.findIndex(entry => entry.key === row.login), true); setFlash(row.login); };
  // A pick in the Field opens the Board first, so the row exists when the page scrolls to it.
  useEffect(() => { if (shape !== 'board' || !jump) return; setJump(null); if (jump.row) goTo(jump.row); else if (youAt >= 0) { reveal(youAt, true); setFlash(entries[youAt]!.key); } }, [shape, jump]);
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
    const value = pointOf(entry, scope) ?? 0n, n = value === 0n ? 0 : Math.max(1, Number((value + one / 2n) / one));
    const split = entry.kind === 'ghost' ? mine : entry.kind === 'me' ? localTotals(localOf(rank?.period ?? period)) : null;
    if (split && n > 0) {
      const counts = apportion(split.tools.map(t => t.tokens), n);
      return <span className="rank-sq" data-squares={n}>{split.tools.flatMap((t, i) => Array.from({ length: counts[i]! }, (_, k) => <i key={`${t.tool}${k}`} data-tint={localLogToolTints[t.tool]} />))}</span>;
    }
    return <span className="rank-run" data-squares={n}><i style={{ '--c': Math.floor(n / 2) } as CSSProperties} />{n % 2 === 1 && <i style={{ '--c': 1, '--r': 1 } as CSSProperties} />}</span>;
  };
  const rowOf = (entry: Entry, i: number) => {
    return <li key={entry.key} ref={i === 0 ? node => { if (node?.offsetHeight) step.current = node.offsetHeight; } : null} data-rank-row={entry.rank ?? 'below'} data-you={entry.kind === 'row' ? undefined : entry.kind === 'ghost' ? 'local' : 'joined'} data-flash={flash === entry.key || undefined} data-top={entry.rank !== null && Number(entry.rank) <= 3 && entry.kind !== 'ghost' || undefined} style={{ '--i': i } as CSSProperties}>
      <button type="button" aria-haspopup="dialog" onClick={() => openEntry(entry)}>
        <span className="rank-place">{entry.rank === null ? '–' : whole(spot && !spot.below && entry.kind === 'row' && i > spot.index ? String(BigInt(entry.rank) + 1n) : entry.rank)}</span><Face login={entry.login} /><bdi>{entry.login}</bdi>{squares(entry)}
        <b data-main={scope === 'tokens' || undefined}>{entry.tokens === null ? na : exact.format(entry.tokens)}</b><span data-main={scope === 'value' || undefined}>{entry.value === null ? na : brief(entry.value, 'value')}</span><span>{entry.row ? whole(entry.row.activeDays) : '–'}</span><span>{entry.row ? day(entry.row.lastActive) : '–'}</span>
      </button></li>;
  };

  const message = view === null ? 'Loading…' : unavailable ? 'Leaderboard not available' : read?.error && !joined ? 'Leaderboard not available' : rank === null && loading ? 'Loading…' : rank && entries.length === 0 ? 'No people in this period' : null;
  const bins = (() => {
    const values = listed.map(row => score(row, scope)).filter((v): v is bigint => v !== null && v > 0n).map(v => Math.log10(Number(v)));
    if (values.length < 2) return null;
    const lo = Math.min(...values), hi = Math.max(...values), at = (v: number) => Math.min(39, Math.floor((v - lo) / (hi - lo + 1e-9) * 40)), counts = Array<number>(40).fill(0);
    values.forEach(v => { counts[at(v)]!++; });
    const mark = ownScore !== null && ownScore > 0n && Math.log10(Number(ownScore)) >= lo && Math.log10(Number(ownScore)) <= hi ? at(Math.log10(Number(ownScore))) : -1;
    return { counts, mark, max: Math.max(...counts), low: BigInt(Math.round(10 ** lo)), high: BigInt(Math.round(10 ** hi)) };
  })();
  const fieldBins = rank?.field && rank.field.length > 0 ? rank.field : null;
  const split = localTotals(localOf(rank?.period ?? period)), lead = split?.tools.reduce((a, t) => t.tokens > a.tokens ? t : a, split.tools[0]!);
  const next = targets[0] ?? null;
  const local = localTotals(localOf(period)), canJoin = view?.configured && !view.busy && ['not_joined', 'pending'].includes(view.enrollment);
  return <section className="deck rank" aria-label="Self-reported leaderboard" data-rank={joined ? 'joined' : 'local'} aria-busy={loading}>
    <header className="deck-bar ledger-bar rank-bar"><h2>Rank</h2><span>Self-reported</span>
      <div className="deck-tools"><Segmented label="View" value={shape} options={views} onChange={chooseShape} /><Segmented label="Period" value={period} options={periods} onChange={setPeriod} /><Segmented label="Rank by" value={metric} options={metrics} onChange={setMetric} /><Button variant="ghost" className="rank-refresh" disabled={loading || view === null || unavailable} onClick={() => setAgain(n => n + 1)}>Refresh</Button></div>
    </header>
    {shape === 'field' ? <div className="rank-stage rank-field" data-loading={loading || undefined}>
      {read?.error && joined ? <p className="operation-error ledger-message" role="alert">{read.error}</p> : message && !fieldBins ? <p className="overview-dim ledger-message" role={message === 'Loading…' ? 'status' : undefined}>{message}</p> : !fieldBins ? <p className="overview-dim ledger-message" role="status">{rank ? 'Field not available' : 'Loading…'}</p> : <>
        <div className="rank-field-head"><strong data-field-place>{placeText ?? na}</strong>{next && <p><b>{brief(away(next), scope)}</b> to pass <bdi>{next.login}</bdi></p>}</div>
        <FieldChart bins={fieldBins} metric={scope} mark={ownScore !== null && ownScore > 0n ? ownScore : null} joined={own !== null} tint={lead ? localLogToolTints[lead.tool] : undefined} listed={listed} onPick={pickField} />
      </>}
    </div> : <div className="rank-stage" data-loading={loading || undefined}>
      <div className="rank-head" aria-hidden="true"><span>#</span><span /><span>Person</span><span ref={head}>{entries.length > 0 && <>One square, <b>{unitText(one, scope)}</b></>}</span><span>Tokens</span><span>Estimated value</span><span>Active days</span><span>Last active</span></div>
      <div className="rank-scroll" ref={scroll}>
        {read?.error && joined ? <p className="operation-error ledger-message" role="alert">{read.error}</p> : message ? <p className="overview-dim ledger-message" role={message === 'Loading…' ? 'status' : undefined}>{message}</p> : null}
        {rank && !board && joined && <p className="overview-dim ledger-message" role="status">Board not available</p>}
        <ol aria-label="Leaderboard" data-rank-board style={{ '--n': message || read?.error ? 0 : entries.length } as CSSProperties} onKeyDown={arrows}>{message || read?.error ? null : entries.map(rowOf)}</ol>
      </div>
    </div>}
    <aside className="rank-side" aria-label="Leaderboard" data-shape={shape}>
      <section className="rank-place-box" aria-label="Your place">{!unavailable && <p>{joined ? <b>@{view?.login}</b> : 'You would be'}</p>}
        <button type="button" className="rank-number" data-small={!placeText || !/\d/.test(placeText) || spot?.below || undefined} disabled={youAt < 0} onClick={() => reveal(youAt, true)} data-own-rank-value>{placeText === null ? <bdi>{na}</bdi> : /\d/.test(placeText) ? <Roll text={placeText} /> : <bdi>{placeText}</bdi>}</button>
        {people !== null && own && <p>of <b>{exact.format(people)}</b> people.{percent !== null && <> Ahead of <b>{`${percent / 10n}.${percent % 10n}%`}</b></>}</p>}
      </section>
      {unavailable && <dl className="rank-records"><dt>Tokens on this device</dt><dd>{local ? exact.format(local.tokens) : na}</dd><dt>Estimated value</dt><dd>{local?.value == null ? na : dollars(local.value)}</dd></dl>}
      {targets.length > 0 && <section className="rank-targets" aria-label="To pass"><h3>To pass</h3>{targets.map(row => <button type="button" key={row.rank} data-rank-target={row.rank} onClick={() => goTo(row)}><span>#{row.rank} <bdi>{row.login}</bdi></span><b>{brief(away(row), scope)}</b></button>)}</section>}
      {bins && <section className="rank-hist"><h3>Top {listed.length}</h3>
        <svg viewBox="0 0 316 104" role="img" aria-label={`Top ${listed.length} by ${scope === 'tokens' ? 'tokens' : 'estimated value'}`}>{bins.counts.map((v, i) => <rect key={i} x={i * 7.9} y={80 - v / bins.max * 72} width="6.5" height={v / bins.max * 72} data-own={i === bins.mark || undefined} />)}<text x="0" y="98">{brief(bins.low, scope)}</text><text x="316" y="98" textAnchor="end">{brief(bins.high, scope)}</text></svg></section>}
      {!joined && <section className="rank-join">
        {canJoin && <Button disabled={busy} onClick={() => join.current?.click()} data-rank-join>{view.enrollment === 'pending' ? 'Continue with GitHub' : 'Join with GitHub'}</Button>}
        <div className="rank-fields">{([['An upload has', sent], ['It never has', kept]] as const).map(([title, items]) => <div key={title}><h3>{title}</h3><ul data-kind={title === 'It never has' ? 'never' : 'has'}>{items.map(item => <li key={item}>{item}</li>)}</ul></div>)}</div>
      </section>}
      <LeaderboardSettings busy={busy || loading} onView={setView} join={join} />
    </aside>
  </section>;
}
