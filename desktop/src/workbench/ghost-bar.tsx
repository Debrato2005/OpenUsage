import type { ReactNode } from 'react';
import type { ProfileRecord } from '../contracts';
import type { Capacity } from './use-capacity';

type Detail = { title: ReactNode; label: string; content: ReactNode };

/** Inline Ghost Mode toggle, visual key, and plain-English explainer for Left -> Squares. */
export function GhostBar({ profiles, work, openDetail }: {
  profiles: ProfileRecord[];
  work: Capacity;
  openDetail: (detail: Detail) => void;
}) {
  const reports = profiles.map(p => work.reports[p.id]).filter((r): r is NonNullable<typeof r> => !!r);
  const ghostOn = reports.some(r => r.ghost);
  const primary = reports[0];
  return <div className="ghost-bar" data-ghost-bar>
    <div className="ghost-bar-group">
      <button type="button" className="ghost-toggle" disabled={!primary || work.pending} aria-pressed={ghostOn}
        onClick={() => primary && void Promise.all(reports.map(r => work.change(r.profileId, { kind: 'ghost', enabled: !ghostOn })))}>
        Ghost Mode: {ghostOn ? 'On' : 'Off'}
      </button>
      <ul className="ghost-key" aria-label="Ghost Mode key">
        <li><i className="ghost-swatch ghost-swatch-solid" aria-hidden="true" />Left now</li>
        {ghostOn && <>
          <li><i className="ghost-swatch ghost-swatch-bracket" aria-hidden="true" />Usual at this point</li>
          <li><i className="ghost-swatch ghost-swatch-ahead" aria-hidden="true" />Above usual</li>
          <li><i className="ghost-swatch ghost-swatch-dashed" aria-hidden="true" />Below usual</li>
        </>}
      </ul>
    </div>
    <button type="button" className="ghost-help" aria-haspopup="dialog" onClick={() => openDetail({
      label: 'About Ghost Mode',
      title: 'Ghost Mode',
      content: <dl className="detail-rows">
        <dt>What it compares</dt><dd>Each live quota window against your own past readings at the same point in a reset cycle.</dd>
        <dt>[ ] Usual bracket</dt><dd>Marks the square where your remaining quota usually sits right now.</dd>
        <dt>Solid vs dashed squares</dt><dd>Solid blue squares show bonus capacity ahead of your usual pace. Dashed blue outlines show capacity you usually still have but already used.</dd>
        <dt>When it hides</dt><dd>Hides whenever readings are stale, already due to reset, or fewer than 5 matching cycles exist.</dd>
      </dl>,
    })}>How Ghost Mode works</button>
  </div>;
}
