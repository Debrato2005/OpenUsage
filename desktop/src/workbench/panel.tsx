import type { LocalUsageView, ProfileRecord, SavedProfileQuota } from '../contracts';
import { Planner } from './planner';
import { Replay } from './replay';
import { Review } from './review';
import type { Capacity } from './use-capacity';
import './workbench.css';

export function Workbench({ state, profiles, quotas, option, now, change, usage, inspect, selected, choose }: {
  state: Capacity; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>;
  option: string; now: number; change: (mode: string) => void; usage: LocalUsageView | null; inspect: (date: string) => void; selected: string | undefined; choose: (id: string) => void;
}) {
  const profile = profiles.find(p => p.id === selected) ?? profiles[0];
  if (!profile) return null;
  const id = profile.id;
  const report = state.reports[id], quota = quotas[id] ?? null;
  const replay = (from: number, to: number) => { state.select({ from, to }); change('replay'); };
  return <section className="workbench" data-workbench={option}>
    <div className="work-row work-account">
      <select aria-label="Workbench account" value={id} onChange={e => choose(e.target.value)}>
        {profiles.map(p => <option value={p.id} key={p.id}>{p.label}</option>)}
      </select>
      {state.error && <span role="alert">{state.error}</span>}
    </div>
    {option === 'replay' && (report || quota && state.data[id] !== null) ? <Replay
      key={id + ':' + quota?.bindingId + ':' + JSON.stringify(state.block)} report={report}
      state={state} now={now} quota={quota} usage={usage} inspect={inspect} />
      : !report ? <p role="status">{state.data[id] === undefined ? 'Loading…' : 'History unavailable'}</p>
      : option === 'planner' ? <Planner key={id} report={report} state={state} now={now} quota={quota} />
      : <Review key={id} report={report} state={state} now={now} profiles={profiles} replay={replay} />}
  </section>;
}
