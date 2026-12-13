import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type LeaderboardMetric, type LeaderboardPeriod, type LeaderboardRank, type LeaderboardRow, type LeaderboardView, type LocalUsageView } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { LeaderboardSettings, failure } from '../leaderboard';
import { dollars, useLocalUsage } from '../local-usage';
import { localLogToolTints } from '../local-tools';
import { apportion } from '../report/groups';
import { useDateFormat } from '../time-display';
import { Segmented } from '../viz';
import { Duel } from './duel';
import { FieldChart } from './chart';
import { Face, brief, localTotals, money, nice, score, unitText, whole, wouldBe, type Mine } from './field';
import { StandingSide } from './standing';
import '../ledger/ledger.css';
import '../overview-strip.css';
import './rank.css';

const exact = new Intl.NumberFormat('en-US');
// A last-active day is a calendar date, so no time zone may move it.
const dayFormat = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const day = (text: string) => dayFormat.format(new Date(`${text}T00:00:00Z`));
const na = 'Not available';
const periods = [['7d', '7 days'], ['30d', '30 days'], ['all', 'All time']] as const;
const metrics = [['tokens', 'Tokens'], ['value', 'Estimated value']] as const;
const sent = ['Date', 'Tool', 'Model', 'Token counts', 'Estimated value', 'Random device ID'];
const kept = ['Prompts', 'Code', 'Paths', 'Project names', 'Emails', 'Account IDs'];
const views = [['board', 'Board'], ['field', 'Field']] as const;
// Board is the primary interactive view; user switch persists across tab changes.
const prefs = { view: 'board' as (typeof views)[number][0] };
const targetPlaces = [10n, 5n, 1n];
let tail: Promise<void> = Promise.resolve();

type Read = { key: string; rank: LeaderboardRank | null; error: string | null };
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
  return { read: state?.key === key ? state : null, loading: on && state?.key !== key };
}

type Entry = { key: string; kind: 'row' | 'me' | 'ghost'; rank: string | null; login: string; tokens: bigint; value: bigint | null; row: LeaderboardRow | null };
const entryOf = (row: LeaderboardRow, kind: 'row' | 'me'): Entry => ({
  key: row.login, kind, rank: row.rank, login: row.login, tokens: BigInt(row.totalTokens),
  value: row.estimatedValueMicros === null ? null : BigInt(row.estimatedValueMicros), row,
});
const pointOf = (entry: Entry, metric: LeaderboardMetric) => metric === 'tokens' ? entry.tokens : entry.value;
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Rank({ busy }: { busy: boolean }) {
  return <Page busy={busy} />;
}

function Squares({ entry, scope, one, split }: { entry: Entry; scope: LeaderboardMetric; one: bigint; split: Mine | null }) {
  const v = pointOf(entry, scope);
  const n = v === null || v === 0n ? 0 : Math.max(1, Number((v + one - 1n) / one));
  if (entry.kind === 'ghost' && scope === 'tokens' && split && n > 0) {
    const counts = apportion(split.tools.map(t => t.tokens), n);
    return <span className="rank-sq" data-squares={n}>{split.tools.flatMap((t, i) => Array.from({ length: counts[i]! }, (_, k) => <i key={`${t.tool}${k}`} data-tint={localLogToolTints[t.tool]} />))}</span>;
  }
  return <span className="rank-run" data-squares={n}><i style={{ '--c': Math.floor(n / 2) } as CSSProperties} />{n % 2 === 1 && <i style={{ '--c': 1, '--r': 1 } as CSSProperties} />}</span>;
}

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
  const week = useLocalUsage(true, { days: 7 }, 'day', 'combined', true).view;
  const month = useLocalUsage(true, { days: 30 }, 'day', 'combined', true).view;
  const year = useLocalUsage(true, { days: 365 }, 'day', 'combined', true).view;
  const localOf = (p: LeaderboardPeriod): LocalUsageView | null => p === '7d' ? week : p === '30d' ? month : year;
  const upload = view?.operation?.phase === 'finished' && view.operation.kind === 'sync' && view.operation.outcome.state === 'synced' ? view.operation.id : null;
  useEffect(() => { if (upload) setAgain(n => n + 1); }, [upload]);
  const dates = useDateFormat(), openDetail = useOpenDetail();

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
  const away = (row: LeaderboardRow | null) => { if (!row || ownScore === null) return null; const a = score(row, scope); return a === null ? null : a > ownScore ? a - ownScore : ownScore - a; };
  const full = (value: bigint | null) => value === null ? na : scope === 'tokens' ? exact.format(value) : money(String(value));
  const targets = place === null ? [] : [place - 1n, ...targetPlaces].filter((r, i, all) => r > 0n && r < place && all.indexOf(r) === i).flatMap(r => listed.filter(row => BigInt(row.rank) === r));
  const placeText = loading ? 'Loading…' : own ? `#${whole(own.rank)}` : spot ? spot.below ? `Below #${listed.length}` : `#${spot.index + 1}` : null;
  const periodName = periods.find(([id]) => id === (rank?.period ?? period))![1];
  const scopeRows = rank && <><dt>Period</dt><dd>{periodName}</dd><dt>Rank by</dt><dd>{metrics.find(([id]) => id === rank.metric)![1]}</dd>{rank.snapshotAt && <><dt>Snapshot</dt><dd><time dateTime={rank.snapshotAt} title={rank.snapshotAt}>{dates.format(new Date(rank.snapshotAt))}</time></dd></>}<dt>Source</dt><dd>Self-reported. The service cannot prove a total.</dd></>;

  const openEntry = (entry: Entry) => {
    if (entry.kind === 'ghost') {
      openDetail({ label: 'Your place details', title: 'You, not joined', content: <dl className="detail-rows"><dt>Place</dt><dd>{spot?.below ? `Below #${listed.length}` : `#${spot!.index + 1}`}</dd><dt>Tokens on this device</dt><dd>{exact.format(entry.tokens!)}</dd><dt>Estimated value</dt><dd>{entry.value === null ? na : `${dollars(entry.value)}, not money paid`}</dd>{scopeRows}<dt>Sent to the service</dt><dd>Nothing</dd></dl> });
      return;
    }
    const row = entry.row!, mineRow = entry.kind === 'me', you = entries[youAt], rival = mineRow ? entries.find(e => e.kind === 'row') : you;
    openDetail({ label: mineRow ? 'Self-reported rank' : `${row.login} details`, title: mineRow ? 'Self-reported rank' : <bdi>{row.login}</bdi>, content: <>
      {rival && <Duel first={mineRow ? entry : { ...rival, personal: true, login: 'You' }} second={mineRow ? rival : entry} initial={scope} />}
      <dl className="detail-rows"><dt>Rank</dt><dd>{whole(row.rank)}</dd><dt>Account</dt><dd><bdi>@{row.login}</bdi></dd><dt>Total tokens</dt><dd>{whole(row.totalTokens)}</dd><dt>Estimated value</dt><dd>{money(row.estimatedValueMicros)}</dd>{!mineRow && ownScore !== null && <><dt>From you</dt><dd>{full(away(row))}{scope === 'tokens' && ' tokens'}</dd></>}{mineRow && people !== null && <><dt>Participants</dt><dd>{exact.format(people)}</dd></>}{scopeRows}</dl></> });
  };

  const head = useRef<HTMLSpanElement>(null), scroll = useRef<HTMLDivElement>(null), join = useRef<HTMLButtonElement>(null), step = useRef(44);
  useLayoutEffect(() => { const node = head.current; if (!node) return; const watch = new ResizeObserver(() => setRoom(node.getBoundingClientRect().width)); watch.observe(node); return () => watch.disconnect(); }, [shape]);
  const columns = Math.max(4, Math.floor((room - 56) / 10)), top = entries.reduce((m, e) => { const v = pointOf(e, scope) ?? 0n; return v > m ? v : m; }, 1n), one = nice((top + BigInt(columns * 2) - 1n) / BigInt(columns * 2));
  const reveal = (index: number, smooth: boolean, always = true) => { const box = scroll.current; if (!box || index < 0 || !always && (index + 1) * step.current <= box.clientHeight) return; box.scrollTo({ top: Math.max(0, index * step.current - box.clientHeight / 2 + step.current / 2), behavior: smooth && !still() ? 'smooth' : 'auto' }); };
  useEffect(() => { reveal(youAt, true, false); }, [rank]);
  const goTo = (row: LeaderboardRow) => { reveal(entries.findIndex(entry => entry.key === row.login), true); setFlash(row.login); };
  useEffect(() => { if (shape !== 'board' || !jump) return; setJump(null); if (jump.row) goTo(jump.row); else if (youAt >= 0) { reveal(youAt, true); setFlash(entries[youAt]!.key); } }, [shape, jump]);
  const pickField = (you: boolean, row: LeaderboardRow | null) => { setJump(you ? { row: null } : row ? { row } : null); chooseShape('board'); };
  useEffect(() => { if (flash === null) return; const timer = window.setTimeout(() => setFlash(null), 1600); return () => window.clearTimeout(timer); }, [flash]);
  const arrows = (event: KeyboardEvent<HTMLOListElement>) => {
    const keys: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity };
    if (!(event.key in keys)) return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')], at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    event.preventDefault();
    const to = keys[event.key]!;
    buttons[to === -Infinity ? 0 : to === Infinity ? buttons.length - 1 : Math.max(0, Math.min(buttons.length - 1, at + to))]?.focus();
  };

  const message = view === null ? 'Loading…' : unavailable ? 'Leaderboard not available' : read?.error && !joined ? 'Leaderboard not available' : rank === null && loading ? 'Loading…' : rank && entries.length === 0 ? 'No people in this period' : null;
  const fieldBins = rank?.field && rank.field.length > 0 ? rank.field : null;
  const split = localTotals(localOf(rank?.period ?? period)), lead = split?.tools.reduce((a, t) => t.tokens > a.tokens ? t : a, split.tools[0]!);
  const next = targets[0] ?? null, local = localTotals(localOf(period)), canJoin = view?.configured && !view.busy && ['not_joined', 'pending'].includes(view.enrollment);
  const behind = place === null ? null : own ? listed.find(row => BigInt(row.rank) === place + 1n) ?? null : spot && !spot.below ? listed[spot.index] ?? null : null;
  const crowd = fieldBins ? fieldBins.reduce((sum, bin) => sum + BigInt(bin.count), 0n) : null;
  const shownMine = mine ?? (unavailable ? local : null);
  const tokensNow = own ? BigInt(own.totalTokens) : shownMine?.tokens ?? null;
  const valueNow = own ? (own.estimatedValueMicros === null ? null : BigInt(own.estimatedValueMicros)) : shownMine?.value ?? null;
  const member = useRef<HTMLDialogElement>(null), openMember = () => { if (member.current && !member.current.open) member.current.showModal(); };
  const tabs = useRef<HTMLDivElement>(null), line = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = tabs.current, mark = line.current;
    if (!node || !mark) return;
    const put = () => { const on = node.querySelector<HTMLElement>('[aria-pressed="true"]'); mark.style.width = `${on?.offsetWidth ?? 0}px`; mark.style.transform = `translateX(${on?.offsetLeft ?? 0}px)`; };
    put(); const watch = new ResizeObserver(put); watch.observe(node); return () => watch.disconnect();
  }, [shape]);

  return <section className="deck rank" aria-label="Self-reported leaderboard" data-rank={joined ? 'joined' : 'local'} aria-busy={loading}>
    <header className="deck-bar rank-bar" data-scene-bar><h2>Rank</h2>
      <div className="deck-scenes" role="group" aria-label="Views" ref={tabs}>{views.map(([id, label]) => <button key={id} type="button" aria-pressed={id === shape} data-scene={id} onClick={() => chooseShape(id)}>{label}</button>)}<i ref={line} aria-hidden="true" /></div>
      <div className="deck-tools"><Segmented label="Period" value={period} options={periods} onChange={setPeriod} /><Segmented label="Rank by" value={metric} options={metrics} onChange={setMetric} /><Button variant="ghost" className="rank-refresh" disabled={loading || view === null || unavailable} onClick={() => setAgain(n => n + 1)}>Refresh</Button>
        {canJoin && <Button className="rank-refresh" disabled={busy} onClick={() => { openMember(); join.current?.click(); }} data-rank-join>{view.enrollment === 'pending' ? 'Continue with GitHub' : 'Join with GitHub'}</Button>}
        {joined && <Button className="rank-refresh" onClick={openMember} data-rank-member>Membership</Button>}</div>
    </header>
    {shape === 'field' ? <div className="rank-stage rank-field" data-loading={loading || undefined}>
      {read?.error && joined ? <p className="operation-error ledger-message" role="alert">{read.error}</p> : message && !fieldBins ? <p className="overview-dim ledger-message" role={message === 'Loading…' ? 'status' : undefined}>{message}</p> : !fieldBins ? <p className="overview-dim ledger-message" role="status">{rank ? 'Field not available' : 'Loading…'}</p> : <>
        <div className="rank-field-head">{!joined && placeText && <small>You would be</small>}<strong data-field-place>{placeText ?? na}</strong>{next && <p><b>{brief(away(next), scope)}</b> to pass <bdi>{next.login}</bdi></p>}</div>
        <FieldChart bins={fieldBins} metric={scope} mark={ownScore !== null && ownScore > 0n ? ownScore : null} joined={own !== null} tint={lead ? localLogToolTints[lead.tool] : undefined} listed={listed} onPick={pickField} />
      </>}
    </div> : <div className="rank-stage" data-loading={loading || undefined}>
      <div className="rank-head" aria-hidden="true"><span>#</span><span>Person</span><span ref={head}>{entries.length > 0 && <>One square, <b>{unitText(one, scope)}</b></>}</span><span>Tokens</span><span>Est. value</span><span>Active days</span><span>Last active</span></div>
      <div className="rank-scroll" ref={scroll}>
        {read?.error && joined ? <p className="operation-error ledger-message" role="alert">{read.error}</p> : message ? <p className="overview-dim ledger-message" role={message === 'Loading…' ? 'status' : undefined}>{message}</p> : null}
        {rank && !board && joined && <p className="overview-dim ledger-message" role="status">Board not available</p>}
        <ol aria-label="Leaderboard" data-rank-board style={{ '--n': message || read?.error ? 0 : entries.length } as CSSProperties} onKeyDown={arrows}>{message || read?.error ? null : entries.map((entry, i) => (
          <li key={entry.key} ref={i === 0 ? node => { if (node?.offsetHeight) step.current = node.offsetHeight; } : null} data-rank-row={entry.rank ?? 'below'} data-you={entry.kind === 'row' ? undefined : entry.kind === 'ghost' ? 'local' : 'joined'} data-flash={flash === entry.key || undefined} data-top={entry.rank !== null && Number(entry.rank) <= 3 && entry.kind !== 'ghost' || undefined} style={{ '--i': i } as CSSProperties}>
            <button type="button" aria-haspopup="dialog" onClick={() => openEntry(entry)}>
              <span className="rank-place">{entry.rank === null ? '–' : whole(spot && !spot.below && entry.kind === 'row' && i > spot.index ? String(BigInt(entry.rank) + 1n) : entry.rank)}</span>
              <span className="rank-person"><Face login={entry.login} /><bdi>{entry.login}</bdi></span>
              <span className="rank-barcell"><Squares entry={entry} scope={scope} one={one} split={split} /></span>
              <span className="rank-metric-col" data-primary={scope === 'tokens' || undefined}>{brief(entry.tokens, 'tokens')}</span>
              <span className="rank-metric-col" data-primary={scope === 'value' || undefined}>{entry.value === null ? na : brief(entry.value, 'value')}</span>
              <span>{entry.row ? whole(entry.row.activeDays) : '–'}</span>
              <span>{entry.row ? day(entry.row.lastActive) : '–'}</span>
            </button>
          </li>
        ))}</ol>
      </div>
    </div>}
    <StandingSide placeText={placeText} periodName={periodName} profile={joined ? `@${view?.login}` : 'Off'} joined={joined} unavailable={unavailable} canJoin={canJoin} busy={busy} crowd={crowd} people={people} percent={percent} next={next} behind={behind} targets={targets} tokensNow={tokensNow} valueNow={valueNow} scope={scope} scopeRows={scopeRows} away={away} full={full} fieldBins={fieldBins} ownScore={ownScore} own={own} tint={lead ? localLogToolTints[lead.tool] : undefined} listed={listed} shape={shape} onPickField={pickField} onOpenMember={openMember} onJoin={() => { openMember(); join.current?.click(); }} openDetail={openDetail} />
    <dialog className="rank-member" ref={member} aria-label="Membership" onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="rank-member-bar"><h2>Public profile</h2><Button variant="ghost" className="rank-refresh" onClick={() => member.current?.close()}>Close</Button></div>
      <dl className="detail-rows">{([['An upload has', sent], ['It never has', kept]] as const).map(([title, items]) => <span className="detail-row-pair" key={title}><dt>{title}</dt><dd>{items.join(', ')}</dd></span>)}</dl>
      <LeaderboardSettings busy={busy || loading} onView={setView} join={join} />
    </dialog>
  </section>;
}
