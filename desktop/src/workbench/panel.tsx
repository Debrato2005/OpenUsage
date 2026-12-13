import { useState } from 'react';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota } from '../contracts';
import { Planner } from './planner';
import { Replay } from './replay';
import { Review } from './review';
import type { Capacity } from './use-capacity';
import './workbench.css';

export function Workbench({ state, profiles, quotas, option, now, change, usage, inspect, pin }: {
  state: Capacity; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>;
  option: string; now: number; change: (mode: string) => void; usage: LocalUsageView | null; inspect: (date: string) => void; pin: string | null;
}) {
  const [picked, choose] = useState('');
  const profile = profiles.find(p => p.id === picked) ?? profiles.find(p => pin?.includes(p.id)) ?? profiles[0];
  if (!profile) return null;
  const id = profile.id;
  const report = state.reports[id], quota = quotas[id] ?? null;
  const replay = (from: number, to: number) => { state.select({ from, to }); change('history'); };
  return <section className="workbench" data-workbench={option}>
    <div className="work-row work-account">
      <select aria-label="Workbench account" value={id} onChange={e => { choose(e.target.value); state.select(null); }}>
        {profiles.map(p => <option value={p.id} key={p.id}>{p.label}</option>)}
      </select>
      {state.error && <span role="alert">{state.error}</span>}
    </div>
    {!report ? <p role="status">{state.data[id] === undefined ? 'Loading…' : 'History unavailable'}</p>
      : option === 'planner' || option === 'plan' ? <Planner key={id} report={report} state={state} now={now} quota={quota} />
      : option === 'replay' ? <Replay key={id + report.bindingId} report={report} state={state} now={now} quota={quota} usage={usage} inspect={inspect} />
      : option === 'history' ? <div className="work-history">
          <Replay key={id + report.bindingId} report={report} state={state} now={now} quota={quota} usage={usage} inspect={inspect} />
          <Review key={id} report={report} state={state} now={now} profiles={profiles} replay={replay} />
        </div>
      : <Review key={id} report={report} state={state} now={now} profiles={profiles} replay={replay} />}
  </section>;
}
