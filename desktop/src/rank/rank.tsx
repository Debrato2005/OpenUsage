import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type LeaderboardMetric, type LeaderboardPeriod, type LeaderboardRank, type LeaderboardRow, type LeaderboardView, type LocalUsageDays } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { LeaderboardSettings, failure } from '../leaderboard';
import { dollars, monthDay, useLocalUsage } from '../local-usage';
import { localLogToolNames, localLogToolTints } from '../local-tools';
import { compactCount } from '../overview-charts';
import { Roll } from '../stage/roll';
import { Stage } from '../stage/stage';
import { useDateFormat } from '../time-display';
import { HighlightProvider, Segmented, TooltipProvider } from '../viz';
import { RANK_POOL, boardLayout, brief, fieldLayout, money, ownLayout, score, whole } from './field';
import '../ledger/ledger.css';
import './rank.css';

const exact = new Intl.NumberFormat('en-US');
const na = 'Not available';
const periods = [['7d', '7 days'], ['30d', '30 days'], ['all', 'All time']] as const;
// A local range holds at most a year.
const localPeriods = [['7d', '7 days'], ['30d', '30 days'], ['all', 'Year']] as const;
const metrics = [['tokens', 'Tokens'], ['value', 'Estimated value']] as const;
const localDays: Record<LeaderboardPeriod, LocalUsageDays> = { '7d': 7, '30d': 30, all: 365 };
const sent = [['Date', 'one row for each day'], ['Tool and model', 'as the log names them'], ['Token counts', 'by type'], ['Estimated value', 'at public API prices'], ['Device', 'a random ID']] as const, kept = ['Prompts and code', 'Paths', 'Project names', 'Session content', 'Email addresses and account IDs'];
// The service reads one rank at a time, so a new choice waits for the last reply.
let tail: Promise<void> = Promise.resolve();

function useRank(joined: boolean, period: LeaderboardPeriod, metric: LeaderboardMetric, again: number) {
  const [state, setState] = useState<{ key: string; rank: LeaderboardRank | null; error: string | null } | null>(null);
  const key = `${period}:${metric}:${again}`;
  useEffect(() => {
    if (!joined) { setState(null); return; }
    let current = true;
    tail = tail.then(async () => {
      if (!current) return;
      try { const rank = await invoke('load_leaderboard_rank', { period, metric, board: true }); if (current) setState({ key, rank, error: null }); }
      catch (cause) { if (current) setState({ key, rank: null, error: failure(cause) }); }
    });
    return () => { current = false; };
  }, [joined, key]);
  return joined && state?.key === key ? state : null;
}

export function Rank(props: { busy: boolean }) {
  return <TooltipProvider><HighlightProvider><Page {...props} /></HighlightProvider></TooltipProvider>;
}

type Tab = 'field' | 'board';
/** The self-reported leaderboard. It contacts the service only for a joined user (OU-BOARD-001). */
function Page({ busy }: { busy: boolean }) {
  const [tab, setTab] = useState<Tab>('field');
  const [period, setPeriod] = useState<LeaderboardPeriod>('30d');
  const [metric, setMetric] = useState<LeaderboardMetric>('tokens');
  const [again, setAgain] = useState(0);
  const [view, setView] = useState<LeaderboardView | null>(null);
  const joined = view?.configured === true && view.enrollment === 'joined';
  const read = useRank(joined, period, metric, again), rank = read?.rank ?? null, loading = joined && read === null;
  const { view: local, failed } = useLocalUsage(true, { days: localDays[period] }, 'day', 'combined', true);
  const { view: year } = useLocalUsage(!joined, { days: 365 }, 'day', 'combined', true);
  // A confirmed upload changes the rank.
  const upload = view?.operation?.phase === 'finished' && view.operation.kind === 'sync' && view.operation.outcome.state === 'synced' ? view.operation.id : null;
  useEffect(() => { if (upload) setAgain(n => n + 1); }, [upload]);
  const dates = useDateFormat(), openDetail = useOpenDetail();
  const own = rank?.entry ?? null, board = rank?.board ?? null, rows: LeaderboardRow[] = [...board ?? [], ...own && !board?.some(row => row.rank === own.rank) ? [own] : []], place = own ? BigInt(own.rank) : null, people = rank ? BigInt(rank.totalParticipants) : null;
  const near = (by: bigint) => place === null ? null : board?.find(row => BigInt(row.rank) === place + by) ?? null, ahead = near(-1n), behind = near(1n);
  // Exact distances. A row without an estimate gives none.
  const away = (row: LeaderboardRow | null) => { if (!row || !own) return null; const a = score(row, metric), b = score(own, metric); return a === null || b === null ? null : a > b ? a - b : b - a; };
  const full = (value: bigint | null) => value === null ? na : metric === 'tokens' ? exact.format(value) : money(String(value));
  const scope = rank && <><dt>Period</dt><dd>{periods.find(([id]) => id === rank.period)![1]}</dd><dt>Rank by</dt><dd>{metrics.find(([id]) => id === rank.metric)![1]}</dd><dt>Snapshot</dt><dd><time dateTime={rank.snapshotAt} title={rank.snapshotAt}>{dates.format(new Date(rank.snapshotAt))}</time></dd><dt>Source</dt><dd>Self-reported. The service cannot prove a total.</dd></>;
  const person = (row: LeaderboardRow) => <><dt>Rank</dt><dd>{whole(row.rank)}</dd><dt>Account</dt><dd><bdi>@{row.login}</bdi></dd><dt>Total tokens</dt><dd>{whole(row.totalTokens)}</dd><dt>Estimated value</dt><dd>{money(row.estimatedValueMicros)}</dd>{own && row.rank !== own.rank && <><dt>From you</dt><dd>{full(away(row))}</dd></>}</>;
  const openRow = (row: LeaderboardRow) => openDetail({ label: own?.rank === row.rank ? 'Self-reported rank' : `${row.login} details`, title: own?.rank === row.rank ? 'Self-reported rank' : <bdi>{row.login}</bdi>, content: <dl className="detail-rows">{person(row)}{own?.rank === row.rank && <><dt>Participants</dt><dd>{people === null ? na : exact.format(people)}</dd></>}{scope}</dl> });
  const latest = useRef(openRow); latest.current = openRow;
  // The own square has the colour of the tool with the most tokens on this device.
  const first = local?.available ? [...local.tools].sort((a, b) => BigInt(b.totalTokens) > BigInt(a.totalTokens) ? 1 : -1)[0]?.tool : undefined, ink = first ? `${localLogToolTints[first]}:0` : 'strong';
  const make = useMemo(() => {
    if (joined) return rank ? (w: number, h: number) => (tab === 'field' ? fieldLayout : boardLayout)(rank, w, h, ink, row => latest.current(row)) : undefined;
    return local?.available && local.dated && local.tools.length ? (w: number, h: number) => ownLayout(local, w, h) : undefined;
  }, [joined, rank, tab, ink, local]);
  const tokens = local?.available && local.tools.length ? local.tools.reduce((s, t) => s + BigInt(t.totalTokens), 0n) : null, values = local?.available ? local.tools.map(t => t.estimatedValueUsdMicros) : [], worth = values.some(v => v !== null) ? values.reduce((s, v) => s + BigInt(v ?? 0), 0n) : null;
  const cell = (id: string, name: ReactNode, text: string | null, context: ReactNode, details: ReactNode, value?: string) => <div className="overview-strip-cell" data-rank-stat={id} key={id}><button type="button" aria-haspopup="dialog" onClick={() => openDetail({ label: `${id === 'rank' ? 'Rank' : id === 'people' ? 'People' : id === 'share' ? 'Ahead of' : id === 'pass' ? 'To pass' : id === 'lead' ? 'Lead' : id === 'tokens' ? 'Tokens' : id === 'value' ? 'Estimated value' : 'Snapshot'} details`, title: name, content: <dl className="detail-rows">{details}{scope}</dl> })}>
    <span className="overview-strip-name"><span className="overview-strip-title">{name}</span></span><span className="overview-strip-value" {...(value === undefined ? {} : { 'data-own-rank-value': value })}>{text === null ? <bdi>{na}</bdi> : /\d/.test(text) ? <Roll text={text} /> : <bdi>{text}</bdi>}</span>{context && <span className="overview-strip-context">{context}</span>}</button></div>;
  const percent = place !== null && people !== null && people > 1n ? (people - place) * 1000n / (people - 1n) : null, pass = away(ahead), lead = away(behind), name = periods.find(([id]) => id === period)![1];
  const stats = joined ? [
    cell('rank', 'Rank', loading ? 'Loading…' : own ? `#${whole(own.rank)}` : null, name, own ? person(own) : <><dt>Rank</dt><dd>{na}</dd></>, ''),
    cell('people', 'People', people === null ? null : exact.format(people), 'With eligible usage', <><dt>Participants</dt><dd>{people === null ? na : exact.format(people)}</dd></>),
    cell('share', 'Ahead of', percent === null ? null : `${percent / 10n}.${percent % 10n}%`, 'of people', <><dt>Calculation</dt><dd>{own && people !== null ? `${exact.format(people - place!)} of ${exact.format(people - 1n)} other people` : na}</dd></>),
    cell('pass', ahead ? <>To pass <bdi>{ahead.login}</bdi></> : 'To pass', place === 1n ? 'First' : pass === null ? null : brief(pass, metric), 'the next person', <><dt>Exact distance</dt><dd>{full(pass)}</dd>{ahead && person(ahead)}</>),
    cell('lead', behind ? <>Ahead of <bdi>{behind.login}</bdi></> : 'Lead', lead === null ? null : brief(lead, metric), 'the person behind', <><dt>Exact distance</dt><dd>{full(lead)}</dd>{behind && person(behind)}</>),
    cell('tokens', 'Tokens', own ? compactCount(BigInt(own.totalTokens)) : null, name, <><dt>Total tokens</dt><dd>{own ? whole(own.totalTokens) : na}</dd></>),
    cell('value', 'Estimated value', own?.estimatedValueMicros ? brief(BigInt(own.estimatedValueMicros), 'value') : null, 'At public API prices', <><dt>Estimated value</dt><dd>{own ? money(own.estimatedValueMicros) : na}</dd></>),
    cell('snapshot', 'Snapshot', rank ? new Date(rank.snapshotAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null, 'Self-reported', <></>),
  ] : [
    cell('rank', 'Rank', view?.enrollment === 'not_joined' ? 'Not joined' : null, null, <><dt>Rank</dt><dd>{na}</dd></>),
    cell('tokens', 'Tokens', tokens === null ? null : compactCount(tokens), localPeriods.find(([id]) => id === period)![1], <><dt>Tokens on this device</dt><dd>{tokens === null ? na : exact.format(tokens)}</dd></>),
    cell('value', 'Estimated value', worth === null ? null : dollars(worth), 'At public API prices', <><dt>Estimated value</dt><dd>{worth === null ? na : `${dollars(worth)}, not money paid`}</dd></>),
    cell('people', 'Service', 'Not contacted', 'Before you join', <><dt>Requests</dt><dd>None before you join</dd></>),
  ];
  const targets = place === null || !board ? [] : [place - 1n, 10n, 5n, 1n].filter((r, i, list) => r > 0n && r < place && list.indexOf(r) === i).flatMap(r => board.filter(row => BigInt(row.rank) === r));
  const list = useRef<HTMLOListElement>(null), join = useRef<HTMLButtonElement>(null);
  useEffect(() => { const node = list.current?.querySelector<HTMLElement>('[data-you]'), box = list.current?.parentElement; if (node && box) box.scrollTop = Math.max(0, rows.findIndex(row => row.rank === own?.rank) * 32 - box.clientHeight / 2 + 16); }, [rank]);
  const button = (row: LeaderboardRow, i: number) => <li key={row.login} data-rank-row={row.rank} data-you={own?.rank === row.rank || undefined} style={{ '--i': i + (i > 0 && Number(rows[i - 1]!.rank) + 1 !== Number(row.rank) ? .6 : 0) } as CSSProperties}><button type="button" aria-haspopup="dialog" onClick={() => openRow(row)}><span>{whole(row.rank)}</span><i aria-hidden="true">{row.login.slice(0, 2).toUpperCase()}</i><bdi>{row.login}</bdi><b><Roll text={brief(score(row, metric), metric)} /></b></button></li>;
  const records = year?.available && year.dated ? year : null;
  return <section className="deck rank" aria-label="Self-reported leaderboard" data-rank={joined ? 'joined' : 'local'} data-rank-tab={joined ? tab : undefined} aria-busy={loading}>
    <header className="deck-bar ledger-bar rank-bar"><h2>Rank</h2>
      {joined && <div className="rank-tabs" role="group" aria-label="View">{([['field', 'Field'], ['board', 'Board']] as const).map(([id, text]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{text}</button>)}</div>}
      <div className="deck-tools"><Segmented label="Period" value={period} options={joined ? periods : localPeriods} onChange={setPeriod} />{joined && <><Segmented label="Rank by" value={metric} options={metrics} onChange={setMetric} /><Button variant="ghost" className="rank-refresh" disabled={loading} onClick={() => setAgain(n => n + 1)}>Refresh</Button></>}</div>
    </header>
    <div className="deck-stage rank-stage">
      {read?.error ? <p className="operation-error ledger-message" role="alert">{read.error}</p>
        : <Stage id={null} scope={null} hidden={!make} drag={false} option={joined ? tab : 'local'} options={[]} onOption={() => {}} pool={RANK_POOL} {...(make ? { make } : {})}>
          {joined ? loading ? <p className="overview-dim ledger-message" role="status">Loading…</p> : tab === 'field' && own && <div className="rank-big"><button type="button" className="rank-number" aria-haspopup="dialog" aria-label={`Rank ${whole(own.rank)} of ${exact.format(people!)}`} onClick={() => openRow(own)}><Roll text={`#${whole(own.rank)}`} /></button><p>{place === 1n ? <b>First</b> : ahead && pass !== null ? <><b>{brief(pass, metric)}</b> to pass <b><bdi>{ahead.login}</bdi></b></> : <>Distance to the next rank: {na}</>}</p></div>
            : <div className="rank-big" data-local><strong>{view && !view.configured ? na : 'Not joined'}</strong>{view?.configured && !view.busy && ['not_joined', 'pending'].includes(view.enrollment) && <Button disabled={busy} onClick={() => join.current?.click()} data-rank-join>{view.enrollment === 'pending' ? 'Continue with GitHub' : 'Join with GitHub'}</Button>}{!make && <p>{failed ? na : local ? 'No saved local usage for these dates' : 'Loading…'}</p>}</div>}
        </Stage>}
    </div>
    {!joined && <div className="rank-fields">{[['An upload has', sent.map(([a, b]) => [a, b] as const)], ['It never has', kept.map(a => [a, ''] as const)]].map(([title, items]) => <section key={title as string}><h3>{title as string}</h3><ul>{(items as (readonly [string, string])[]).map(([a, b]) => <li key={a}><b>{a}</b><span>{b}</span></li>)}</ul></section>)}</div>}
    <aside className="rank-side" aria-label={joined ? 'Leaderboard' : 'Your records'}>
      {joined ? <>
        <h3>Self-reported leaderboard</h3>
        {tab === 'board' ? <section className="rank-targets" aria-label="To pass">{targets.map(row => <button type="button" key={row.rank} aria-haspopup="dialog" data-rank-target={row.rank} onClick={() => openRow(row)}><span>To pass #{row.rank} <bdi>{row.login}</bdi></span><b>{brief(away(row), metric)}</b></button>)}{targets.length === 0 && <p>{loading ? 'Loading…' : place === 1n ? 'First' : na}</p>}</section>
          : <div className="rank-list" tabIndex={0} role="region" aria-label="Top 100">{rank && !board && <p role="status">Board not available</p>}<ol ref={list} style={{ '--n': rows.length } as CSSProperties} data-rank-board>{rows.map(button)}</ol></div>}
      </> : <><h3>Your records</h3><dl className="rank-records"><dt>Best day</dt><dd>{records?.busiestDay ? `${compactCount(BigInt(records.busiestDay.totalTokens))}, ${monthDay(records.busiestDay.date)}` : na}</dd><dt>Longest streak</dt><dd>{records?.longestStreakDays == null ? na : `${records.longestStreakDays} days`}</dd><dt>Active days</dt><dd>{records?.activeDays == null ? na : exact.format(records.activeDays)}</dd><dt>Most used tool</dt><dd>{records?.tools.length ? localLogToolNames[[...records.tools].sort((a, b) => BigInt(b.totalTokens) > BigInt(a.totalTokens) ? 1 : -1)[0]!.tool] : na}</dd><dt>Tokens, one year</dt><dd>{records?.tools.length ? compactCount(records.tools.reduce((s, t) => s + BigInt(t.totalTokens), 0n)) : na}</dd></dl></>}
      <LeaderboardSettings busy={busy || loading} onView={setView} join={join} />
    </aside>
    <div className="deck-stats"><div className="overview-strip" role="group" aria-label="Rank summary" data-own-rank data-cells={stats.length === 8 ? '8' : '4'}>{stats}</div></div>
  </section>;
}
