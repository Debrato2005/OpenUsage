import { useEffect, useRef, useState } from 'react';
import type { LeaderboardFieldBin, LeaderboardMetric, LeaderboardPeriod, LeaderboardRow } from '../../../desktop/src/contracts';
import { Duel } from '../../../desktop/src/rank/duel';
import { FieldChart } from '../../../desktop/src/rank/chart';
import { brief, Face, money, nice, score, unitText, whole } from '../../../desktop/src/rank/field';
import { dollars } from '../../../desktop/src/usage-format';
import { date, decimal, record, type Snapshot } from './snapshot';
import { readWorkspace, Unlinked } from './sync';
import './rank.css';

const periods = { '7d': '7 days', '30d': '30 days', all: 'All time' } satisfies Record<LeaderboardPeriod, string>;
const metrics = { tokens: 'Tokens', value: 'Estimated value' } satisfies Record<LeaderboardMetric, string>;
type Standings = { entries: LeaderboardRow[]; field: LeaderboardFieldBin[] };

// v1 sends numeric row values and decimal-string bins. Validate before conversion.
function rowNumber(value: unknown): string {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (decimal(value) && BigInt(value) <= BigInt(Number.MAX_SAFE_INTEGER)) return value;
  throw new Error('Invalid rank number');
}

function board(payload: unknown, period: LeaderboardPeriod, metric: LeaderboardMetric): Standings {
  if (!record(payload) || payload.title !== 'Self-reported' || payload.period !== period || payload.metric !== metric
    || !Array.isArray(payload.entries) || payload.entries.length > 100 || !Array.isArray(payload.field)
    || payload.field.length > 64) throw new Error('Invalid standings');
  const entries = payload.entries.map((row: unknown, index): LeaderboardRow => {
    if (!record(row) || rowNumber(row.rank) !== String(index + 1) || typeof row.login !== 'string'
      || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(row.login)
      || !date(row.lastActive)) throw new Error('Invalid rank');
    const activeDays = rowNumber(row.activeDays);
    if (activeDays === '0') throw new Error('Invalid activity');
    return { rank: String(index + 1), login: row.login, totalTokens: rowNumber(row.totalTokens),
      estimatedValueMicros: row.estimatedValueMicros === null ? null : rowNumber(row.estimatedValueMicros),
      activeDays, lastActive: row.lastActive };
  });
  const field = payload.field.map((bin: unknown): LeaderboardFieldBin => {
    if (!record(bin) || !decimal(bin.low) || !decimal(bin.high) || !decimal(bin.count)
      || BigInt(bin.low) >= BigInt(bin.high)) throw new Error('Invalid field');
    return { low: bin.low, high: bin.high, count: bin.count };
  });
  const eligible = entries.some(entry => score(entry, metric) !== null);
  if (eligible !== (field.length > 0) || field.some((bin, index) => index > 0 && field[index - 1]?.high !== bin.low)) {
    throw new Error('Invalid field order');
  }
  return { entries, field };
}

type RankView = 'field' | 'board' | 'leagues';
type Scope = { view: RankView; period: LeaderboardPeriod; metric: LeaderboardMetric; band: string | null };

function readScope(): Scope {
  const query = new URLSearchParams(location.search);
  const period = query.get('period');
  const band = query.get('band');
  const rawView = query.get('view');
  return {
    view: rawView === 'board' || rawView === 'leagues' ? rawView : 'field',
    period: period === '7d' || period === 'all' ? period : '30d',
    metric: query.get('metric') === 'value' ? 'value' : 'tokens',
    band: decimal(band) ? band : null,
  };
}

function writeScope(scope: Scope) {
  const query = new URLSearchParams();
  if (scope.view === 'board' || scope.view === 'leagues') query.set('view', scope.view);
  if (scope.period !== '30d') query.set('period', scope.period);
  if (scope.metric !== 'tokens') query.set('metric', scope.metric);
  if (scope.band !== null) query.set('band', scope.band);
  const search = query.toString();
  const path = search ? `/rank?${search}` : '/rank';
  if (location.pathname + location.search !== path) history.pushState(null, '', path);
}

function Filter<T extends string>({ label, options, value, change }: {
  label: string; options: Record<T, string>; value: T; change: (value: T) => void;
}) {
  const entries = Object.entries(options) as [T, string][];
  return <>
    <div className="segments" role="group" aria-label={label}>
      {entries.map(([key, name]) => <button type="button" key={key} aria-pressed={value === key}
        onClick={() => change(key)}>{name}</button>)}
    </div>
    <label className="rank-select">{label}
      <select value={value} onChange={event => change(event.target.value as T)}>
        {entries.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
    </label>
  </>;
}

function rangeText(bin: LeaderboardFieldBin, metric: LeaderboardMetric) {
  return `${unitText(BigInt(bin.low), metric)}–${unitText(BigInt(bin.high), metric)}`;
}

function inRange(row: LeaderboardRow, metric: LeaderboardMetric, band: LeaderboardFieldBin) {
  const value = score(row, metric);
  return value !== null && value >= BigInt(band.low) && value < BigInt(band.high);
}

function RankField({ results, people, metric, band, choose, showBoard, pick }: {
  results: Standings; people: bigint; metric: LeaderboardMetric; band: LeaderboardFieldBin;
  choose: (low: string) => void; showBoard: (low: string | null) => void; pick: (entry: LeaderboardRow) => void;
}) {
  const hasListedPeople = results.entries.some(entry => inRange(entry, metric, band));
  return <div className="rank-field-layout">
    <section className="rank-field-panel" aria-labelledby="field-title">
      <header className="rank-pane-heading">
        <div><h2 id="field-title">People in the field</h2><strong className="rank-count">{whole(String(people))}</strong></div>
      </header>
      <FieldChart bins={results.field} metric={metric} mark={null} joined={false} tint={undefined}
        listed={results.entries} range={{ low: band.low, choose }} />
      <div className="rank-band">
        <label className="rank-select">Range
          <select value={band.low} onChange={event => choose(event.target.value)}>
            {results.field.map(item => <option key={item.low} value={item.low}>{rangeText(item, metric)}</option>)}
          </select>
        </label>
        <p className="rank-band-count" role="status"><strong>{whole(band.count)}</strong> in this range</p>
        {hasListedPeople ? <button className="outline" type="button" onClick={() => showBoard(band.low)}>Show on Board</button>
          : <span className="rank-no-rows">No listed people</span>}
      </div>
    </section>
    <section className="rank-leaders" aria-labelledby="rank-leaders-title">
      <header className="rank-pane-heading">
        <h2 id="rank-leaders-title">Leaders</h2>
        <button type="button" className="rank-text-action" onClick={() => showBoard(null)}>View Board</button>
      </header>
      <ol>
        {results.entries.slice(0, 6).map(entry => <li key={entry.login}>
          <button className="rank-leader" type="button" onClick={() => pick(entry)}>
            <span className="rank-position">{entry.rank}</span>
            <span className="rank-person"><i className="rank-face"><Face login={entry.login} /></i><bdi>{entry.login}</bdi></span>
            <strong>{brief(score(entry, metric), metric)}</strong>
          </button>
        </li>)}
      </ol>
    </section>
  </div>;
}

function Squares({ value, unit }: { value: bigint | null; unit: bigint }) {
  if (value === null) return null;
  const units = (value + unit - 1n) / unit;
  const cells = units > 48n ? 48 : Number(units);
  return <span className="square-bar" aria-hidden="true">
    {Array.from({ length: cells }, (_, index) => <i key={index} />)}
  </span>;
}

const compactDollars = new Intl.NumberFormat('en-US', {
  notation: 'compact', style: 'currency', currency: 'USD', maximumFractionDigits: 2,
});

function compactValue(micros: string | null) {
  if (micros === null) return '—';
  const value = BigInt(micros);
  return value < 1_000_000_000n ? dollars(value) : compactDollars.format(value / 1_000_000n);
}

function RankBoard({ results, metric, band, clearBand, pick }: {
  results: Standings; metric: LeaderboardMetric; band: LeaderboardFieldBin | undefined;
  clearBand: () => void; pick: (entry: LeaderboardRow) => void;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const entries = results.entries.filter(entry => (!band || inRange(entry, metric, band))
    && (!term || entry.login.toLowerCase().includes(term)));
  const square = nice(((score(results.entries[0]!, metric) ?? 0n) + 47n) / 48n);
  return <section className="rank-board-panel" aria-labelledby="rank-board-title">
    <header className="rank-board-tools">
      <div>
        <h2 id="rank-board-title" tabIndex={-1}>Board</h2>
        <p className="rank-board-count" role="status">{entries.length} of {results.entries.length} listed</p>
      </div>
      <label className="rank-search">Find a person
        <input type="search" value={search} maxLength={39} onChange={event => setSearch(event.target.value)} />
      </label>
    </header>
    {band && <div className="rank-active-band">
      <span>Range <strong>{rangeText(band, metric)}</strong></span>
      <button className="rank-text-action" type="button" onClick={clearBand}>Clear range</button>
    </div>}
    {entries.length > 0 ? <table className="rank-table" aria-label="Rank board" data-rank-by={metric}>
      <thead>
        <tr>
          <th scope="col" className="rank-position">#</th>
          <th scope="col" className="rank-name-heading">Person</th>
          <th scope="col" className="rank-unit">One square, <b>{unitText(square, metric)}</b></th>
          <th scope="col" className="rank-tokens" aria-sort={metric === 'tokens' ? 'descending' : undefined}>Tokens</th>
          <th scope="col" className="rank-value" aria-sort={metric === 'value' ? 'descending' : undefined}>Estimated value</th>
          <th scope="col" className="rank-activity">Active days</th>
          <th scope="col" className="rank-activity rank-date">Last active</th>
        </tr>
      </thead>
      <tbody>
        {entries.map(entry => <tr key={entry.login}>
          <td className="rank-position">{entry.rank}</td>
          <th scope="row">
            <button type="button" className="rank-person rank-person-action" onClick={() => pick(entry)}>
              <i className="rank-face"><Face login={entry.login} /></i><bdi>{entry.login}</bdi>
            </button>
          </th>
          <td className="rank-unit"><Squares value={score(entry, metric)} unit={square} /></td>
          <td className="rank-tokens"><span title={whole(entry.totalTokens)}>{brief(BigInt(entry.totalTokens), 'tokens')}</span></td>
          <td className="rank-value" aria-label={entry.estimatedValueMicros === null ? 'Not available' : undefined}>
            <span title={money(entry.estimatedValueMicros)}>{compactValue(entry.estimatedValueMicros)}</span>
          </td>
          <td className="rank-activity">{whole(entry.activeDays)}</td>
          <td className="rank-activity rank-date"><time dateTime={entry.lastActive}>{entry.lastActive}</time></td>
        </tr>)}
      </tbody>
    </table> : <p className="panel-state">{term ? 'No matching people' : 'No listed people in this range'}</p>}
  </section>;
}

function LeaguesPanel() {
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'unlinked' }
    | { status: 'unavailable' }
    | { status: 'ready'; leagues: Snapshot['leagues'] }
  >({ status: 'loading' });

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const devices = await readWorkspace([]);
        if (!active) return;
        const ready = devices.filter(device => device.snapshot != null);
        // Prefer the newest snapshot that actually carries a leagues array; fall back to null, then any snapshot.
        const byNewest = (a: typeof ready[number], b: typeof ready[number]) =>
          (b.receivedAtMs ?? -1) - (a.receivedAtMs ?? -1);
        const withArray = ready.filter(device => Array.isArray(device.snapshot?.leagues)).sort(byNewest)[0];
        const withNull = ready.filter(device => device.snapshot?.leagues === null).sort(byNewest)[0];
        const chosen = withArray ?? withNull ?? ready.sort(byNewest)[0];
        setState({ status: 'ready', leagues: chosen?.snapshot?.leagues });
      } catch (error) {
        if (!active) return;
        setState({ status: error instanceof Unlinked ? 'unlinked' : 'unavailable' });
      }
    };
    void load();
    return () => { active = false; };
  }, []);

  if (state.status === 'loading') return <p className="panel-state" role="status">Loading leagues</p>;
  if (state.status === 'unlinked') return <p className="panel-state" role="status">Link a desktop to see your leagues</p>;
  if (state.status === 'unavailable' || state.leagues === null) {
    return <p className="panel-state" role="status">Leagues unavailable</p>;
  }
  if (state.leagues === undefined) {
    return <p className="panel-state" role="status">No league snapshot from this desktop</p>;
  }
  if (state.leagues.length === 0) return <p className="panel-state" role="status">No leagues yet</p>;

  return <div className="rank-leagues">{state.leagues.map(league => <section key={`${league.name}:${league.weekStart}`} className="rank-board-panel" aria-label={league.name}>
    <header className="rank-board-tools">
      <div>
        <h2>{league.name}</h2>
        <p className="rank-board-count">{league.weekStart}–{league.weekEnd}</p>
      </div>
    </header>
    <table className="rank-table" aria-label={`${league.name} standings`}>
      <thead>
        <tr>
          <th scope="col" className="rank-position">#</th>
          <th scope="col" className="rank-name-heading">Member</th>
          <th scope="col" className="rank-tokens">Tokens</th>
          <th scope="col" className="rank-value">Estimated value</th>
          <th scope="col" className="rank-activity">Active days</th>
        </tr>
      </thead>
      <tbody>{league.members.map(member => <tr key={member.alias}>
        <td className="rank-position">{member.rank ?? '—'}</td>
        <th scope="row">
          <span className="rank-person league-member">
            <bdi>{member.alias}</bdi>
            {(member.you || member.organizer) && <small className="league-role">
              {member.you && member.organizer ? 'You · Organizer' : member.you ? 'You' : 'Organizer'}
            </small>}
          </span>
        </th>
        <td className="rank-tokens">{member.totalTokens === null ? '—' : <span title={whole(member.totalTokens)}>{brief(BigInt(member.totalTokens), 'tokens')}</span>}</td>
        <td className="rank-value">{member.estimatedValueMicros === null ? 'Not available' : dollars(member.estimatedValueMicros)}</td>
        <td className="rank-activity">{whole(member.activeDays)}</td>
      </tr>)}</tbody>
    </table>
  </section>)}</div>;
}

export function Rank() {
  const [scope, setScope] = useState(readScope);
  const { view, period, metric, band } = scope;
  const [picked, select] = useState<LeaderboardRow | null>(null);
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ period: LeaderboardPeriod; metric: LeaderboardMetric; board: Standings | null }>();
  const [selection, setSelection] = useState<{ key: string; low: string }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const focusBoard = useRef(false);

  const update = (next: Scope) => {
    writeScope(next);
    setScope(next);
  };
  useEffect(() => {
    const back = () => setScope(readScope());
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const needsBoard = view !== 'leagues';
  useEffect(() => {
    if (!needsBoard) return;
    const active = new AbortController();
    const load = async () => {
      try {
        const query = new URLSearchParams({ period, metric });
        const response = await fetch(`/api/public/leaderboard?${query}`, {
          credentials: 'omit', redirect: 'error', signal: AbortSignal.any([active.signal, AbortSignal.timeout(10_000)]),
        });
        if (!response.ok) throw new Error('Standings unavailable');
        const standings = board(await response.json(), period, metric);
        if (!active.signal.aborted) setResult({ period, metric, board: standings });
      } catch {
        if (!active.signal.aborted) setResult({ period, metric, board: null });
      }
    };
    void load();
    return () => active.abort();
  }, [needsBoard, period, metric, attempt]);

  const current = result?.period === period && result.metric === metric ? result.board : undefined;
  const people = current?.field.reduce((total, item) => total + BigInt(item.count), 0n) ?? 0n;
  const key = `${period}:${metric}`;
  const filteredBand = current?.field.find(item => item.low === band);
  const leader = current?.entries[0];
  const rival = current?.entries.find(row => row.login !== picked?.login);
  const player = (row: LeaderboardRow) => ({ login: row.login, tokens: score(row, 'tokens'), value: score(row, 'value') });
  const activeBand = filteredBand ?? current?.field.find(item => selection?.key === key && item.low === selection.low)
    ?? (leader && current?.field.find(item => inRange(leader, metric, item))) ?? current?.field[0];

  useEffect(() => {
    const modal = dialog.current;
    if (picked && modal && !modal.open) modal.showModal();
  }, [picked]);
  const showBoard = (low: string | null) => {
    focusBoard.current = true;
    update({ ...scope, view: 'board', band: low });
  };
  useEffect(() => {
    if (!focusBoard.current || view !== 'board') return;
    focusBoard.current = false;
    document.getElementById('rank-board-title')?.focus();
  }, [view, band]);

  return <div className="rank-shell">
    <header className="rank-header">
      <div className="rank-heading"><h1>Rank</h1><span>Self-reported</span></div>
      <div className="rank-controls">
        <div className="tab-group" role="group" aria-label="Rank view">
          <button type="button" aria-pressed={view === 'field'} onClick={() => update({ ...scope, view: 'field', band: null })}>Field</button>
          <button type="button" aria-pressed={view === 'board'} onClick={() => update({ ...scope, view: 'board' })}>Board</button>
          <button type="button" aria-pressed={view === 'leagues'} onClick={() => update({ ...scope, view: 'leagues', band: null })}>Leagues</button>
        </div>
        {view !== 'leagues' && <div className="rank-filters">
          <Filter label="Period" options={periods} value={period} change={next => update({ ...scope, period: next, band: null })} />
          <Filter label="Rank by" options={metrics} value={metric} change={next => update({ ...scope, metric: next, band: null })} />
        </div>}
      </div>
    </header>
    {view === 'leagues' ? <LeaguesPanel />
      : current === undefined ? <p className="panel-state" role="status">Loading rank</p>
      : current === null ? <div className="rank-error">
        <p role="status">Rank unavailable</p>
        <button className="outline" type="button" onClick={() => { setResult(undefined); retry(attempt + 1); }}>Retry</button>
      </div>
      : !current.entries.length ? <p className="panel-state">No entries in this period</p>
      : view === 'field' && !activeBand ? <div className="rank-error">
        <p role="status">No estimates in this period</p>
        <button className="outline" type="button" onClick={() => showBoard(null)}>View Board</button>
      </div>
      : view === 'field' && activeBand ? <RankField key={key} results={current} people={people} metric={metric} band={activeBand}
        choose={low => setSelection({ key, low })} showBoard={showBoard} pick={select} />
      : <RankBoard key={key} results={current} metric={metric} band={filteredBand}
        clearBand={() => showBoard(null)} pick={select} />}
    <dialog ref={dialog} id="rank-person" aria-labelledby="rank-person-name" onClose={() => select(null)}>
      <div className="dialog-bar"><h2 id="rank-person-name">{picked?.login ?? 'Rank details'}</h2>
        <form method="dialog"><button className="outline" type="submit">Close</button></form></div>
      {picked && rival && <Duel first={player(picked)} second={player(rival)} initial={metric} />}
      {picked && <dl className="details-list">
        <div><dt>Rank</dt><dd>#{picked.rank}</dd></div>
        <div><dt>Tokens</dt><dd>{whole(picked.totalTokens)}</dd></div>
        <div><dt>Estimated value</dt><dd>{money(picked.estimatedValueMicros)}</dd></div>
        <div><dt>Active days</dt><dd>{whole(picked.activeDays)}</dd></div>
        <div><dt>Last active</dt><dd>{picked.lastActive}</dd></div>
      </dl>}
    </dialog>
  </div>;
}
