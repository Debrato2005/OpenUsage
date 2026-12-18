import { Art } from './art';
import { Periods } from './periods';
import { useState } from 'react';
import { localLogToolNames } from '../../../desktop/src/local-tools';
import { compactCount } from '../../../desktop/src/usage-format';
import { money, whole } from '../../../desktop/src/rank/field';
import { pixels } from '../../../desktop/src/stage/glyphs';
import type { QuotaWindow, Snapshot } from './snapshot';

function dateTime(value: string | null, zone: string) {
  return value === null ? 'Unavailable' : new Intl.DateTimeFormat('en', {
    timeZone: zone, dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(value));
}

function PixelNumber({ value }: { value: string }) {
  const { out, columns } = pixels(value);
  return <svg className="pixel-number" viewBox={`0 0 ${columns} 7`} aria-hidden="true" shapeRendering="crispEdges">
    {out.filter(pixel => pixel.on).map(({ x, y }) => <rect key={`${x}.${y}`} x={x} y={y} width=".82" height=".82" />)}
  </svg>;
}

type Group = NonNullable<Snapshot['usage']>['grouped'][number];

function DayChart({ rows }: { rows: Group['dated'] }) {
  const height = 20;
  const values = rows.map(row => BigInt(row.tokens));
  const max = values.reduce((highest, value) => value > highest ? value : highest, 0n);
  return <svg className="day-chart" aria-hidden="true" viewBox={`0 0 ${rows.length * 2} ${height}`} preserveAspectRatio="none">
    {values.map((value, index) => {
      const count = max === 0n ? 0 : Number((value * BigInt(height) + max - 1n) / max);
      return <path key={index} data-retained={rows[index]?.retained || undefined}
        d={Array.from({ length: count }, (_, y) => `M${index * 2} ${height - y - 1}h1.6v.8h-1.6z`).join('')} />;
    })}
  </svg>;
}

type Usage = NonNullable<Snapshot['usage']>;
const sum = (values: (string | null)[]) => values.some(value => value === null) ? null
  : values.reduce((total, value) => total + BigInt(value!), 0n).toString();

/** Every tool and source added together by day. Undated totals and values stay unknown when any part is unknown. */
export function combined(usage: Usage, zone: string): Group {
  const days = new Map<string, { tokens: bigint; micros: bigint | null; retained: boolean; observed: string }>();
  const add = (date: string, tokens: string, micros: string | null, retained: boolean, observed: string) => {
    const day = days.get(date) ?? { tokens: 0n, micros: 0n, retained: false, observed };
    day.tokens += BigInt(tokens);
    day.micros = day.micros === null || micros === null ? null : day.micros + BigInt(micros);
    day.retained ||= retained;
    if (observed > day.observed) day.observed = observed;
    days.set(date, day);
  };
  for (const group of usage.grouped) for (const row of group.dated) add(row.date, row.tokens, row.micros, row.retained, row.observed);
  for (const source of usage.legacy) for (const row of source.days) add(row.date, row.tokens, row.micros, row.retained, source.observed ?? '');
  const dated = [...days.entries()].sort(([a], [b]) => a < b ? -1 : 1)
    .map(([date, day]) => ({ date, retained: day.retained, observed: day.observed, tokens: day.tokens.toString(), micros: day.micros?.toString() ?? null }));
  const observed = [...usage.grouped, ...usage.legacy].map(row => row.observed).filter((v): v is string => v !== null).sort().at(-1) ?? null;
  const unplaced = usage.grouped.filter(group => group.unplaced);
  return {
    tool: usage.grouped[0]?.tool ?? usage.legacy[0]!.tool, zone, observed, dated,
    total: { tokens: sum(dated.map(day => day.tokens))!, micros: sum(dated.map(day => day.micros)) },
    unplaced: unplaced.length ? { tokens: sum(unplaced.map(g => g.unplaced!.tokens))!, micros: sum(unplaced.map(g => g.unplaced!.micros)) } : null,
  };
}

export function Overview({ snapshot }: { snapshot: Snapshot }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [view, setView] = useState<'total' | 'days' | 'Compare' | 'Records' | 'Fingerprint'>('total');
  const [cut, select] = useState<{ from: string; to: string } | null>(null);
  const usage = snapshot.usage;
  const tools = usage ? [
    ...usage.grouped.map(row => ({ key: row.tool, name: localLogToolNames[row.tool], grouped: row, legacy: null })),
    ...usage.legacy.map((row, index) => ({ key: row.id, name: `${localLogToolNames[row.tool]} · Source ${index + 1}`, grouped: null, legacy: row })),
  ] : [];
  // Every tool counts by default. A person can leave tools out; one left in shows that tool alone.
  const picked = tools.filter(tool => !hidden.includes(tool.key));
  const toggle = (key: string) => { select(null); setHidden(hidden.includes(key) ? hidden.filter(k => k !== key) : picked.length > 1 ? [...hidden, key] : hidden); };
  const selected = !usage || !picked.length ? undefined : picked.length === 1 ? picked[0]
    : { key: 'all', name: picked.length === tools.length ? 'All tools' : picked.map(tool => tool.name).join(' + '),
      grouped: combined({ ...usage, grouped: picked.flatMap(t => t.grouped ? [t.grouped] : []), legacy: picked.flatMap(t => t.legacy ? [t.legacy] : []) }, snapshot.zone), legacy: null };
  const group = selected?.grouped;
  const saved = group ?? selected?.legacy;
  const history = group?.dated ?? selected?.legacy?.days ?? [];
  const filtered = cut ? history.filter(d => d.date >= cut.from && d.date <= cut.to) : history;
  const buckets = saved ? history.map(d => ({ startDate: d.date, tool: saved.tool, totalTokens: d.tokens, retained: d.retained })) : [];
  return <>
    <header className="view-bar">
      <h1>Overview</h1>
      <div className="tab-group" role="group" aria-label="Usage view" onClick={e => { if (e.target instanceof HTMLButtonElement) select(null); }}>
        <button type="button" aria-pressed={view === 'total'} onClick={() => setView('total')}>Total</button>
        <button type="button" aria-pressed={view === 'days'} onClick={() => setView('days')}>Days</button>
        {(['Fingerprint', 'Records', 'Compare'] as const).map(id => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{id}</button>)}
      </div>
      {tools.length > 1 && <div className="tab-group tool-picker" role="group" aria-label="Tools">
        {tools.map(tool => <button key={tool.key} type="button" aria-pressed={!hidden.includes(tool.key)} onClick={() => toggle(tool.key)}>{tool.name}</button>)}
      </div>}
    </header>
    {!selected || !saved || !usage ? <p className="panel-state">No synced usage sources</p> : <>
      <div className="overview-layout">
        <section className="usage-stage" aria-label={view === 'total' ? 'Token total' : 'Token history'}>
          <div className="stage-heading"><h2>{selected.name}</h2><span>{usage.from} – {usage.to}</span></div>
          {view === 'Compare' ? <Periods key={selected.key + hidden.join() + usage.to} rows={history} from={usage.from} to={usage.to} zone={saved.zone} />
            : !cut && (view === 'Fingerprint' || view === 'Records') ? <Art key={selected.key + hidden.join() + usage.from + view} mode={view} from={usage.from} to={usage.to} rows={buckets} open={(from, to) => select({ from, to })} />
            : view === 'total' && group ? <div className="metric-hero">
            {group.total && <PixelNumber value={compactCount(BigInt(group.total.tokens))} />}
            <div><strong>{group.total ? whole(group.total.tokens) : 'Unavailable'}</strong> <span>tokens</span></div>
          </div> : <>
            {cut && <button type="button" className="outline" onClick={() => select(null)}>Back to {view}</button>}
            {!cut && !!group?.dated.length && <DayChart rows={group.dated} />}
            <ul className="reading-list">
              {filtered.slice().reverse().map((row, index) =>
                <li key={index}><span>{row.date}{'model' in row && row.model && <small>{row.model}</small>}
                  {row.retained && <small>Retained</small>}</span><strong>{whole(row.tokens)} <small>tokens</small></strong></li>)}
            </ul>
            {!filtered.length && <p className="panel-state">No saved days</p>}
          </>}
        </section>
        <aside className="facts-side">
          <h2>Source details</h2>
          <dl className="details-list">
            <div><dt>Scope</dt><dd>{selected.key === 'all' ? `${picked.length} sources combined` : group ? 'Grouped local logs' : 'Legacy local logs'}</dd></div>
            <div><dt>Time zone</dt><dd>{saved.zone}</dd></div>
            <div><dt>Observed</dt><dd>{dateTime(saved.observed, saved.zone)}</dd></div>
            <div><dt>Period end</dt><dd>{usage.to}</dd></div>
          </dl>
        </aside>
      </div>
      {group && <dl className="metrics-strip">
        <div><dt>Dated tokens</dt><dd>{group.total ? whole(group.total.tokens) : 'Unavailable'}</dd></div>
        <div><dt>Estimated value</dt><dd>{money(group.total?.micros ?? null)}</dd></div>
        <div><dt>Undated tokens</dt><dd>{group.unplaced ? whole(group.unplaced.tokens) : 'Unavailable'}</dd></div>
        <div><dt>Undated estimated value</dt><dd>{money(group.unplaced?.micros ?? null)}</dd></div>
      </dl>}
    </>}
  </>;
}

const windowName = (minutes: string | null) => minutes === '300' ? 'Five-hour' : minutes === '10080' ? 'Weekly'
  : minutes ? `${whole(minutes)}-minute` : 'Quota window';

function Quota({ window, zone, stale, now }: { window: QuotaWindow; zone: string; stale: boolean; now: number }) {
  const name = windowName(window.minutes);
  const percent = 100 - window.used;
  const expired = window.reset !== null && Date.parse(window.reset) <= now;
  return <div className="quota-reading" data-low={percent <= 10 || undefined}>
    <div><b>{name}</b><span>{window.reset === null ? 'Reset unavailable' :
      `${expired ? 'Scheduled reset' : 'Reset'} · ${dateTime(window.reset, zone)}`}</span></div>
    <div className="quota-value"><strong>{percent}%</strong><span>{stale ? 'Stale' : 'Remaining'}</span></div>
    <svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">
      <rect width="100" height="4" />
      <rect className="progress" width={percent} height="4" />
      <path d="M0 2H100" strokeDasharray="0.45 4.55" strokeWidth="4" />
    </svg>
  </div>;
}

function planAmount(amount: string, scale: number) {
  const padded = amount.padStart(scale + 1, '0');
  return scale === 0 ? whole(padded) : `${whole(padded.slice(0, -scale))}.${padded.slice(-scale)}`;
}

const providerNames: Record<string, string> = { codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini CLI', antigravity: 'Antigravity' };

export function Accounts({ snapshot, now, offline }: { snapshot: Snapshot; now: number; offline: boolean }) {
  const active = snapshot.profiles.filter(profile => !profile.archived);
  return <>
    <header className="view-bar"><h1>Accounts</h1></header>
    {!active.length ? <p className="panel-state">No synced accounts</p> : <div className="accounts-grid">
      {active.map((profile, index) => {
        const quota = profile.quota;
        const stale = offline || profile.state !== 'connected' || (quota !== null
          && (now - Date.parse(quota.observed) >= 600_000 || Date.parse(quota.observed) > now));
        const plans = profile.subscriptions.filter(plan => !plan.archived);
        const provider = providerNames[profile.provider] ?? profile.provider;
        return <section className="account-panel" key={profile.id}>
          <header className="account-heading"><h2>{profile.alias ?? `${provider} ${index + 1}`}</h2>
            <span>{provider} · {profile.state.replaceAll('_', ' ')}</span></header>
          <div className="quota-windows">
            {quota?.windows.map((window, index) => <Quota key={index} window={window} zone={snapshot.zone} stale={stale
              || (window.reset !== null && Date.parse(window.reset) <= now)} now={now} />)}
            {!quota?.windows.length && <p className="panel-state">Quota unavailable</p>}
          </div>
          {quota && <details><summary>Reading details</summary><dl className="details-list">
            <div><dt>Source</dt><dd>{quota.method}</dd></div>
            <div><dt>Scope</dt><dd>{quota.scope.replaceAll('_', ' ')}</dd></div>
            <div><dt>Observed</dt><dd>{dateTime(quota.observed, snapshot.zone)}</dd></div>
            {quota.windows.map((window, index) => <div key={index}><dt>{windowName(window.minutes)} reset</dt>
              <dd>{window.resetState?.replaceAll('_', ' ') ?? 'Unavailable'}</dd></div>)}
          </dl></details>}
          {plans.length > 0 && <details><summary>Subscriptions</summary><ul className="reading-list">
            {plans.map((plan, index) => <li key={index}><span>{plan.amount === null ? 'Price unavailable' :
              `${plan.currency} ${planAmount(plan.amount, plan.scale)}`}
              {plan.cadence && <small>{plan.interval} {plan.cadence}</small>}
              {plan.renewal && <small>Renews {plan.renewal}</small>}</span>
              <small>Confirmed {dateTime(plan.observed, snapshot.zone)}</small></li>)}
          </ul></details>}
        </section>;
      })}
    </div>}
  </>;
}
