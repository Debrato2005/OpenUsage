import { useState } from 'react';
import type { AccountAction } from '../account-actions';
import { connectionLabel } from '../accounts/accounts';
import { planNames, useAccountReadings } from '../accounts/readings';
import { quotaLimitWindows, remainingLevel } from '../accounts/runway';
import { Button } from '../components/ui/button';
import { Leds, Plate } from '../machine/parts';
import type { ProfileRecord, SavedQuotaWindow } from '../contracts';
import { Subscriptions } from '../subscriptions';
import { DisplayTime } from '../time-display';
import './accounts.css';

type Props = {
  profiles: ProfileRecord[]; active: boolean; revision: number; profileRevision: number;
  busy: boolean; setBusy: (value: boolean) => void;
  onAccount: (action: AccountAction) => void; onManage: () => void;
};

function duration(window: SavedQuotaWindow) {
  const minutes = window.windowDurationMins;
  if (!minutes) return window.label;
  const [count, word] = minutes % 1440 === 0 ? [minutes / 1440, 'day']
    : minutes % 60 === 0 ? [minutes / 60, 'hour'] : [minutes, 'minute'];
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function QuotaMeter({ window }: { window: SavedQuotaWindow }) {
  const value = window.derivedRemainingPercent;
  return <span className="settings-quota-meter" data-level={remainingLevel(value)}>
    <span title={window.label}>{duration(window)}</span>
    <Leds share={value / 100} />
    <strong>{value}%</strong>
  </span>;
}

export function AccountSettings({ profiles, active, revision, profileRevision, busy, setBusy, onAccount, onManage }: Props) {
  const visible = profiles.filter(profile => !profile.archived);
  const connected = visible.filter(profile => profile.connectionState === 'connected');
  const { readings, plans } = useAccountReadings(connected.map(p => p.id).join(','), revision, 0, active, null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const highlight = (id: string) => ({
    'data-related': (pointed ?? focused) === id || undefined,
    onPointerEnter: () => setPointed(id), onPointerLeave: () => setPointed(null),
  });
  const rows = visible.map(profile => {
    const reading = readings[profile.id], report = plans[profile.id];
    const quota = profile.connectionState === 'connected' && !reading?.loading && !reading?.quotaFailed ? reading?.quota : null;
    const planId = quota && report?.bindingId === quota.bindingId ? report.plan : null;
    const plan = planId && Object.hasOwn(planNames, planId) ? planNames[planId] : planId;
    const unavailable = profile.connectionState === 'connected' && reading && !reading.loading && !quota;
    const { primary, secondary } = quotaLimitWindows(quota);
    const windows = [primary, secondary].filter((w): w is SavedQuotaWindow => w !== null);
    const detail = unavailable ? reading.quotaFailed ? 'Quota unavailable' : 'No saved quota' : plan;
    return { profile, quota, detail, windows };
  });
  const meters = rows.filter(row => row.windows.length > 0);
  const low = meters.filter(row => row.quota?.freshness === 'fresh' && row.windows.some(w => remainingLevel(w.derivedRemainingPercent) === 'low')).length;

  return <>
    <Plate title={visible.length ? `${connected.length} connected${low > 0 ? `, ${low} low` : ''}` : 'No active accounts'}>
      <div className="settings-account-list">
        <ul>
        {rows.map(({ profile, detail, quota }) => {
          const linked = profile.connectionState === 'connected';
          const action = linked ? 'View usage' : 'Review';
          return <li key={profile.id} {...highlight(profile.id)}>
            <div><strong>{profile.label}</strong>
              <span>{connectionLabel(profile)}{detail && ` · ${detail}`}</span>
              {quota && quota.freshness !== 'fresh' && <span>Last saved <DisplayTime value={quota.observedAtUtc} /></span>}
            </div>
            <Button variant="outline" disabled={busy} aria-label={`${action} for ${profile.label}`}
              onFocus={() => setFocused(profile.id)} onBlur={() => setFocused(null)}
              onClick={() => onAccount({ kind: linked ? 'usage' : 'manage', profileId: profile.id })}>{action}</Button>
          </li>;
        })}
      </ul>
      </div>
      <div className="plate-keys"><Button variant="outline" data-account-manager-open disabled={busy} onClick={onManage}>Manage accounts</Button></div>
    </Plate>
    {meters.length > 0 && <figure className="settings-quotas plate rack">
      <figcaption>Saved quota left</figcaption>
      {meters.map(({ profile, windows }) => <div key={profile.id} {...highlight(profile.id)}>
        <b>{profile.label}</b>
        {windows.map((window, i) => <QuotaMeter key={i} window={window} />)}
      </div>)}
    </figure>}
    <Subscriptions profiles={profiles} revision={String(profileRevision)} busy={busy} setBusy={setBusy} />
  </>;
}
