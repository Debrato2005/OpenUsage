import { useState } from 'react';
import type { SavedProfileQuota } from '../contracts';
import { ReadingEvidenceDetails } from '../reading-evidence';
import type { Report, Sample, WindowReport } from './contract';
import { signed, stamp } from './use-capacity';

export function Evidence({ sample, quota }: { sample: Sample; quota: SavedProfileQuota }) {
  return <dl className="detail-rows">
    <dt>Remaining</dt><dd>{sample.remaining}%</dd>
    <dt>Observation</dt><dd>{stamp(sample.at)}</dd>
    <dt>Scheduled reset</dt><dd>{sample.reset === null ? 'Not available' : stamp(sample.reset)}</dd>
    <dt>Reset confirmed</dt><dd>{sample.confirmedReset ? 'Yes' : 'No'}</dd>
    <ReadingEvidenceDetails method="quota" reading={{ ...quota, collectionRunId: sample.run, observedAtUtc: new Date(sample.at).toISOString() }} />
  </dl>;
}

export function comparisonFor(report: Report | undefined, quota: SavedProfileQuota, limit: string, role: 'primary' | 'secondary', minutes: number | null) {
  const item = report?.windows.find(r => r.window.limitId === limit && r.window.role === role && r.window.minutes === minutes);
  const ghost = item?.ghost;
  if (!item?.available || !item.current || ghost?.usualTwice == null || ghost.differenceTwice == null) return null;
  return { usual: ghost.usualTwice / 2, difference: ghost.differenceTwice / 2, content: <Comparison item={item} quota={quota} /> };
}

function Comparison({ item, quota }: { item: WindowReport; quota: SavedProfileQuota }) {
  const [selected, pick] = useState<Sample | null>(null);
  const g = item.ghost;
  if (!g || g.usualTwice === null || g.differenceTwice === null || !item.current) return null;
  return <div className="ghost-detail">
    <dl className="detail-rows">
      <dt>Remaining</dt><dd>{item.current.remaining}%</dd>
      <dt>Usual</dt><dd>{g.usualTwice / 2}%</dd>
      <dt>Difference</dt><dd>{signed(g.differenceTwice / 2)} percentage points</dd>
      <dt>Matched windows</dt><dd>{g.matches.length}</dd>
      <dt>Position</dt><dd>{Math.round(((item.current.reset ?? item.current.at) - item.current.at) / 60000)} min before reset</dd>
      <dt>Unstable or incomplete</dt><dd>{g.unstable}</dd>
      <dt>No nearby observation</dt><dd>{g.noSample}</dd>
    </dl>
    {g.matches.map(m => <button type="button" key={m.run} aria-pressed={m.run === selected?.run} onClick={() => pick(m)}>
      <time>{stamp(m.at)}</time><b>{m.remaining}%</b></button>)}
    {selected && <Evidence sample={selected} quota={quota} />}
  </div>;
}
