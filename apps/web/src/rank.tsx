import { useEffect, useState } from 'react';
import type { LeaderboardFieldBin, LeaderboardMetric, LeaderboardPeriod, LeaderboardRow } from '../../../desktop/src/contracts';
import { FieldChart } from '../../../desktop/src/rank/chart';
import { brief, Face, money, nice, score, unitText, whole } from '../../../desktop/src/rank/field';
import { date, decimal, record } from './snapshot';
import './rank.css';

const periods = { '7d': '7 days', '30d': '30 days', all: 'All time' } satisfies Record<LeaderboardPeriod, string>;
const metrics = { tokens: 'Tokens', value: 'Estimated value' } satisfies Record<LeaderboardMetric, string>;
type Standings = { entries: LeaderboardRow[]; field: LeaderboardFieldBin[] };

function board(payload: unknown, period: LeaderboardPeriod, metric: LeaderboardMetric): Standings {
  if (!record(payload) || payload.title !== 'Self-reported' || payload.period !== period || payload.metric !== metric
    || !Array.isArray(payload.entries) || payload.entries.length > 100 || !Array.isArray(payload.field)
    || payload.field.length > 64) throw new Error('Invalid standings');
  const entries = payload.entries.map((row: unknown, index): LeaderboardRow => {
    if (!record(row) || row.rank !== String(index + 1) || typeof row.login !== 'string'
      || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(row.login)
      || !decimal(row.totalTokens) || (row.estimatedValueMicros !== null && !decimal(row.estimatedValueMicros))
      || (!decimal(row.activeDays) || row.activeDays === '0') || !date(row.lastActive)) throw new Error('Invalid rank');
    return { rank: row.rank, login: row.login, totalTokens: row.totalTokens, estimatedValueMicros: row.estimatedValueMicros,
      activeDays: row.activeDays, lastActive: row.lastActive };
  });
  const field = payload.field.map((bin: unknown): LeaderboardFieldBin => {
    if (!record(bin) || !decimal(bin.low) || !decimal(bin.high) || !decimal(bin.count)
      || BigInt(bin.low) >= BigInt(bin.high)) throw new Error('Invalid field');
    return { low: bin.low, high: bin.high, count: bin.count };
  });
  if ((entries.length && !field.length) || field.some((bin, index) => index > 0 && field[index - 1]?.high !== bin.low)) {
    throw new Error('Invalid field order');
  }
  return { entries, field };
}

function Row({ row, metric, pick, squares }: { row: LeaderboardRow; metric: LeaderboardMetric;
  pick: () => void; squares?: bigint }) {
  const amount = score(row, metric);
  const units = squares && amount ? (amount + squares - 1n) / squares : 0n;
  const cells = units > 48n ? 48 : Number(units);
  return <li>
    <button type="button" className={squares ? 'standing standing-bar' : 'standing'} onClick={pick}>
      <span className="position">{row.rank}</span><i className="face"><Face login={row.login} /></i>
      <bdi>{row.login}</bdi>
      {squares && <span className="square-bar" aria-hidden="true">
        {Array.from({ length: cells }, (_, index) => <i key={index} />)}
      </span>}
      <strong>{squares ? metric === 'tokens' ? whole(row.totalTokens) : money(row.estimatedValueMicros) : brief(amount, metric)}</strong>
    </button>
  </li>;
}

export function Rank() {
  const [view, setView] = useState<'field' | 'board'>('field');
  const [period, setPeriod] = useState<LeaderboardPeriod>('30d');
  const [metric, setMetric] = useState<LeaderboardMetric>('tokens');
  const [picked, select] = useState<LeaderboardRow | null>(null);
  const [result, setResult] = useState<{ period: LeaderboardPeriod; metric: LeaderboardMetric; board: Standings | null }>();
  useEffect(() => {
    const active = new AbortController();
    const load = async () => {
      try {
        const query = new URLSearchParams({ period, metric });
        const response = await fetch(`/api/public/leaderboard?${query}`, {
          credentials: 'omit', redirect: 'error', signal: AbortSignal.any([active.signal, AbortSignal.timeout(10_000)]),
        });
        if (!response.ok) throw new Error('Standings unavailable');
        setResult({ period, metric, board: board(await response.json(), period, metric) });
      } catch {
        if (!active.signal.aborted) setResult({ period, metric, board: null });
      }
    };
    void load();
    return () => active.abort();
  }, [period, metric]);

  const current = result?.period === period && result.metric === metric ? result.board : undefined;
  const top = current?.entries[0];
  const square = nice(((top ? score(top, metric) ?? 0n : 0n) + 47n) / 48n);
  const people = current?.field.reduce((total, bin) => total + BigInt(bin.count), 0n);
  const row = picked && current?.entries.find(entry => entry.login === picked.login);
  const pick = (entry: LeaderboardRow | null) => {
    if (!entry) return;
    select(entry);
    const dialog = document.querySelector<HTMLDialogElement>('#rank-person');
    if (dialog && !dialog.open) dialog.showModal();
  };

  return <>
    <header className="view-bar">
      <h1>Rank</h1>
      <div className="tab-group" role="group" aria-label="Rank view">
        <button type="button" aria-pressed={view === 'field'} onClick={() => setView('field')}>Field</button>
        <button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')}>Board</button>
      </div>
      <div className="bar-filters">
        <div className="segments" role="group" aria-label="Rank period">
          {Object.entries(periods).map(([key, label]) => <button type="button" key={key} aria-pressed={period === key}
            onClick={() => setPeriod(key as LeaderboardPeriod)}>{label}</button>)}
        </div>
        <div className="segments" role="group" aria-label="Rank metric">
          {Object.entries(metrics).map(([key, label]) => <button type="button" key={key} aria-pressed={metric === key}
            onClick={() => setMetric(key as LeaderboardMetric)}>{label}</button>)}
        </div>
      </div>
    </header>
    {!current ? <p className="panel-state" role="status">{current === null ? 'Rank unavailable' : 'Loading rank'}</p>
      : !top ? <p className="panel-state">No entries in this period</p>
      : <div className="rank-layout" data-view={view}>
        {view === 'field' ? <section className="field-stage" aria-labelledby="field-title">
          <h2 id="field-title">People in the field</h2>
          <strong className="display-number">{people === undefined ? '—' : whole(String(people))}</strong>
          <FieldChart bins={current.field} metric={metric} mark={null} joined={false} tint={undefined}
            listed={current.entries} onPick={(_, entry) => pick(entry)} />
        </section> : <section className="standings" aria-label="Rank board">
          <div className="standing standing-bar standing-head" aria-hidden="true">
            <span>#</span><i /><span>Person</span><span>One square, <b>{unitText(square, metric)}</b></span>
            <span>{metrics[metric]}</span>
          </div>
          <ol>{current.entries.map(entry => <Row key={entry.login} row={entry} metric={metric} squares={square} pick={() => pick(entry)} />)}</ol>
        </section>}
        <aside className="rank-side">
          <h2>Self-reported</h2>
          {view === 'field' ? <ol>{current.entries.slice(0, 12).map(entry => <Row key={entry.login} row={entry}
            metric={metric} pick={() => pick(entry)} />)}</ol>
            : <dl className="details-list">
              <div><dt>People</dt><dd>{people === undefined ? '—' : whole(String(people))}</dd></div>
              <div><dt>Period</dt><dd>{periods[period]}</dd></div>
              <div><dt>Rank by</dt><dd>{metrics[metric]}</dd></div>
            </dl>}
        </aside>
      </div>}
    <dialog id="rank-person" aria-labelledby="rank-person-name">
      <div className="dialog-bar"><h2 id="rank-person-name">{row?.login ?? 'Rank details'}</h2>
        <form method="dialog"><button className="outline" type="submit">Close</button></form></div>
      {row && <dl className="details-list">
        <div><dt>Rank</dt><dd>#{row.rank}</dd></div>
        <div><dt>Tokens</dt><dd>{whole(row.totalTokens)}</dd></div>
        <div><dt>Estimated value</dt><dd>{money(row.estimatedValueMicros)}</dd></div>
        <div><dt>Active days</dt><dd>{whole(row.activeDays)}</dd></div>
        <div><dt>Last active</dt><dd>{row.lastActive}</dd></div>
      </dl>}
    </dialog>
  </>;
}
