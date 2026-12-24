import { useEffect, useState, type ReactNode } from 'react';
import type { AccountAction } from './account-actions';
import { Button } from './components/ui/button';
import { invoke, type LocalLogTool, type LocalLogsView, type MonitoringStatus, type ProfileMonitoringStatus, type ProfileRecord } from './contracts';
import { DetailPanel } from './detail-panel';
import { localLogToolNames, providerNames } from './local-tools';

export type Fault = { id: string; title: ReactNode; detail: string; action: string; working?: boolean; run: () => void };

/** The tools that the last finished scan could not read. A scan that still runs changes nothing. */
export function useFailedScan(logs: LocalLogsView | null): LocalLogTool[] | null {
  const [failed, setFailed] = useState<LocalLogTool[] | null>(null);
  const state = logs?.scan.state, named = logs?.scan.failedTools?.join();
  useEffect(() => {
    if (!state || state === 'running') return;
    if (state !== 'failed') { setFailed(null); return; }
    if (named !== undefined) { setFailed(named ? named.split(',') as LocalLogTool[] : []); return; }
    let current = true;
    void invoke('load_local_log_tool_status').then(value => { if (current) setFailed(value.failedTools); }, () => { if (current) setFailed([]); });
    return () => { current = false; };
  }, [state, named, logs?.scan.lastScanAtUtc]);
  return failed;
}

const reasons: Partial<Record<NonNullable<ProfileMonitoringStatus['issue']>, [string, string, 'signin' | 'refresh' | 'manage']>> = {
  sign_in_required: ['needs a new sign-in', 'Sign in', 'signin'],
  account_changed: ['has a different sign-in now', 'Review', 'manage'],
  source_changed: ['needs a check, because Codex changed', 'Review', 'manage'],
  profile_unavailable: ['is not available', 'Review', 'manage'],
  storage_unavailable: ['could not save its readings', 'Review', 'manage'],
  provider_error: ['could not be read', 'Try again', 'refresh'],
};

export function accountFaults(profiles: ProfileRecord[], monitoring: MonitoringStatus | null, signedOutHere: ReadonlySet<string>, act: (action: AccountAction) => void): Fault[] {
  return profiles.filter(profile => !profile.archived).flatMap(profile => {
    const status = monitoring?.profiles.find(item => item.profileId === profile.id);
    const reason = status?.issue && reasons[status.issue];
    if (!reason) return [];
    // An account that was never signed in, or that the user signed out here, has no error.
    if (status.issue === 'sign_in_required' && profile.connectionState !== 'connected' && (status.state !== 'paused' || signedOutHere.has(profile.id))) return [];
    const [text, action, kind] = reason;
    return [{ id: `account:${profile.id}`, title: <><bdi>{profile.label}</bdi> {text}</>, detail: providerNames[profile.provider ?? 'codex'], action, run: () => act({ kind, profileId: profile.id }) }];
  });
}

export function scanFault(failed: LocalLogTool[] | null, scan: { running: boolean; start: () => void }): Fault[] {
  if (!failed) return [];
  const names = failed.map(tool => localLogToolNames[tool]);
  const text = names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(' and ') || 'Some';
  return [{ id: 'scan', title: `${text} logs could not be read`, detail: 'Saved totals stay', action: scan.running ? 'Scanning…' : 'Scan again', working: scan.running, run: scan.start }];
}

/** One bar for the errors that stay until they are fixed. The list holds the rest. */
export function Faults({ faults }: { faults: Fault[] }) {
  const [listed, setListed] = useState(false);
  const first = faults[0];
  useEffect(() => { if (!first) setListed(false); }, [first]);
  const act = (fault: Fault) => <Button variant="outline" aria-disabled={fault.working || undefined} onClick={() => { if (fault.working) return; setListed(false); fault.run(); }}>{fault.action}</Button>;
  return <>
    {first && <div className="faults" role="alert" data-faults={faults.length}>
      <i className="lamp" aria-hidden="true" />
      <p><b>{first.title}</b><span>{first.detail}</span></p>
      {faults.length > 1 && <button type="button" className="faults-more" aria-haspopup="dialog" onClick={() => setListed(true)}>{faults.length - 1} more</button>}
      {act(first)}
    </div>}
    <DetailPanel open={listed && !!first} title={`${faults.length} ${faults.length === 1 ? 'error' : 'errors'}`} label="Errors" onClose={() => setListed(false)}>
      <ul className="fault-list" role="list">{faults.map(fault => <li key={fault.id}><i className="lamp" aria-hidden="true" /><p><b>{fault.title}</b><span>{fault.detail}</span></p>{act(fault)}</li>)}</ul>
    </DetailPanel>
  </>;
}
