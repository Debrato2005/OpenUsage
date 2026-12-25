import { useEffect, useState, type ReactNode } from 'react';
import type { AccountAction } from './account-actions';
import { Button } from './components/ui/button';
import { invoke, type LocalLogTool, type LocalLogsView, type MonitoringStatus, type ProfileMonitoringStatus, type ProfileRecord, type SavedProfileQuota } from './contracts';
import { DetailPanel } from './detail-panel';
import { localLogToolNames, providerNames } from './local-tools';
import { useDateFormat } from './time-display';

export type Fault = { id: string; title: ReactNode; detail: string; action: string; working?: boolean; run: () => void; /** The account of the error, for its details. */ account?: ProfileRecord };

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
    return [{ id: `account:${profile.id}`, title: <><bdi>{profile.label}</bdi> {text}</>, detail: providerNames[profile.provider ?? 'codex'], action, run: () => act({ kind, profileId: profile.id }), account: profile }];
  });
}

export function scanFault(failed: LocalLogTool[] | null, scan: { running: boolean; start: () => void }): Fault[] {
  if (!failed) return [];
  const names = failed.map(tool => localLogToolNames[tool]);
  const text = names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(' and ') || 'Some';
  return [{ id: 'scan', title: `${text} logs could not be read`, detail: 'Saved totals stay', action: scan.running ? 'Scanning…' : 'Scan again', working: scan.running, run: scan.start }];
}

/** Whose reading is missing, and the last one that was good. */
function About({ account, text }: { account: ProfileRecord; text: ReactNode }) {
  const [quota, setQuota] = useState<SavedProfileQuota | null | undefined>(undefined), dates = useDateFormat();
  useEffect(() => { let current = true; void invoke('load_profile_quota', { profileId: account.id }).then(value => { if (current) setQuota(value); }, () => { if (current) setQuota(null); }); return () => { current = false; }; }, [account.id]);
  return <dl className="detail-rows"><dt>Account</dt><dd><bdi>{account.label}</bdi>, {providerNames[account.provider ?? 'codex']}</dd><dt>Error</dt><dd>{text}</dd>
    <dt>Last good reading</dt><dd>{quota === undefined ? 'Loading…' : quota ? <time dateTime={quota.observedAtUtc}>{dates.format(new Date(quota.observedAtUtc))}</time> : 'Not available'}</dd></dl>;
}

/** One bar for the errors that stay until they are fixed. The list holds the rest. */
export function Faults({ faults }: { faults: Fault[] }) {
  const [listed, setListed] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const first = faults[0], about = faults.find(fault => fault.id === shown);
  useEffect(() => { if (!first) setListed(false); }, [first]);
  const act = (fault: Fault) => <Button variant="outline" aria-disabled={fault.working || undefined} onClick={() => { if (fault.working) return; setListed(false); setShown(null); fault.run(); }}>{fault.action}</Button>;
  return <>
    {first && <div className="faults" role="alert" data-faults={faults.length}>
      <i className="lamp" aria-hidden="true" />
      <p><b>{first.title}</b><span>{first.detail}</span></p>
      {faults.length > 1 && <button type="button" className="faults-more" aria-haspopup="dialog" onClick={() => setListed(true)}>{faults.length - 1} more</button>}
      {first.account && <Button variant="outline" aria-haspopup="dialog" onClick={() => setShown(first.id)}>Details</Button>}
      {act(first)}
    </div>}
    <DetailPanel open={!!about?.account} title={about?.title} label="Error details" onClose={() => setShown(null)}>
      {about?.account && <><About account={about.account} text={about.title} /><div className="fault-act">{act(about)}</div></>}
    </DetailPanel>
    <DetailPanel open={listed && !!first} title={`${faults.length} ${faults.length === 1 ? 'error' : 'errors'}`} label="Errors" onClose={() => setListed(false)}>
      <ul className="fault-list" role="list">{faults.map(fault => <li key={fault.id}><i className="lamp" aria-hidden="true" /><p><b>{fault.title}</b><span>{fault.detail}</span></p>{act(fault)}</li>)}</ul>
    </DetailPanel>
  </>;
}
