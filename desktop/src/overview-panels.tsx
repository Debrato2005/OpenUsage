import { useContext } from 'react';
import type { LocalLogTool, LocalUsageView } from './contracts';
import { Monthly } from './report/monthly';
import { YearHeatmap } from './report/year-heatmap';
import { Tall } from './viz';

// The pictures of Overview that open after the first one.
export { AccountDonut } from './account-donut';
export { Ledger } from './ledger/ledger';
export { QuotaCompare } from './quota-compare';
export { DayClock } from './report/day-clock';
export { QuotaLines, ResetTrack } from './report/limit-charts';
export { ModelRiver } from './report/model-river';
export { Rhythm } from './report/rhythm';
export { Sunburst } from './report/session-field';
export { TokenTypes } from './report/token-types';
export { SubscriptionEditor } from './subscriptions';
export { Workbench } from './workbench/panel';
export { Plans } from './workbench/review';

export function YearAndMonths({ active, tool, priced }: { active: boolean; tool: LocalLogTool | null; priced?: LocalUsageView | null | undefined }) {
  const tall = useContext(Tall);
  return <div className="stage-stack"><YearHeatmap active={active} tool={tool} priced={priced} /><Tall.Provider value={tall === null ? null : tall - 300}><Monthly active={active} tool={tool} priced={priced} /></Tall.Provider></div>;
}
