import type { ReactNode } from 'react';
import type { ProfileRecord } from '../contracts';
import type { Capacity } from './use-capacity';

type Detail = { title: ReactNode; label: string; content: ReactNode };

/** The headline toggle still updates all reported profiles, not just the selected one. */
export function ghostControls({ profiles, work, openDetail }: {
  profiles: ProfileRecord[];
  work: Capacity;
  openDetail: (detail: Detail) => void;
}) {
  const reports = profiles.map(p => work.reports[p.id]).filter((r): r is NonNullable<typeof r> => !!r);
  const ghostOn = reports.some(r => r.ghost);
  const toggle = <button type="button" className="ghost-toggle" disabled={!reports.length || work.pending}
    aria-label={ghostOn ? 'Ghost Mode: On' : 'Ghost Mode: Off'} aria-pressed={ghostOn}
    onClick={() => void work.change(reports.map(r => r.profileId), { kind: 'ghost', enabled: !ghostOn })}>
    Ghost Mode
  </button>;
  const legend = <div className="ghost-bar" data-ghost-bar>
    <ul className="ghost-key" aria-label="Ghost Mode key">
      <li><i className="ghost-swatch ghost-swatch-solid" aria-hidden="true" />Left now</li>
      {ghostOn && <li><i className="ghost-swatch ghost-swatch-edge" aria-hidden="true" />Blue edge = difference from usual</li>}
    </ul>
    <button type="button" className="ghost-help" aria-haspopup="dialog" onClick={() => openDetail({
      label: 'About Ghost Mode',
      title: 'Ghost Mode',
      content: <dl className="detail-rows">
        <dt>What it compares</dt><dd>Each live quota window against your own past readings at the same point in a reset cycle.</dd>
        <dt>Blue edges</dt><dd>A filled square with a blue edge is above usual. An empty one with a blue edge is below usual.</dd>
        <dt>When it hides</dt><dd>Hides whenever readings are stale, already due to reset, or fewer than 5 matching cycles exist.</dd>
      </dl>,
    })}>How Ghost Mode works</button>
  </div>;
  return { toggle, legend };
}
