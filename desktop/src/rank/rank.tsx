import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type LeaderboardMetric, type LeaderboardPeriod, type LeaderboardRank, type LeaderboardRow, type LeaderboardView, type LocalUsageView } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { Frame, Marks } from '../machine/parts';
import { CloseIcon, SearchIcon } from '../icons';
import { compactCount } from '../usage-format';
import { LeaderboardSettings, failure } from '../leaderboard';
import { dollars, useLocalUsage } from '../local-usage';
import { localLogToolTints } from '../local-tools';
import { apportion } from '../report/groups';
import { useDateFormat } from '../time-display';
import { Segmented } from '../viz';
import { Duel } from './duel';
import { FieldChart } from './chart';
import { Face, KeyRun, displayScore, keysOf, localTotals, money, nice, scaleText, score, whole, wouldBe, type Mine } from './field';
import { PublicProfile } from './profile';
import { StandingSide } from './standing';
import { Leagues } from './leagues';
import { serial } from './queue';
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
const sent = ['Day', 'Tool', 'Model', 'Token counts', 'Estimated value', 'Random device ID'];
const kept = ['Prompts', 'Code', 'Paths', 'Project names', 'Emails', 'Account IDs'];
const views = [['board', 'Board'], ['field', 'Field'], ['leagues', 'Leagues']] as const;
// Board is the primary interactive view; user switch persists across tab changes.
const prefs = { view: 'board' as (typeof views)[number][0] };
const targetPlaces = [10n, 5n, 1n];
const ownInk = () => '2:0';

type Read = { key: string; rank: LeaderboardRank | null; error: string | null };
function useRank(on: boolean, joined: boolean, period: LeaderboardPeriod, metric: LeaderboardMetric, again: number) {
  const [state, setState] = useState<Read | null>(null);
  const key = `${joined}:${period}:${metric}:${again}`;
  useEffect(() => {
    if (!on) { setState(null); return; }
    let current = true;
    void serial(async () => {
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
// A local projection never renumbers the public standings or claims a second public row at that rank.
const placeKey = (entry: Entry) => entry.kind === 'ghost' ? 'local' : entry.rank ?? 'below';
const tokensText = (tokens: bigint) => tokens < 10_000_000_000_000n ? exact.format(tokens) : compactCount(tokens);
const placeLabel = (entry: Entry) => entry.rank === null ? '–' : (entry.kind === 'ghost' ? '~' : '') + whole(entry.rank);
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Rank({ busy }: { busy: boolean }) {
  return <Page busy={busy} />;
}

function Squares({ entry, scope, one, split }: { entry: Entry; scope: LeaderboardMetric; one: bigint; split: Mine | null }) {
  const v = pointOf(entry, scope);
  if (v === null) return null;
  const n = keysOf(v, one);
  if (entry.kind === 'ghost' && scope === 'tokens' && split && n > 0) {
    const counts = apportion(split.tools.map(t => t.tokens), n);
    return <span className="rank-sq" data-squares={n}>{split.tools.flatMap((t, i) => Array.from({ length: counts[i]! }, (_, k) => <i key={`${t.tool}${k}`} data-tint={localLogToolTints[t.tool]} />))}</span>;
  }
  return <KeyRun n={n} />;
}

function Page({ busy }: { busy: boolean }) {
  const [period, setPeriod] = useState<LeaderboardPeriod>('30d');
  const [metric, setMetric] = useState<LeaderboardMetric>('tokens');
  const [again, setAgain] = useState(0);
  const [view, setView] = useState<LeaderboardView | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [shape, setShape] = useState(prefs.view);
  const [jump, setJump] = useState<{ row: LeaderboardRow | null } | null>(null);
  const [publicOpen, openPublic] = useState(false);
  const chooseShape = (next: typeof prefs.view) => { prefs.view = next; setShape(next); };
  const [room, setRoom] = useState(300);
  const [find, setFind] = useState('');
  const joined = view?.configured === true && view.enrollment === 'joined';
  const unavailable = view !== null && (!view.configured || !['not_joined', 'pending', 'joined'].includes(view.enrollment));
  const { read, loading } = useRank(view !== null && !unavailable && shape !== 'leagues', joined, period, metric, again);
  const week = useLocalUsage(true, { days: 7 }, 'day', 'combined', true).view;
  const month = useLocalUsage(true, { days: 30 }, 'day', 'combined', true).view;
  // A year of local history is not an all-time total.
  const localOf = (p: LeaderboardPeriod): LocalUsageView | null => p === '7d' ? week : p === '30d' ? month : null;
  const upload = view?.operation?.phase === 'finished' && view.operation.kind === 'sync' && view.operation.outcome.state === 'synced' ? view.operation.id : null;
  useEffect(() => { if (upload) setAgain(n => n + 1); }, [upload]);
  const dates = useDateFormat(), openDetail = useOpenDetail();

  const rank = read?.rank ?? null, scope = rank?.metric ?? metric, board = rank?.board ?? null, listed = board ?? [], own = joined ? rank?.entry ?? null : null;
  const mine: Mine | null = !joined && rank && rank.period !== 'all' ? localTotals(localOf(rank.period)) : null;
  const mineScore = mine ? scope === 'tokens' ? mine.tokens : mine.value : null;
  const spot = !joined && board && mineScore !== null ? wouldBe(board, scope, mineScore) : null;
  // The public board and own rank arrive from separate reads. A place alone cannot identify the person.
  const entries: Entry[] = listed.map(row => entryOf(row, own?.login === row.login ? 'me' : 'row'));
  if (own && !listed.some(row => row.login === own.login)) entries.push(entryOf(own, 'me'));
  if (spot && mine) entries.splice(spot.index, 0, { key: ':local', kind: 'ghost', rank: spot.below ? null : String(spot.index + 1), login: 'You, not joined', tokens: mine.tokens, value: mine.value, row: null });
  const youAt = entries.findIndex(entry => entry.kind !== 'row');

  const place = own ? BigInt(own.rank) : spot ? BigInt(spot.index + 1) : null, ownScore = own ? score(own, scope) : mineScore;
  const people = rank?.totalParticipants ? BigInt(rank.totalParticipants) : null;
  const percent = own && place !== null && people !== null && people > 1n ? (people - place) * 1000n / (people - 1n) : null;
  const away = (row: LeaderboardRow | null) => { if (!row || ownScore === null) return null; const a = score(row, scope); return a === null ? null : a > ownScore ? a - ownScore : ownScore - a; };
  const full = (value: bigint | null) => value === null ? na : scope === 'tokens' ? exact.format(value) : money(String(value));
  const targets = place === null ? [] : [place - 1n, ...targetPlaces].filter((r, i, all) => r > 0n && r < place && all.indexOf(r) === i).flatMap(r => listed.filter(row => row.login !== own?.login && BigInt(row.rank) === r));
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
      <dl className="detail-rows"><dt>Rank</dt><dd>{whole(row.rank)}</dd><dt>Account</dt><dd><bdi>@{row.login}</bdi></dd><dt>Total tokens</dt><dd>{whole(row.totalTokens)}</dd><dt>Estimated value</dt><dd>{money(row.estimatedValueMicros)}</dd><dt>Active days</dt><dd>{whole(row.activeDays)}</dd><dt>Last active</dt><dd>{day(row.lastActive)}</dd>{!mineRow && ownScore !== null && <><dt>From you</dt><dd>{full(away(row))}{scope === 'tokens' && ' tokens'}</dd></>}{mineRow && people !== null && <><dt>Participants</dt><dd>{exact.format(people)}</dd></>}{scopeRows}</dl></> });
  };

  const head = useRef<HTMLSpanElement>(null), scroll = useRef<HTMLDivElement>(null), join = useRef<HTMLButtonElement>(null), joinPrivate = useRef<HTMLButtonElement>(null), step = useRef(44);
  useLayoutEffect(() => { const node = head.current; if (!node) return; const watch = new ResizeObserver(() => setRoom(node.getBoundingClientRect().width)); watch.observe(node); return () => watch.disconnect(); }, [shape]);
  const columns = Math.max(4, Math.floor(room / 14)), top = entries.reduce((m, e) => { const v = pointOf(e, scope); return v !== null && v > m ? v : m; }, 0n), one = nice((top + BigInt(columns * 2) - 1n) / BigInt(columns * 2));
  const reveal = (index: number, smooth: boolean, always = true) => { const box = scroll.current; if (!box || index < 0 || !always && (index + 1) * step.current <= box.clientHeight) return; box.scrollTo({ top: Math.max(0, index * step.current - box.clientHeight / 2 + step.current / 2), behavior: smooth && !still() ? 'smooth' : 'auto' }); };
  useEffect(() => { reveal(youAt, true, false); }, [rank]);
  const goTo = (row: LeaderboardRow) => { reveal(entries.findIndex(entry => entry.key === row.login), true); setFlash(row.login); };
  useEffect(() => { if (shape !== 'board' || !jump) return; setJump(null); if (jump.row) goTo(jump.row); else if (youAt >= 0) { reveal(youAt, true); setFlash(entries[youAt]!.key); } }, [shape, jump]);
  const pickField = (you: boolean, row: LeaderboardRow | null) => { setFind(''); setJump(you ? { row: null } : row ? { row } : null); chooseShape('board'); };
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
  const behind = place === null ? null : own ? listed.find(row => row.login !== own.login && BigInt(row.rank) === place + 1n) ?? null : spot && !spot.below ? listed[spot.index] ?? null : null;
  const crowd = fieldBins ? fieldBins.reduce((sum, bin) => sum + BigInt(bin.count), 0n) : null;
  const shownMine = mine ?? (unavailable ? local : null);
  const tokensNow = own ? BigInt(own.totalTokens) : shownMine?.tokens ?? null;
  const valueNow = own ? (own.estimatedValueMicros === null ? null : BigInt(own.estimatedValueMicros)) : shownMine?.value ?? null;
  const placeKeys = placeText && /^#[\d,]{1,9}$/.test(placeText) ? placeText.replaceAll(',', '') : null;
  const gap = (row: LeaderboardRow | null) => { const distance = away(row); return distance === null ? null : displayScore(distance, scope); };
  const needle = find.trim().toLowerCase().replace(/^@/, '');
  const shown = needle ? entries.filter(entry => entry.login.toLowerCase().includes(needle)) : entries;
  const member = useRef<HTMLDialogElement>(null), openMember = () => { if (member.current && !member.current.open) member.current.showModal(); };
  const begin = (kind: 'join' | 'join_private') => { openMember(); (kind === 'join_private' ? joinPrivate : join).current?.click(); };
  const tabs = useRef<HTMLDivElement>(null), line = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = tabs.current, mark = line.current;
    if (!node || !mark) return;
    const put = () => { const on = node.querySelector<HTMLElement>('[aria-pressed="true"]'); mark.style.width = `${on?.offsetWidth ?? 0}px`; mark.style.transform = `translateX(${on?.offsetLeft ?? 0}px)`; };
    put(); const watch = new ResizeObserver(put); watch.observe(node); return () => watch.disconnect();
  }, [shape]);

  return <section className="deck rank" aria-label="Self-reported leaderboard" data-rank={joined ? 'joined' : 'local'} data-shape={shape} aria-busy={loading}>
    <header className="deck-bar rank-bar" data-scene-bar><h2>Rank</h2><span className="muted-tag">Self-reported</span>
      <div className="deck-scenes" role="group" aria-label="Views" ref={tabs}>{views.map(([id, label]) => <button key={id} type="button" aria-pressed={id === shape} data-scene={id} onClick={() => chooseShape(id)}>{label}</button>)}<i ref={line} aria-hidden="true" /></div>
      <div className="deck-tools">{shape === 'board' && entries.length > 0 && <label className="ledger-search rank-find"><SearchIcon />
          <input type="search" value={find} onChange={event => setFind(event.target.value)} placeholder="Find a person" aria-label="Find a person" /></label>}
        {shape !== 'leagues' && <><Segmented label="Period" value={period} options={periods} onChange={setPeriod} /><Segmented label="Rank by" value={metric} options={metrics} onChange={setMetric} /><Button variant="outline" className="rank-refresh" disabled={loading || view === null || unavailable} onClick={() => setAgain(n => n + 1)}>Refresh</Button></>}</div>
    </header>
    {shape === 'leagues' ? <Leagues view={view} onJoin={begin} />
    : shape === 'field' ? <div className="rank-stage rank-field" data-loading={loading || undefined}><Frame>
      {read?.error && joined ? <p className="operation-error ledger-message" role="alert">{read.error}</p>
        : message && !fieldBins ? <p className="overview-dim ledger-message" role={message === 'Loading…' ? 'status' : undefined}>{message}</p>
        : !fieldBins ? <div className="rank-empty">
          <p role="status">{!rank ? 'Loading…' : rank.field?.length === 0 && scope === 'value' && listed.every(row => row.estimatedValueMicros === null) ? 'No estimates for this period' : 'Field not available'}</p>
          {entries.length > 0 && <Button variant="outline" className="rank-refresh" onClick={() => chooseShape('board')}>Show Board</Button>}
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
          listed={listed} onPick={pickField} />
      </>}
    </Frame></div> : <div className="rank-stage" data-loading={loading || undefined}><Frame rim={rank && entries.length > 0 && <>
      <span className="rim-name">{top > 0n && <><i className="unit-key" aria-hidden="true" />One key, {scaleText(one, scope)}{scope === 'tokens' && ' tokens'}</>}</span>
      {rank.snapshotAt && <span className="rim-name">Snapshot {dates.format(new Date(rank.snapshotAt))}</span>}
    </>}>
      <div className="rank-head" aria-hidden="true"><span>#</span><span>Person</span><span ref={head} /><span>Tokens</span><span>Est. value</span><span>Active days</span><span>Last active</span></div>
      <div className="rank-scroll" ref={scroll}>
        {read?.error && joined ? <p className="operation-error ledger-message" role="alert">{read.error}</p> : message ? <p className="overview-dim ledger-message" role={message === 'Loading…' ? 'status' : undefined}>{message}</p> : null}
        {rank && !board && joined && <p className="overview-dim ledger-message" role="status">Board not available</p>}
        {!message && !read?.error && needle && shown.length === 0 && <p className="overview-dim ledger-message" role="status">No one matches</p>}
        <ol aria-label="Leaderboard" data-rank-board style={{ '--n': message || read?.error ? 0 : entries.length } as CSSProperties} onKeyDown={arrows}>{message || read?.error ? null : shown.map((entry, i) => (
          <li key={entry.key} ref={i === 0 ? node => { if (node?.offsetHeight) step.current = node.offsetHeight; } : null} data-rank-row={placeKey(entry)} data-you={entry.kind === 'row' ? undefined : entry.kind === 'ghost' ? 'local' : 'joined'} data-flash={flash === entry.key || undefined} data-top={entry.rank !== null && Number(entry.rank) <= 3 && entry.kind !== 'ghost' || undefined} style={{ '--i': i } as CSSProperties}>
            <button type="button" aria-haspopup="dialog" onClick={() => openEntry(entry)}>
              <span className="rank-place">{placeLabel(entry)}</span>
              <span className="rank-person"><Face login={entry.login} /><bdi>{entry.login}</bdi></span>
              <span className="rank-barcell"><Squares entry={entry} scope={scope} one={one} split={split} /></span>
              <span className="rank-metric-col" data-primary={scope === 'tokens' || undefined}>{tokensText(entry.tokens)}</span>
              <span className="rank-metric-col" data-primary={scope === 'value' || undefined} data-empty={entry.value === null || undefined}>{displayScore(entry.value, 'value')}</span>
              <span>{entry.row ? whole(entry.row.activeDays) : '–'}</span>
              <span>{entry.row ? day(entry.row.lastActive) : '–'}</span>
            </button>
          </li>
        ))}</ol>
      </div>
    </Frame></div>}
    {shape !== 'leagues' && <StandingSide placeText={placeText} place={placeKeys} ink={ownInk} periodName={periodName} login={joined ? view?.login ?? null : null} joined={joined} unavailable={unavailable} canJoin={!!canJoin} pending={view?.enrollment === 'pending'} busy={busy}
      crowd={crowd} people={people} percent={percent} behind={behind} targets={targets} tokensNow={tokensNow} valueNow={valueNow} scope={scope} scopeRows={scopeRows} away={away} full={full} fieldBins={fieldBins} ownScore={ownScore} own={own}
      tint={lead ? localLogToolTints[lead.tool] : undefined} listed={listed} shape={shape} onPickField={pickField} onOpenMember={openMember} onOpenProfile={() => openPublic(true)} onJoin={begin} openDetail={openDetail} />}
    <PublicProfile open={publicOpen} onClose={() => openPublic(false)} />
    <dialog className="rank-member app-dialog" data-dialog-size="narrow" ref={member} aria-label="Membership" onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="rank-member-bar app-dialog-head"><h2>Membership</h2><Button variant="outline" aria-label="Close" onClick={() => member.current?.close()}><CloseIcon /></Button></div>
      <div className="app-dialog-section mark-pair"><Marks label="An upload has" items={sent} /><Marks label="It never has" items={kept} off /></div>
      <LeaderboardSettings busy={busy} onView={setView} join={join} joinPrivate={joinPrivate} />
    </dialog>
  </section>;
}
