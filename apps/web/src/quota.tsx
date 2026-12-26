import { useId, useState } from 'react';
import { Checkbox } from '../../../desktop/src/components/ui/checkbox';
import { providerNames, providerTints } from '../../../desktop/src/local-tools';
import { whole } from '../../../desktop/src/rank/field';
import type { QuotaWindow, Snapshot } from './snapshot';
import { dateTime, windowName } from './time';
import { Weather } from './weather';

const paceParts = { state: 'Pace state', even: 'Even-pace mark', projection: 'Projection' };
type PacePart = keyof typeof paceParts;
const paceNames = { fast_burn: 'Fast burn', on_pace: 'On pace', idle: 'Idle' };
const preference = (part: PacePart) => `openusage-pace-${part}`;

// Each part has its own key, so another tab or an older page cannot turn a second part back on.
function usePace() {
  const [shown, show] = useState(() => {
    const read = (part: PacePart) => { try { return localStorage.getItem(preference(part)) !== 'off'; } catch { return true; } };
    return { state: read('state'), even: read('even'), projection: read('projection') };
  });
  const change = (part: PacePart, on: boolean) => {
    show({ ...shown, [part]: on });
    try { localStorage.setItem(preference(part), on ? 'on' : 'off'); } catch { /* Blocked storage keeps the choice for this visit. */ }
  };
  return [shown, change] as const;
}

const percent = (points: number) => Math.round(points / 100);
const isDue = (window: QuotaWindow, now: number) => window.pendingReset !== null && Date.parse(window.pendingReset) <= now;

function Quota({ window, zone, stale, now, shown }: {
  window: QuotaWindow; zone: string; stale: boolean; now: number; shown: Record<PacePart, boolean>;
}) {
  const left = 100 - window.used;
  const due = isDue(window, now);
  const pace = stale || due || window.pace === null || window.pace.state === 'not_available' ? null : window.pace;
  const even = shown.even && pace?.even != null ? 100 - percent(pace.even) : null;
  const words = [
    !stale && !due && shown.state && <b key="state" data-pace={pace?.state}>{pace && pace.state !== 'not_available' ? paceNames[pace.state] : 'Pace Not available'}</b>,
    even !== null && <span key="even">even {even}%</span>,
    shown.projection && pace?.projected != null && <span key="projection">{percent(pace.projected)}% projected</span>,
  ].filter(Boolean);
  return <div className="quota-reading" data-low={left <= 10 || undefined} data-old={stale || due || undefined}>
    <div><b>{windowName(window.minutes)}</b><small>{due ? `Due ${dateTime(window.pendingReset, zone)}`
      : window.reset === null ? 'Reset unavailable' : `Resets ${dateTime(window.reset, zone)}`}</small></div>
    <div className="quota-value"><strong>{left}%</strong><small data-mark={due || undefined}>{due ? 'Reset due' : 'left'}</small></div>
    <svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">
      <rect width="100" height="4" />
      <rect className="progress" width={left} height="4" />
      <path className="gaps" d="M0 2H100" strokeDasharray="0.6 1.9" strokeWidth="4" />
      {even !== null && <path className="even" d={`M${Math.max(0, Math.min(100, even))} 0V4`} vectorEffect="non-scaling-stroke" />}
    </svg>
    {words.length > 0 && <p className="pace">{words}</p>}
  </div>;
}

function planAmount(amount: string, scale: number) {
  const padded = amount.padStart(scale + 1, '0');
  return scale === 0 ? whole(padded) : `${whole(padded.slice(0, -scale))}.${padded.slice(-scale)}`;
}

export function Accounts({ snapshot, now, offline }: { snapshot: Snapshot; now: number; offline: boolean }) {
  const active = snapshot.profiles.filter(profile => !profile.archived);
  const [shown, change] = usePace();
  const [weather, open] = useState(false);
  const panel = useId();
  return <>
    <header className="page-head"><h1>Accounts</h1>
      <button type="button" className="key" aria-expanded={weather} aria-controls={weather ? panel : undefined} onClick={() => open(!weather)}>Weather</button></header>
    {weather && <Weather id={panel} profiles={active} />}
    {!active.length ? <p className="panel-state">No synced accounts</p> : <>
      <div className="accounts-grid">
        {active.map((profile, index) => {
          const quota = profile.quota;
          const stale = offline || profile.state !== 'connected' || (quota !== null
            && (now - Date.parse(quota.observed) >= 600_000 || Date.parse(quota.observed) > now));
          const plans = profile.subscriptions.filter(plan => !plan.archived);
          const provider = providerNames[profile.provider];
          return <section className="plate rack account" key={profile.id} data-tint={providerTints[profile.provider]}>
            <header><i className="lamp" data-off={profile.state !== 'connected' || undefined} aria-hidden="true" />
              <h2>{profile.alias ?? `${provider} ${index + 1}`}</h2>
              <span>{profile.alias !== null && `${provider} · `}{profile.state.replaceAll('_', ' ')}</span>
              {stale && !!quota?.windows.length && <strong>Stale</strong>}</header>
            {quota?.windows.map((window, index) => <Quota key={index} window={window} zone={snapshot.zone} shown={shown} now={now} stale={stale} />)}
            {!quota?.windows.length && <p className="muted">Quota unavailable</p>}
            {quota && <details><summary>Reading details</summary><dl className="details-list">
              <div><dt>Source</dt><dd>{quota.method}</dd></div>
              <div><dt>Scope</dt><dd>{quota.scope.replaceAll('_', ' ')}</dd></div>
              <div><dt>Observed</dt><dd>{dateTime(quota.observed, snapshot.zone)}</dd></div>
              {quota.windows.map((window, index) => <div key={index}><dt>{windowName(window.minutes)} reset</dt>
                <dd>{window.resetState?.replaceAll('_', ' ') ?? 'Not available'}</dd></div>)}
            </dl></details>}
            {plans.length > 0 && <details><summary>Subscriptions</summary><dl className="details-list">
              {plans.map((plan, index) => <div key={index}><dt>{plan.amount === null ? 'Price not available'
                : `${plan.currency} ${planAmount(plan.amount, plan.scale)}`}</dt>
                <dd>{[plan.cadence && `${plan.interval ?? ''} ${plan.cadence}`.trim(), plan.renewal && `renews ${plan.renewal}`,
                  `confirmed ${dateTime(plan.observed, snapshot.zone)}`].filter(Boolean).join(', ')}</dd></div>)}
            </dl></details>}
          </section>;
        })}
      </div>
      <fieldset className="plate rack pace-parts"><legend>Pace</legend>
        {(Object.keys(paceParts) as PacePart[]).map(part => <label key={part} className="toggle-line">
          <Checkbox checked={shown[part]} onCheckedChange={on => change(part, on)} />{paceParts[part]}</label>)}
      </fieldset>
    </>}
  </>;
}
