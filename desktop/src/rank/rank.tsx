import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type LeaderboardMetric, type LeaderboardPeriod, type LeaderboardRank, type LeaderboardRow, type LeaderboardView, type LocalUsageDays } from '../contracts';
import { DetailLink, useOpenDetail } from '../detail-panel';
import { LeaderboardSettings, failure } from '../leaderboard';
import { useLocalUsage } from '../local-usage';
import { Stage } from '../stage/stage';
import { useDateFormat } from '../time-display';
import { HighlightProvider, Segmented, TooltipProvider } from '../viz';
import { field, longDay, money, ownDays, rankDays, type DayRank } from './field';
import { localLogToolNames, localLogToolTints } from '../local-tools';
import '../ledger/ledger.css';
import './rank.css';

const exact = new Intl.NumberFormat('en-US');
const whole = (value: string) => exact.format(BigInt(value));
const periods = [['7d', '7 days'], ['30d', '30 days'], ['all', 'All time']] as const;
const metrics = [['tokens', 'Tokens'], ['value', 'Estimated value']] as const;
// Without a membership the page ranks the own days on this device. A local range holds at most a year.
const localPeriods = [['7d', '7 days'], ['30d', '30 days'], ['all', 'Year']] as const;
const localDays: Record<LeaderboardPeriod, LocalUsageDays> = { '7d': 7, '30d': 30, all: 365 };
const sent = ['Date', 'Tool', 'Model', 'Token counts', 'Estimated value', 'Random device ID'], kept = ['Prompts', 'Code', 'Paths', 'Project names', 'Session content', 'Email addresses', 'Provider account IDs', 'Device names'];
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

/** The self-reported leaderboard. It contacts the service only for a joined user (OU-BOARD-001). */
function Page({ busy }: { busy: boolean }) {
  const [period, setPeriod] = useState<LeaderboardPeriod>('30d');
  const [metric, setMetric] = useState<LeaderboardMetric>('tokens');
  const [again, setAgain] = useState(0);
  const [view, setView] = useState<LeaderboardView | null>(null);
  const joined = view?.configured === true && view.enrollment === 'joined';
  const read = useRank(joined, period, metric, again), rank = read?.rank ?? null, loading = joined && read === null;
  const { view: local, failed } = useLocalUsage(!joined, { days: localDays[period] }, 'day', 'combined', true);
  // A confirmed upload changes the rank.
  const upload = view?.operation?.phase === 'finished' && view.operation.kind === 'sync' && view.operation.outcome.state === 'synced' ? view.operation.id : null;
  useEffect(() => { if (upload) setAgain(n => n + 1); }, [upload]);
  const dates = useDateFormat(), openDetail = useOpenDetail();
  const own = rank?.entry ?? null, board = rank?.board ?? null, above = own && board ? board.find(row => BigInt(row.rank) === BigInt(own.rank) - 1n) ?? null : null;
  // Exact counts. A row without an estimate gives no distance by estimated value.
  const score = (row: LeaderboardRow) => metric === 'tokens' ? BigInt(row.totalTokens) : row.estimatedValueMicros === null ? null : BigInt(row.estimatedValueMicros);
  const gap = own && above && score(own) !== null && score(above) !== null ? score(above)! - score(own)! : null;
  const details = rank && <dl className="detail-rows"><dt>Rank</dt><dd>{own ? whole(own.rank) : 'Not available'}</dd><dt>Period</dt><dd>{periods.find(([id]) => id === rank.period)![1]}</dd><dt>Rank by</dt><dd>{metrics.find(([id]) => id === rank.metric)![1]}</dd><dt>Participants</dt><dd>{whole(rank.totalParticipants)}</dd><dt>Snapshot</dt><dd><time dateTime={rank.snapshotAt} title={rank.snapshotAt}>{dates.format(new Date(rank.snapshotAt))}</time></dd>
    {own && <><dt>Account</dt><dd><bdi>@{own.login}</bdi></dd><dt>Total tokens</dt><dd>{whole(own.totalTokens)}</dd><dt>Estimated value</dt><dd>{money(own.estimatedValueMicros)}</dd></>}<dt>Source</dt><dd>Self-reported. The service cannot prove a total.</dd></dl>;
  const acts = useRef({ open: () => {} }); acts.current.open = () => openDetail({ label: 'Self-reported rank', title: 'Self-reported rank', content: details });
  const days = useMemo(() => local?.available && local.dated ? rankDays(local) : [], [local]), today = local?.dated && local.endDate === new Date().toLocaleDateString('en-CA', { timeZone: local.timeZone }) ? local.endDate : '';
  const openDay = (day: DayRank) => openDetail({ label: `${longDay(day.date)} details`, title: longDay(day.date), content: <dl className="detail-rows"><dt>Rank</dt><dd>{day.rank} of your {days.length} days</dd>{day.parts.map(p => <span className="detail-row-pair" key={p.tool}><dt>{localLogToolNames[p.tool]}</dt><dd>{exact.format(p.tokens)}</dd></span>)}<dt>Total</dt><dd>{exact.format(day.total)}</dd>{day.date === today && <><dt>Day</dt><dd>Today, not complete</dd></>}<dt>Source</dt><dd>Local logs on this device, read by ccusage {local?.scannerVersions.join(', ') || 'Not available'}</dd><dt>Time zone</dt><dd>{local?.timeZone}</dd></dl> });
  const openLatest = useRef(openDay); openLatest.current = openDay;
  const make = useMemo(() => joined ? rank ? (w: number, h: number) => field(rank, w, h, () => acts.current.open()) : undefined : days.length ? (w: number, h: number) => ownDays(days, today, w, h, day => openLatest.current(day)) : undefined, [joined, rank, days, today]);
  const last = days.reduce<DayRank | null>((best, d) => !best || d.date > best.date ? d : best, null);
  const largest = (board ?? []).reduce((m, row) => { const v = score(row); return v !== null && v > m ? v : m; }, 1n);
  const listed: LeaderboardRow[] = board ? own && BigInt(own.rank) > 100n ? [...board, own] : board : [];
  const number = (label: string, text: string, value?: string) => <><dt>{label}</dt><dd>{details ? <DetailLink label={`${label} details`} details={details}><span {...(value === undefined ? {} : { 'data-own-rank-value': value })}>{text}</span></DetailLink> : text}</dd></>;
  return <section className="deck rank" aria-label="Self-reported leaderboard" data-rank={joined ? 'joined' : 'local'} aria-busy={loading}>
    <header className="deck-bar ledger-bar rank-bar"><h2>{joined ? 'Self-reported leaderboard' : 'Your days'}</h2>
      <Segmented label="Period" value={period} options={joined ? periods : localPeriods} onChange={setPeriod} />{joined && <Segmented label="Rank by" value={metric} options={metrics} onChange={setMetric} />}
      {joined && <div className="deck-tools"><Button variant="ghost" className="rank-refresh" disabled={loading} onClick={() => setAgain(n => n + 1)}>Refresh</Button></div>}
    </header>
    <div className="deck-stage rank-stage">
      {read?.error ? <p className="operation-error ledger-message" role="alert">{read.error}</p>
        : <Stage id={null} scope={null} hidden={!make} drag={false} option={joined ? 'field' : 'local'} options={[]} onOption={() => {}} {...(make ? { make } : {})}>
          {joined ? loading && <p className="overview-dim ledger-message" role="status">Loading…</p> : !make && <p className="overview-dim ledger-message">{failed ? 'Not available' : local ? 'No saved local usage for these dates' : 'Loading…'}</p>}
        </Stage>}
    </div>
    {joined ? <section className="ledger-rows rank-rows" aria-label="Board">
      {rank && !board && <p className="overview-dim ledger-message" role="status">Board not available</p>}
      {board && <div role="region" aria-label="Top 100" tabIndex={0} className="ledger-table"><table data-rank-board><caption className="sr-only">Top 100, self-reported</caption>
        <thead><tr><th scope="col" data-numeric>Rank</th><th scope="col">Account</th><th scope="col" data-numeric>Tokens</th><th scope="col" data-numeric>Estimated value</th><th scope="col" data-numeric>From you</th></tr></thead>
        <tbody>{listed.map(row => { const mine = own !== null && row.rank === own.rank && row.login === own.login, value = score(row), base = own ? score(own) : null, away = !mine && value !== null && base !== null ? value - base : null, text = away === null ? null : metric === 'tokens' ? exact.format(away < 0n ? -away : away) : money(String(away < 0n ? -away : away));
          return <tr key={row.rank} data-you={mine || undefined} data-rank-row={row.rank}><td data-numeric>{whole(row.rank)}</td><th scope="row"><bdi>@{row.login}</bdi></th><td data-numeric><span className="charts-table-tokens"><span className="charts-table-bar" aria-hidden="true"><i style={{ width: `${value === null ? 0 : Number(value * 10_000n / largest) / 100}%` }} /></span>{whole(row.totalTokens)}</span></td><td data-numeric>{money(row.estimatedValueMicros)}</td><td data-numeric>{mine ? 'You' : text === null ? own ? 'Not available' : '' : `${away! < 0n ? '−' : '+'}${text}`}</td></tr>; })}</tbody>
      </table></div>}
    </section> : <section className="ledger-rows rank-rows" aria-label="Days">
      {days.length > 0 && <div role="region" aria-label="Your days" tabIndex={0} className="ledger-table"><table data-rank-days><caption className="sr-only">Your days, largest first</caption>
        <thead><tr><th scope="col" data-numeric>Rank</th><th scope="col">Day</th><th scope="col" data-numeric>Tokens</th><th scope="col">Tools</th><th scope="col" data-numeric>From {last!.date === today ? 'today' : 'the last day'}</th></tr></thead>
        <tbody>{days.map(day => <tr key={day.date} data-you={day === last || undefined} data-rank-day={day.date}><td data-numeric>{day.rank}</td><th scope="row"><button type="button" className="ledger-cell" aria-haspopup="dialog" onClick={() => openDay(day)}><time dateTime={day.date}>{longDay(day.date)}</time></button></th>
          <td data-numeric><span className="charts-table-tokens"><span className="charts-table-bar rank-bar-parts" aria-hidden="true">{day.parts.map(p => <i key={p.tool} data-tint={localLogToolTints[p.tool]} style={{ width: `${Number(p.tokens * 10_000n / days[0]!.total) / 100}%` }} />)}</span>{exact.format(day.total)}</span></td><td>{day.parts.map(p => localLogToolNames[p.tool]).join(', ')}</td><td data-numeric>{day === last ? day.date === today ? 'Today' : 'Last day' : `${day.total < last!.total ? '−' : '+'}${exact.format(day.total < last!.total ? last!.total - day.total : day.total - last!.total)}`}</td></tr>)}</tbody>
      </table></div>}
    </section>}
    <aside className="rank-side" aria-label="Your rank">
      {joined && <section className="rank-own" data-own-rank><h3>You</h3><dl>
        {number('Rank', loading ? 'Loading…' : own ? whole(own.rank) : 'Not available', '')}
        {rank && <>{number('Participants', whole(rank.totalParticipants))}{own && <>{number('Tokens', whole(own.totalTokens))}{number('Estimated value', money(own.estimatedValueMicros))}</>}
          {own && BigInt(own.rank) > 1n && number(`To rank ${exact.format(BigInt(own.rank) - 1n)}`, gap === null ? 'Not available' : metric === 'tokens' ? exact.format(gap) : money(String(gap)))}
          <dt>Snapshot</dt><dd><time dateTime={rank.snapshotAt} title={rank.snapshotAt}>{dates.format(new Date(rank.snapshotAt))}</time></dd></>}
      </dl></section>}
      <LeaderboardSettings busy={busy || loading} onView={setView} />
      {!joined && <section className="rank-fields"><h3>An upload contains</h3><ul>{sent.map(name => <li key={name}><i aria-hidden="true" />{name}</li>)}</ul><h3>An upload never contains</h3><ul data-off>{kept.map(name => <li key={name}><i aria-hidden="true" />{name}</li>)}</ul></section>}
    </aside>
  </section>;
}
