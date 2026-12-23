import { useState } from 'react';
import type { SavedProfileQuota } from '../contracts';
import { ReadingEvidenceDetails } from '../reading-evidence';
import type { Prediction, Report, Sample, WindowReport } from './contract';
import { useDateFormat } from '../time-display';
import { signed } from './use-capacity';

export function Evidence({ sample, quota }: { sample: Sample; quota: SavedProfileQuota }) {
  const stamp = useDateFormat().format;
  return <dl className="detail-rows">
    <dt>Remaining</dt><dd>{sample.remaining}%</dd>
    <dt>Observation</dt><dd>{stamp(sample.at)}</dd>
    <dt>Scheduled reset</dt><dd>{sample.reset === null ? 'Not available' : stamp(sample.reset)}</dd>
    <dt>Reset confirmed</dt><dd>{sample.confirmedReset ? 'Yes' : 'No'}</dd>
    <ReadingEvidenceDetails method="quota" reading={{ ...quota, collectionRunId: sample.run, observedAtUtc: new Date(sample.at).toISOString() }} />
  </dl>;
}

/** The window report for this saved, fresh reading, or null. */
function matching(report: Report | undefined, quota: SavedProfileQuota, limit: string, role: 'primary' | 'secondary', minutes: number | null, requireAvailable = true) {
  if (!report || report.profileId !== quota.profileId || report.bindingId !== quota.bindingId ||
    report.runId !== quota.collectionRunId || quota.freshness !== 'fresh' || quota.monitoring === 'paused') return null;
  const actual = quota.limits.find(l => l.limitId === limit)?.[role];
  if (!actual || actual.windowDurationMins !== minutes) return null;
  const item = report.windows.find(r => r.window.limitId === limit && r.window.role === role && r.window.minutes === minutes);
  if (!item || (requireAvailable && !item.available) || !item.current || item.current.remaining !== actual.derivedRemainingPercent) return null;
  return { item, actual };
}

export function comparisonFor(report: Report | undefined, quota: SavedProfileQuota, limit: string, role: 'primary' | 'secondary', minutes: number | null) {
  const found = report?.ghost ? matching(report, quota, limit, role, minutes) : null;
  const ghost = found?.item.ghost;
  if (!found || ghost?.usualTwice == null || ghost.differenceTwice !== found.actual.derivedRemainingPercent * 2 - ghost.usualTwice) return null;
  return { usual: ghost.usualTwice / 2, difference: ghost.differenceTwice / 2, unusual: ghost.unusual, content: <Comparison item={found.item} quota={quota} /> };
}

/** Predicted usage for exactly this saved, fresh reading (SC-041, SC-056). */
export function predictionFor(report: Report | undefined, quota: SavedProfileQuota, limit: string, role: 'primary' | 'secondary', minutes: number | null): Prediction | null {
  const found = matching(report, quota, limit, role, minutes, false);
  const p = found?.item.prediction ?? null;
  const reset = found?.actual.resetsAtUnix;
  // A run-out time is never after the reset the provider reported.
  if (!p || p.kind === 'lasts' || reset == null) return p;
  return (p.kind === 'pace' ? p.at : p.low) < reset * 1000 ? p : null;
}

function Comparison({ item, quota }: { item: WindowReport; quota: SavedProfileQuota }) {
  const stamp = useDateFormat().format;
  const [selected, pick] = useState<Sample | null>(null);
  const g = item.ghost;
  if (!g || g.usualTwice === null || g.differenceTwice === null || !item.current) return null;
  return <div className="ghost-detail">
    <dl className="detail-rows">
      <dt>Remaining</dt><dd>{item.current.remaining}%</dd>
      <dt>Usual</dt><dd>{g.usualTwice / 2}%</dd>
      <dt>Difference</dt><dd>{signed(g.differenceTwice / 2)} percentage points</dd>
      <dt>Matched windows</dt><dd>{g.matches.length}</dd>
      {g.unusual && <><dt>Unusual</dt><dd>{g.unusual === 'below' ? 'Less left' : 'More left'} than in 9 of 10 matched windows, two readings in a row</dd></>}
      <dt>Ghost Mode</dt><dd>Median remaining at this point in earlier windows, within five minutes of the same time to reset.</dd>
      <dt>Position</dt><dd>{Math.round(((item.current.reset ?? item.current.at) - item.current.at) / 60000)} min before reset</dd>
      <dt>Unstable or incomplete</dt><dd>{g.unstable}</dd>
      <dt>No nearby observation</dt><dd>{g.noSample}</dd>
    </dl>
    {g.matches.map(m => <button type="button" key={m.run} aria-pressed={m.run === selected?.run} onClick={() => pick(m)}>
      <time>{stamp(m.at)}</time><b>{m.remaining}%</b></button>)}
    {selected && <Evidence sample={selected} quota={quota} />}
  </div>;
}
