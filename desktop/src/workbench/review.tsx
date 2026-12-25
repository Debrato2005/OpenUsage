import { useDateFormat } from '../time-display';
import { useEffect, useState, type CSSProperties } from 'react';
import { invoke, type ProfileRecord, type SubscriptionRecord } from '../contracts';
import type { Report, Coverage } from './contract';
import { keyOf, labelOf } from './planner';
import { day, na, type Capacity } from './use-capacity';

type Plan = { account: string; terms: SubscriptionRecord };
const title = ({ account, terms }: Plan) => account + ' · ' + terms.plan;
function Terms({ plan }: { plan: Plan }) {
  const stamp = useDateFormat().format;
  const p = plan.terms;
  return <div className="plan-terms">
    <h3>{title(plan)}</h3>
    <strong>{p.price === null ? na : p.currency + ' ' + p.price}</strong>
    <small>{p.intervalUnit === 'once' ? 'Once' : p.intervalUnit && p.intervalCount ?
      'Every ' + p.intervalCount + ' ' + p.intervalUnit + (p.intervalCount > 1 ? 's' : '') : na}</small>
    <div className="capacity-pair"><span>Renewal</span><b>{p.renewalDate ?? na}</b></div>
    <div className="capacity-pair"><span>Entered terms</span><b>{stamp(Date.parse(p.confirmedAtUtc))}</b></div>
  </div>;
}

type PairProps = { first: Plan; second: Plan; end: number; replay: (from: number, to: number) => void };
function Comparison({ first, second, end, replay }: PairProps) {
  const stamp = useDateFormat().format;
  const [hidden, hide] = useState<'a' | 'b' | null>(null);
  const [counts, set] = useState<Coverage | null>();
  const [cursor, pick] = useState(0);
  const a = first.terms.id, b = second.terms.id;
  useEffect(() => {
    let current = true;
    set(undefined);
    invoke('subscription_coverage', { first: a, second: b, from: end - 7 * day, to: end })
      .then(value => { if (current) set(value); }, () => { if (current) set(null); });
    return () => { current = false; };
  }, [a, b, end]);
  const labels = { a: first.account + ' only', b: second.account + ' only', both: 'Both', neither: 'Neither', unknown: 'Unknown' };
  const check = counts?.checks[cursor];
  return <section className="coverage">
    <div className="work-row"><h3>Subscription Coverage</h3>
      {hidden ? <button type="button" onClick={() => hide(null)}>Restore both</button>
        : <>{[first, second].map((plan, i) => <button key={plan.terms.id} type="button" onClick={() => hide(i === 0 ? 'a' : 'b')}>Hide {plan.account}</button>)}</>}
    </div>
    {counts ? <>
      <div className="coverage-ribbon" data-hidden={hidden ?? undefined} style={{ '--cols': Math.max(1, counts.checks.length) } as CSSProperties} aria-hidden="true">
        {counts.checks.map(([time, key]) => <i key={time} data-check={key} />)}
      </div>
      <dl className="review-stats">{Object.entries({ both: counts.both, a: counts.onlyA, b: counts.onlyB, neither: counts.neither, unknown: counts.unknown }).map(([k, count]) =>
        <div key={k}><dt>{labels[k as keyof typeof labels]}</dt><dd>{count}</dd></div>)}</dl>
      {hidden && <p role="status">{hidden === 'a' ? counts.onlyA : counts.onlyB} checks lose their only qualifying plan</p>}
      {check && <div className="work-row">
        <input aria-label="Coverage check" type="range" min={0} max={counts.checks.length - 1} value={cursor} onChange={e => pick(Number(e.target.value))} />
        <button type="button" onClick={() => replay(check[0] - 3600000, check[0] + 1)}>{stamp(check[0])} · {labels[check[1]]}</button>
      </div>}
    </> : <p role="status">{counts === null ? na : 'Loading…'}</p>}
  </section>;
}

/** The terms of a saved plan, and two plans side by side. */
export function Plans({ state, profiles, now, replay }: { state: Capacity; profiles: ProfileRecord[]; now: number; replay: PairProps['replay'] }) {
  const [left, choose] = useState(''), [right, compare] = useState('');
  const plans = profiles.flatMap(profile => state.data[profile.id]?.subscriptions?.map(terms => ({ account: profile.label, terms })) ?? []);
  const first = plans.find(p => p.terms.id === left) ?? plans[0], others = plans.filter(p => p.terms.profileId !== first?.terms.profileId), second = others.find(p => p.terms.id === right);
  if (!first) return null;
  const report = state.reports[first.terms.profileId];
  const choice = (label: string, value: string, items: Plan[], change: (id: string) => void) => <select aria-label={label} value={value} onChange={e => change(e.target.value)}>
    {label === 'Compare plan' && <option value="">Compare plan</option>}
    {items.map(p => <option key={p.terms.id} value={p.terms.id}>{title(p)}</option>)}
  </select>;
  return <section className="workbench review" data-workbench="plans">
    <h2 className="sr-only">Plans</h2>
    <div className="work-row">
      {choice('Plan', first.terms.id, plans, choose)}
      {others.length > 0 && choice('Compare plan', second?.terms.id ?? '', others, compare)}
      {report && <label><input type="checkbox" checked={report.renewal} disabled={state.pending}
        onChange={e => void state.change(report.profileId, { kind: 'renewal', enabled: e.target.checked })} /> Renewal reminder</label>}
      {state.error && <span role="alert">{state.error}</span>}
    </div>
    <div className="work-grid"><Terms plan={first} />{second && <Terms plan={second} />}</div>
    {second && <Comparison key={first.terms.id + second.terms.id} first={first} second={second} end={now} replay={replay} />}
  </section>;
}

export function Review({ state, report, now, replay }: { state: Capacity; report: Report; now: number; replay: PairProps['replay'] }) {
  const stamp = useDateFormat().format;
  return <div className="review">
    <div className="work-row"><h3>Last 7 days</h3><button type="button" onClick={() => replay(now - 7 * day, now + 1)}>Replay week</button></div>
    {report.windows.map(w => <section key={keyOf(w)} className="weekly">
      <h4>{labelOf(w)} · {w.reserve === null ? 'No reserve' : `Reserve ${w.reserve}%`}</h4>
      <dl className="review-stats">{Object.entries(w.weekly).map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}</dl>
    </section>)}
    <h3>Alert history</h3>
    {report.events.length === 0 && <p>No recorded alerts</p>}
    {report.events.map(e => <div key={e.id} className="work-row">
      <button type="button" onClick={() => replay(Date.parse(e.observedAt) - day, Date.parse(e.observedAt) + 1)}>
        {stamp(Date.parse(e.observedAt))} · {e.kind} {e.reserve !== null ? e.reserve + '%' : e.deadline}
      </button><span>{e.state}</span>
      {e.state === 'queued' && <button type="button" onClick={() => void state.change(report.profileId, { kind: 'dismiss', id: e.id })}>Dismiss</button>}
    </div>)}
  </div>;
}
