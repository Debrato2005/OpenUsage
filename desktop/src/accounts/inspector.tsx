import { useRef } from 'react';
import { AccountSignout } from '../account-signout';
import { ProfileActivity } from '../activity';
import { ActivityHistory } from '../activity-history';
import { Button } from '../components/ui/button';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '../components/ui/collapsible';
import { Field, FieldLabel } from '../components/ui/field';
import { Input } from '../components/ui/input';
import type {
  ProfileHistoryChoice,
  ProfileMonitoringStatus,
  ProfileReadingReference,
  ProfileRecord,
  ProfileView,
  ProviderExecutableApproval,
  QuotaHistoryEntry,
  SavedProfileActivity,
  SavedProfileQuota,
} from '../contracts';
import { CloseIcon } from '../icons';
import { ProfileMonitoringControls, type MonitoringAction } from '../monitoring';
import { ProfileRemoval } from '../profile-removal';
import { ProfileProviderCheck } from '../provider';
import { SavedProfileQuota as SavedQuotaView } from '../quota';
import { QuotaHistory } from '../quota-history';
import { providerNames } from '../local-tools';
import { presentation } from '../presentation';
import { accountAlias } from '../surface-contract';
import { Mark } from '../detail-panel';
import { DisplayTime } from '../time-display';
import { connectionLabel, InspectorFacts, isOffline, needsSignIn as signInNeeded, profileProvider } from './accounts';
import { CliProviderPanel } from './provider-panel';
import { AccountViews } from './views';

export type InspectorFailure = { message: string; target: 'load' | 'create' | 'rename' | 'row'; id: string | null; invalidLabel: boolean };
export type InspectorFocusTarget = 'create' | 'rename' | 'error' | { id: string; action: 'options' | 'rename' | 'restore' };
export type QuotaSnapshot = { value: SavedProfileQuota | null; loading: boolean; error: boolean };
export type ActivitySnapshot = { value: SavedProfileActivity | null; loading: boolean; error: boolean };

export type InspectorProps = {
  profile: ProfileRecord;
  /** Every account that is not archived. */
  activeProfiles: ProfileRecord[];
  nowSec: number;
  selected: boolean;
  active: boolean;
  readingRevision: number;
  monitoringRevision: string | undefined;
  busy: boolean;
  loading: boolean;
  setBusy: (busy: boolean) => void;
  providerApproval: ProviderExecutableApproval | null;
  providerRevision: number;
  reconnectRequested: boolean;
  onReconnectRequested: (profileId: string) => void;
  monitoringStatus: ProfileMonitoringStatus | null;
  monitoringUnavailable: boolean;
  onMonitoringAction: MonitoringAction;
  editing: { id: string; label: string } | null;
  setEditing: (next: { id: string; label: string } | null) => void;
  onRenameSubmit: () => void;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  managed: boolean;
  onManagedChange: (open: boolean) => void;
  failure: InspectorFailure | null;
  onClearFailure: () => void;
  onSetFocusTarget: (target: InspectorFocusTarget | null) => void;
  renderError: () => React.ReactNode;
  onConnectAccount?: (() => void) | undefined;
  connectionPreparing: boolean;
  connectionError: string | null;
  providerWorking: boolean;
  onRetryConnection?: (() => void) | undefined;
  onOpenSettings?: ((pane: 'connection' | 'notifications' | 'accounts') => void) | undefined;
  onStartProfileChange: (profileId: string) => void;
  onRemovalFinished: (profile: ProfileRecord, next: ProfileView, history: ProfileHistoryChoice, known?: boolean) => void;
  onRestoreProfile: (profile: ProfileRecord) => void;
  onSignedOut: (profileId: string, next: ProfileView) => void;
  onRefreshConnection: (profileId: string) => Promise<void>;
  onRefreshState: (profileId: string, working: boolean, waitSeconds: number) => void;
  onOperationOutcome: (profileId: string, outcome: 'saved' | 'failed') => void;
  onQuotaSnapshot: (profileId: string, snapshot: QuotaSnapshot) => void;
  onActivitySnapshot: (profileId: string, snapshot: ActivitySnapshot) => void;
  quotaSnapshot: QuotaSnapshot | undefined;
  activitySnapshot: ActivitySnapshot | undefined;
  historyEntries: QuotaHistoryEntry[] | undefined;
  onHistoryEntries: (profileId: string, entries: QuotaHistoryEntry[]) => void;
  onStartSignInFallback: (profileId: string) => void;
  onRefreshFallback: (profile: ProfileRecord) => void;
  onCloseNarrowInspector: () => void;
  onViewUsage: (profileId: string) => void;
  onSignedOutRecheck: (next: ProfileView) => void;
  onCliQuotaUpdated?: (profileId: string, quota: SavedProfileQuota | null) => void;
  cliSignInRequest?: number;
  seededQuota?: { value: SavedProfileQuota | null; seq: number } | undefined;
  historyLoading: boolean;
  historyError: boolean;
};

function InspectorManagementActions(props: {
  profile: ProfileRecord; currentRename: boolean; rowError: boolean; nameId: string; busy: boolean; loading: boolean;
  providerApproval: ProviderExecutableApproval | null; selected: boolean; providerWorking: boolean;
  monitoringStatus: ProfileMonitoringStatus | null; editing: InspectorProps['editing']; setEditing: InspectorProps['setEditing'];
  failure: InspectorFailure | null; renameInputRef: InspectorProps['renameInputRef']; setBusy: InspectorProps['setBusy'];
  onRenameSubmit: () => void; onManagedChange: (open: boolean) => void; onClearFailure: () => void;
  onSetFocusTarget: InspectorProps['onSetFocusTarget']; renderError: () => React.ReactNode;
  onStartProfileChange: (profileId: string) => void; onRemovalFinished: InspectorProps['onRemovalFinished'];
  onRestoreProfile: (profile: ProfileRecord) => void; onSignedOut: (profileId: string, next: ProfileView) => void;
  onSignedOutRecheck: (next: ProfileView) => void;
}) {
  const { profile, currentRename, rowError, nameId, busy, loading, providerApproval, selected, providerWorking, monitoringStatus, editing, setEditing, failure, renameInputRef, setBusy, onRenameSubmit, onManagedChange, onClearFailure, onSetFocusTarget, renderError, onStartProfileChange, onRemovalFinished, onRestoreProfile, onSignedOut, onSignedOutRecheck } = props;
  if (currentRename) {
    return <Field className="profile-rename-form" render={<form onSubmit={event => { event.preventDefault(); onRenameSubmit(); }} />}>
      <FieldLabel htmlFor={`profile-label-${profile.id}`}>New profile label</FieldLabel>
      <Input ref={renameInputRef} id={`profile-label-${profile.id}`} name="profile-label" autoComplete="off" maxLength={1024}
        disabled={busy || loading} value={editing!.label} aria-invalid={rowError && !!failure?.invalidLabel} aria-describedby={rowError ? 'profiles-error' : undefined}
        onChange={event => { setEditing({ id: profile.id, label: event.target.value }); onClearFailure(); }} />
      <div className="profile-actions">
        <Button className="primary-button" type="submit" disabled={busy || loading}>Save</Button>
        <Button className="secondary-button" variant="outline" type="button" disabled={busy || loading} onClick={() => {
          setEditing(null); onManagedChange(false); onClearFailure(); onSetFocusTarget({ id: profile.id, action: profile.archived ? 'rename' : 'options' });
        }}>Cancel rename</Button>
      </div>
      {rowError && renderError()}
    </Field>;
  }
  return <div className="profile-actions">
    <Button variant="outline" type="button" data-profile-action="rename" aria-label="Rename profile" aria-describedby={nameId} disabled={busy || loading || presentation() === true && profile.label === accountAlias(profile.id)}
      onClick={() => { onManagedChange(true); setEditing({ id: profile.id, label: profile.label }); onClearFailure(); onSetFocusTarget('rename'); }}>Rename</Button>
    {profile.archived && <Button variant="outline" type="button" data-profile-action="restore" aria-label="Restore profile" aria-describedby={nameId} disabled={busy || loading}
      onClick={() => onRestoreProfile(profile)}>Restore</Button>}
    <ProfileRemoval profile={profile} busy={busy || loading} setBusy={setBusy} onStarted={() => onStartProfileChange(profile.id)}
      onRemoved={(next, history) => onRemovalFinished(profile, next, history)} onRechecked={next => onRemovalFinished(profile, next, 'delete', false)} />
    {profile.connectionState === 'connected' && (profileProvider(profile) !== 'codex' || providerApproval) && selected && <AccountSignout
      key={profile.id} profile={profile} approval={profileProvider(profile) === 'codex' ? providerApproval : null}
      busy={busy || loading || providerWorking || !!monitoringStatus?.readingActive} setBusy={setBusy}
      onStarted={() => onStartProfileChange(profile.id)} onSignedOut={next => onSignedOut(profile.id, next)} onRechecked={onSignedOutRecheck} />}
  </div>;
}

/** The details of the selected account: its pictures, its facts, its controls and its saved readings. */
export function ProfileRuntime(props: InspectorProps) {
  const { profile, selected, active, readingRevision, monitoringRevision, busy, loading, providerApproval, providerRevision, reconnectRequested, onReconnectRequested, monitoringStatus, monitoringUnavailable, onMonitoringAction, editing, managed, onManagedChange, failure, renderError, onConnectAccount, connectionPreparing, connectionError, onRetryConnection, onOpenSettings, onRefreshConnection, onRefreshState, onOperationOutcome, onQuotaSnapshot, onActivitySnapshot, quotaSnapshot, activitySnapshot, historyEntries, onHistoryEntries, onStartSignInFallback, onRefreshFallback, onCloseNarrowInspector, onViewUsage } = props;
  const quotaCallbacks = useRef<{ onSaved: (value: ProfileReadingReference, focus?: boolean) => Promise<void>; onFailed: () => Promise<void> }>({ onSaved: async () => {}, onFailed: async () => {} });
  const activityCallbacks = useRef<{ onSaved: (value: ProfileReadingReference, focus?: boolean) => Promise<void>; onFailed: () => Promise<void> }>({ onSaved: async () => {}, onFailed: async () => {} });

  const provider = profileProvider(profile);
  const isCodex = provider === 'codex';
  const currentRename = editing?.id === profile.id;
  const rowError = failure?.id === profile.id;
  const nameId = `profile-name-${profile.id}`;
  const loginContainerId = `profile-sign-in-${profile.id}`;
  const needsSignIn = signInNeeded(profile), offline = isOffline(profile), quota = quotaSnapshot?.value;

  const managementActions = <InspectorManagementActions {...props} currentRename={currentRename} rowError={rowError} nameId={nameId} />;
  const managementTrigger = <CollapsibleTrigger render={<Button variant="ghost" className="text-button row-disclosure" />}
    type="button" data-profile-action="options" aria-describedby={nameId} disabled={busy || loading || currentRename}>Manage profile</CollapsibleTrigger>;

  return <li id={`managed-profile-${profile.id}`} className="inspector-profile" data-profile-id={profile.id} hidden={!selected} inert={!selected}>
    <header className="inspector-head">
      <div className="inspector-head-top">
        <Button type="button" variant="outline" className="inspector-back" data-inspector-close aria-label="Back to accounts" title="Back" onClick={onCloseNarrowInspector}><CloseIcon /></Button>
        <h2><bdi id={nameId} className="profile-label">{profile.label}</bdi></h2>
        <span className="inspector-head-meta">
          {offline ? <><Mark>Offline</Mark>{quota && <Mark>Stale</Mark>}</> : <span className="profile-connection-state">{connectionLabel(profile)}</span>}
          <span>{providerNames[provider]}{profile.environment !== 'native' && ', WSL profile'}</span>
        </span>
      </div>
      {monitoringStatus?.intervalSeconds && monitoringStatus.state === 'running' && <span className="accounts-muted">Collection interval · {monitoringStatus.intervalSeconds / 60} min</span>}
      {offline && <div className="inspector-fault">
        <i className="lamp" aria-hidden="true" />
        <div><b>This account is offline</b><p>{quota ? <>Read <DisplayTime value={quota.observedAtUtc} /></> : 'No saved reading'}</p></div>
        <Button type="button" variant="outline" data-profile-retry={profile.id} disabled={busy || loading || props.providerWorking} onClick={() => onRefreshFallback(profile)}>{props.providerWorking ? 'Trying…' : 'Try again'}</Button>
      </div>}
      {isCodex && connectionPreparing && <p role="status" className="accounts-muted">Preparing OpenAI sign-in…</p>}
      {isCodex && connectionError && <div role="alert" data-accounts-connection-error className="accounts-banners">
        <p>{connectionError}</p>
        <div className="profile-actions">
          {onRetryConnection && <Button type="button" variant="outline" disabled={busy} onClick={onRetryConnection}>Retry connection</Button>}
          {onOpenSettings && <Button type="button" variant="ghost" onClick={() => onOpenSettings('connection')}>Connection details</Button>}
        </div>
      </div>}
      {isCodex && !profile.archived && <div id={loginContainerId} className="account-sign-in accounts-signin-slot" aria-label={`Sign-in for ${profile.label}`} />}
    </header>

    <AccountViews profile={profile} profiles={props.activeProfiles} quota={quota} entries={historyEntries} active={active && selected} revision={readingRevision} nowSec={props.nowSec} loading={props.historyLoading} error={props.historyError} />
    <InspectorFacts active={active && selected} profile={profile} onViewUsage={() => onViewUsage(profile.id)} quota={quota} activity={activitySnapshot?.value}
      loadingQuota={quotaSnapshot?.loading ?? false} loadingActivity={activitySnapshot?.loading ?? false} />
    <div className="inspector-controls">
      <Collapsible className="profile-management-root" open={managed || currentRename} onOpenChange={onManagedChange}>
        {profile.archived ? <>
          {managementActions}
          <ProfileMonitoringControls profileId={profile.id} status={monitoringStatus} unavailable={monitoringUnavailable} approval={null} busy={busy || loading || currentRename} onAction={onMonitoringAction} />
        </> : !isCodex ? <>
          <CliProviderPanel
            profile={profile}
            active={active && selected}
            busy={busy || loading || currentRename}
            signInRequest={props.cliSignInRequest ?? 0}
            onQuotaUpdated={quota => {
              if (quota) props.onCliQuotaUpdated?.(profile.id, quota);
              onOperationOutcome(profile.id, 'saved');
            }}
            onProfilesChanged={() => onRefreshConnection(profile.id)}
          />
          <div className="profile-actions">{managementTrigger}</div>
          {onOpenSettings && <div className="inspector-links"><span>Settings:</span><Button type="button" variant="ghost" onClick={() => onOpenSettings('notifications')}>Alerts in Settings</Button><Button type="button" variant="ghost" onClick={() => onOpenSettings('accounts')}>Plans in Settings</Button></div>}
          <CollapsiblePanel keepMounted className="profile-management">{managementActions}</CollapsiblePanel>
        </> : providerApproval ? <ProfileProviderCheck key={`${profile.id}:${providerApproval.approvalId}:${providerRevision}`}
          profileId={profile.id} profileLabel={profile.label} approval={providerApproval}
          busy={busy || loading || currentRename || !!monitoringStatus?.readingActive}
          managementActions={managementActions} managementTrigger={managementTrigger} loginContainerId={loginContainerId}
          connected={!needsSignIn} offline={offline} loginActionLabel={profile.connectionState === 'unauthorized' ? 'Reconnect' : 'Sign in'}
          monitoring={monitoringStatus} monitoringRevision={monitoringRevision} monitoringUnavailable={monitoringUnavailable} onMonitoringAction={onMonitoringAction}
          reconnectRequested={reconnectRequested} onReconnectRequested={() => onReconnectRequested(profile.id)}
          onRefreshState={(working, waitSeconds) => onRefreshState(profile.id, working, waitSeconds)}
          onConnectionChanged={() => onRefreshConnection(profile.id)}
          onActivitySaved={async value => { await Promise.all([activityCallbacks.current.onSaved(value), quotaCallbacks.current.onFailed()]); onOperationOutcome(profile.id, 'saved'); }}
          onActivityFailed={async () => { await activityCallbacks.current.onFailed(); onOperationOutcome(profile.id, 'failed'); }}
          onQuotaSaved={async value => { await Promise.all([quotaCallbacks.current.onSaved(value), activityCallbacks.current.onFailed()]); onOperationOutcome(profile.id, 'saved'); }}
          onQuotaFailed={async () => { await quotaCallbacks.current.onFailed(); onOperationOutcome(profile.id, 'failed'); }}
          onCollectionSaved={async value => {
            await Promise.all([
              value.quota ? quotaCallbacks.current.onSaved({ profileId: profile.id, ...value.quota }, false) : quotaCallbacks.current.onFailed(),
              value.activity ? activityCallbacks.current.onSaved({ profileId: profile.id, ...value.activity }, false) : activityCallbacks.current.onFailed(),
            ]);
            onOperationOutcome(profile.id, value.accepted ? 'saved' : 'failed');
          }}
          onCollectionFailed={async () => { await Promise.all([quotaCallbacks.current.onFailed(), activityCallbacks.current.onFailed()]); onOperationOutcome(profile.id, 'failed'); }}
          renderInspectorControls={({ collectionAction, cancelActions, quotaAction, activityAction, checkAction, monitoringControls }) => <>
            {monitoringControls}
            <div className="profile-actions">{collectionAction}{cancelActions}{managementTrigger}</div>
            {onOpenSettings && <div className="inspector-links"><span>Settings:</span><Button type="button" variant="ghost" onClick={() => onOpenSettings('notifications')}>Alerts in Settings</Button><Button type="button" variant="ghost" onClick={() => onOpenSettings('accounts')}>Plans in Settings</Button></div>}
            <CollapsiblePanel keepMounted className="profile-management">{quotaAction}{activityAction}{checkAction}{managementActions}</CollapsiblePanel>
          </>} /> : <>
          <ProfileMonitoringControls profileId={profile.id} status={monitoringStatus} unavailable={monitoringUnavailable} approval={null} busy={busy || loading || currentRename} onAction={onMonitoringAction} />
          <div className="profile-actions">
            <Button type="button" variant={needsSignIn ? 'default' : 'outline'} data-profile-connect={profile.id} aria-describedby={nameId}
              disabled={busy || loading || !!monitoringStatus?.readingActive}
              onClick={() => { if (needsSignIn) { onStartSignInFallback(profile.id); onConnectAccount?.(); } else { onRefreshFallback(profile); } }}>
              {needsSignIn ? profile.connectionState === 'unauthorized' ? 'Reconnect' : 'Sign in' : 'Refresh'}
            </Button>
            {managementTrigger}
          </div>
          {onOpenSettings && <div className="inspector-links"><span>Settings:</span><Button type="button" variant="ghost" onClick={() => onOpenSettings('notifications')}>Alerts in Settings</Button><Button type="button" variant="ghost" onClick={() => onOpenSettings('accounts')}>Plans in Settings</Button></div>}
          <CollapsiblePanel keepMounted className="profile-management">{managementActions}</CollapsiblePanel>
        </>}
        {rowError && !currentRename && renderError()}
      </Collapsible>
    </div>
    <section className="inspector-readings" aria-label="Saved readings">
      <SavedQuotaView active={active} profileId={profile.id} profileLabel={profile.label} readingRevision={monitoringRevision}
        seededQuota={props.seededQuota}
        onSnapshot={snap => onQuotaSnapshot(profile.id, { value: snap.value, loading: snap.loading, error: snap.error })}>
        {(onSaved, onFailed) => { quotaCallbacks.current = { onSaved, onFailed }; return null; }}
      </SavedQuotaView>
      <QuotaHistory key={`quota-history:${profile.id}`} active={active && selected} profile={profile} revision={readingRevision} onEntriesLoaded={onHistoryEntries} />
      <ProfileActivity active={active} profileId={profile.id} profileLabel={profile.label} readingRevision={monitoringRevision}
        onSnapshot={snap => onActivitySnapshot(profile.id, { value: snap.value, loading: snap.loading, error: snap.error })}>
        {(onSaved, onFailed) => { activityCallbacks.current = { onSaved, onFailed }; return null; }}
      </ProfileActivity>
      <ActivityHistory key={`activity-history:${profile.id}`} active={active && selected} profile={profile} revision={readingRevision} />
    </section>
  </li>;
}
