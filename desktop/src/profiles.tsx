import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountActionRequest } from './account-actions';
import {
  AccountRow,
  InspectorWindows,
  AccountsBar,
  AccountsFooter,
  AccountsTableHead,
  CODEX_TINT,
  InspectorFacts,
  connectionLabel,
  sortAccounts,
  type AccountSort,
  type AccountsPageView,
} from './accounts/accounts';
import { AccountActivity } from './accounts/activity';
import { LeftOverTimeChart } from './accounts/runway';
import { AccountSignout } from './account-signout';
import { ProfileActivity } from './activity';
import { ActivityHistory } from './activity-history';
import { Button } from './components/ui/button';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from './components/ui/collapsible';
import { Field, FieldLabel } from './components/ui/field';
import { Input } from './components/ui/input';
import {
  invoke,
  type LocalLogsView,
  type MonitoringStatus,
  type ProfileHistoryChoice,
  type ProfileMonitoringStatus,
  type ProfileReadingReference,
  type ProfileRecord,
  type ProfileView,
  type ProviderExecutableApproval,
  type QuotaHistoryEntry,
  type SavedProfileActivity,
  type SavedProfileQuota,
} from './contracts';
import { CloseIcon } from './icons';
import { ProfileMonitoringControls, type MonitoringAction } from './monitoring';
import './profile-actions.css';
import './profile-layout.css';
import './accounts/accounts.css';
import { ProfileRemoval } from './profile-removal';
import { ProfileProviderCheck } from './provider';
import { SavedProfileQuota as SavedQuotaView } from './quota';
import { QuotaHistory } from './quota-history';

type Props = {
  active: boolean;
  readingRevision: number;
  localLogs: LocalLogsView | null;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onCount: (count: number) => void;
  providerApproval: ProviderExecutableApproval | null;
  onProfilesChange?: (profiles: ProfileRecord[]) => void;
  onReadingsChanged?: () => void;
  monitoring: MonitoringStatus | null;
  monitoringUnavailable: boolean;
  onMonitoringAction: MonitoringAction;
  onConnectAccount?: (() => void) | undefined;
  connectionPreparing?: boolean | undefined;
  connectionError?: string | null | undefined;
  onRetryConnection?: (() => void) | undefined;
  onOpenSettings?: ((pane: 'connection' | 'notifications' | 'accounts') => void) | undefined;
  requestedAction?: AccountActionRequest | null | undefined;
  onActionHandled?: ((sequence: number) => void) | undefined;
  selectedProfileId?: string | null | undefined;
  onSelectProfile?: ((profileId: string | null) => void) | undefined;
  onAccountOperation?: ((event: { profileId: string; outcome: 'saved' | 'failed' }) => void) | undefined;
  onRefreshState?: ((profileId: string, working: boolean, waitSeconds: number) => void) | undefined;
};

type Failure = {
  message: string;
  target: 'load' | 'create' | 'rename' | 'row';
  id: string | null;
  invalidLabel: boolean;
};

type FocusTarget = 'create' | 'rename' | 'error'
  | { id: string; action: 'options' | 'rename' | 'restore' };

type QuotaSnapshot = { value: SavedProfileQuota | null; loading: boolean; error: boolean };
type ActivitySnapshot = { value: SavedProfileActivity | null; loading: boolean; error: boolean };

function invalidLabel(value: string): boolean {
  if (new TextEncoder().encode(value).length > 1024 || /\p{Cc}/u.test(value)) return true;
  const length = Array.from(value.trim()).length;
  return length < 1 || length > 100;
}

function errorMessage(error: unknown): string {
  const messages: Record<string, string> = {
    invalid_profile_label: 'Use 1 to 100 characters without control characters.',
    invalid_profile_id: 'OpenUsage could not select this profile. Reload profiles and try again.',
    profile_capacity_reached: 'All 10 active profile slots are in use. Archive an active profile to free a slot.',
    profile_not_found: 'This profile no longer exists. Reload profiles and try again.',
    workspace_locked: 'Unlock your workspace before you manage profiles.',
    profile_unavailable: 'OpenUsage could not complete this profile request. Keep your workspace files, then try again.',
  };
  return typeof error === 'string' && messages[error]
    ? messages[error] : 'OpenUsage could not complete this profile request. Reload profiles and try again.';
}

type RuntimeProps = {
  profile: ProfileRecord;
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
  failure: Failure | null;
  onClearFailure: () => void;
  onSetFocusTarget: (target: FocusTarget | null) => void;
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
  historyLoading: boolean;
  historyError: boolean;
};

function ProfileRuntime({
  profile,
  nowSec,
  selected,
  active,
  readingRevision,
  monitoringRevision,
  busy,
  loading,
  setBusy,
  providerApproval,
  providerRevision,
  reconnectRequested,
  onReconnectRequested,
  monitoringStatus,
  monitoringUnavailable,
  onMonitoringAction,
  editing,
  setEditing,
  onRenameSubmit,
  renameInputRef,
  managed,
  onManagedChange,
  failure,
  onClearFailure,
  onSetFocusTarget,
  renderError,
  onConnectAccount,
  connectionPreparing,
  connectionError,
  providerWorking,
  onRetryConnection,
  onOpenSettings,
  onStartProfileChange,
  onRemovalFinished,
  onRestoreProfile,
  onSignedOut,
  onRefreshConnection,
  onRefreshState,
  onOperationOutcome,
  onQuotaSnapshot,
  onActivitySnapshot,
  quotaSnapshot,
  activitySnapshot,
  historyEntries,
  onHistoryEntries,
  onStartSignInFallback,
  onRefreshFallback,
  onCloseNarrowInspector,
  onViewUsage,
  onSignedOutRecheck,
  historyLoading,
  historyError,
}: RuntimeProps) {
  const quotaCallbacks = useRef<{ onSaved: (value: ProfileReadingReference, focus?: boolean) => Promise<void>; onFailed: () => Promise<void> }>({
    onSaved: async () => {},
    onFailed: async () => {},
  });
  const activityCallbacks = useRef<{ onSaved: (value: ProfileReadingReference, focus?: boolean) => Promise<void>; onFailed: () => Promise<void> }>({
    onSaved: async () => {},
    onFailed: async () => {},
  });

  const currentRename = editing?.id === profile.id;
  const rowError = failure?.id === profile.id;
  const nameId = `profile-name-${profile.id}`;
  const loginContainerId = `profile-sign-in-${profile.id}`;
  const needsSignIn = profile.connectionState !== 'connected';

  const managementActions = currentRename ? <Field className="profile-rename-form" render={<form onSubmit={event => { event.preventDefault(); onRenameSubmit(); }} />}>
    <FieldLabel htmlFor={`profile-label-${profile.id}`}>New profile label</FieldLabel>
    <Input
      ref={renameInputRef}
      id={`profile-label-${profile.id}`}
      name="profile-label"
      autoComplete="off"
      maxLength={1024}
      disabled={busy || loading}
      value={editing.label}
      aria-invalid={rowError && !!failure?.invalidLabel}
      aria-describedby={rowError ? 'profiles-error' : undefined}
      onChange={event => { setEditing({ id: profile.id, label: event.target.value }); onClearFailure(); }}
    />
    <div className="profile-actions">
      <Button className="primary-button" type="submit" disabled={busy || loading}>Save</Button>
      <Button className="secondary-button" variant="outline" type="button" disabled={busy || loading} onClick={() => {
        setEditing(null);
        onManagedChange(false);
        onClearFailure();
        onSetFocusTarget({ id: profile.id, action: profile.archived ? 'rename' : 'options' });
      }}>Cancel rename</Button>
    </div>
    {rowError && renderError()}
  </Field> : <div className="profile-actions">
    <Button
      className="text-button"
      variant="ghost"
      type="button"
      data-profile-action="rename"
      aria-label="Rename profile"
      aria-describedby={nameId}
      disabled={busy || loading}
      onClick={() => {
        onManagedChange(true);
        setEditing({ id: profile.id, label: profile.label });
        onClearFailure();
        onSetFocusTarget('rename');
      }}
    >Rename</Button>
    {profile.archived && <Button
      className="text-button"
      variant="ghost"
      type="button"
      data-profile-action="restore"
      aria-label="Restore profile"
      aria-describedby={nameId}
      disabled={busy || loading}
      onClick={() => onRestoreProfile(profile)}
    >Restore</Button>}
    <ProfileRemoval
      profile={profile}
      busy={busy || loading}
      setBusy={setBusy}
      onStarted={() => onStartProfileChange(profile.id)}
      onRemoved={(next, history) => onRemovalFinished(profile, next, history)}
      onRechecked={next => onRemovalFinished(profile, next, 'delete', false)}
    />
    {profile.connectionState === 'connected' && providerApproval && selected && <AccountSignout
      key={`${profile.id}:${providerApproval.approvalId}`}
      profile={profile}
      approval={providerApproval}
      busy={busy || loading || providerWorking || !!monitoringStatus?.readingActive}
      setBusy={setBusy}
      onStarted={() => onStartProfileChange(profile.id)}
      onSignedOut={next => onSignedOut(profile.id, next)}
      onRechecked={onSignedOutRecheck}
    />}
  </div>;

  const settingsLinks = onOpenSettings && <div className="inspector-links">
    <Button type="button" variant="ghost" onClick={() => onOpenSettings('notifications')}>Alerts in Settings</Button>
    <Button type="button" variant="ghost" onClick={() => onOpenSettings('accounts')}>Plans in Settings</Button>
  </div>;

  const managementTrigger = <CollapsibleTrigger
    render={<Button variant="ghost" className="text-button row-disclosure" />}
    type="button"
    data-profile-action="options"
    aria-describedby={nameId}
    disabled={busy || loading || currentRename}
  >Manage profile</CollapsibleTrigger>;

  return <li
    id={`managed-profile-${profile.id}`}
    className="inspector-profile"
    data-profile-id={profile.id}
    hidden={!selected}
    inert={!selected}
  >
    <header className="inspector-head">
      <div className="inspector-head-top">
        <div className="inspector-head-title">
          <Button
            type="button"
            variant="ghost"
            className="inspector-back"
            data-inspector-close
            aria-label="Back to accounts"
            title="Back"
            onClick={onCloseNarrowInspector}
          ><CloseIcon /></Button>
          <h2><bdi id={nameId} className="profile-label">{profile.label}</bdi></h2>
        </div>
        <div className="inspector-head-meta">
          <span className="profile-connection-state">{connectionLabel(profile)}</span>
          {profile.environment !== 'native' && <span className="profile-meta">WSL profile</span>}
        </div>
      </div>
      {connectionPreparing && <p role="status" className="accounts-muted">Preparing OpenAI sign-in…</p>}
      {connectionError && <div role="alert" data-accounts-connection-error className="accounts-banners">
        <p>{connectionError}</p>
        <div className="profile-actions">
          {onRetryConnection && <Button type="button" variant="outline" disabled={busy} onClick={onRetryConnection}>Retry connection</Button>}
          {onOpenSettings && <Button type="button" variant="ghost" onClick={() => onOpenSettings('connection')}>Connection details</Button>}
        </div>
      </div>}
      {!profile.archived && <div id={loginContainerId} className="account-sign-in accounts-signin-slot" aria-label={`Sign-in for ${profile.label}`} />}
    </header>

    <div className="inspector-scroll">
      {selected && active && !profile.archived && quotaSnapshot?.value && <InspectorWindows
        profile={profile}
        quota={quotaSnapshot.value}
        nowSec={nowSec}
      />}
      <LeftOverTimeChart
        profile={profile}
        quota={quotaSnapshot?.value}
        entries={historyEntries}
        tintSlot={CODEX_TINT}
        loading={historyLoading}
        error={historyError}
      />
      <InspectorFacts
        profile={profile}
        nowSec={nowSec}
        onViewUsage={() => onViewUsage(profile.id)}
        quota={quotaSnapshot?.value}
        activity={activitySnapshot?.value}
        loadingQuota={quotaSnapshot?.loading ?? false}
        loadingActivity={activitySnapshot?.loading ?? false}
      />
      <section className="inspector-readings" aria-label="Saved readings">
        <SavedQuotaView
          profileId={profile.id}
          profileLabel={profile.label}
          readingRevision={monitoringRevision}
          onSnapshot={snap => onQuotaSnapshot(profile.id, { value: snap.value, loading: snap.loading, error: snap.error })}
        >
          {(onSaved, onFailed) => { quotaCallbacks.current = { onSaved, onFailed }; return null; }}
        </SavedQuotaView>
        <QuotaHistory
          key={`quota-history:${profile.id}`}
          active={active && selected}
          profile={profile}
          revision={readingRevision}
          onEntriesLoaded={onHistoryEntries}
        />
        <ProfileActivity
          profileId={profile.id}
          profileLabel={profile.label}
          readingRevision={monitoringRevision}
          onSnapshot={snap => onActivitySnapshot(profile.id, { value: snap.value, loading: snap.loading, error: snap.error })}
        >
          {(onSaved, onFailed) => { activityCallbacks.current = { onSaved, onFailed }; return null; }}
        </ProfileActivity>
        <ActivityHistory
          key={`activity-history:${profile.id}`}
          active={active && selected}
          profile={profile}
          revision={readingRevision}
        />
      </section>
    </div>

    <div className="inspector-controls">
      <Collapsible className="profile-management-root" open={managed || currentRename} onOpenChange={onManagedChange}>
        {profile.archived ? <>
          {managementActions}
          <ProfileMonitoringControls
            profileId={profile.id}
            status={monitoringStatus}
            unavailable={monitoringUnavailable}
            approval={null}
            busy={busy || loading || currentRename}
            onAction={onMonitoringAction}
          />
        </> : providerApproval ? <ProfileProviderCheck
          key={`${profile.id}:${providerApproval.approvalId}:${providerRevision}`}
          profileId={profile.id}
          profileLabel={profile.label}
          approval={providerApproval}
          busy={busy || loading || currentRename || !!monitoringStatus?.readingActive}
          managementActions={managementActions}
          managementTrigger={managementTrigger}
          loginContainerId={loginContainerId}
          connected={!needsSignIn}
          loginActionLabel={profile.connectionState === 'unauthorized' ? 'Reconnect' : 'Sign in'}
          monitoring={monitoringStatus}
          monitoringUnavailable={monitoringUnavailable}
          onMonitoringAction={onMonitoringAction}
          reconnectRequested={reconnectRequested}
          onReconnectRequested={() => onReconnectRequested(profile.id)}
          onRefreshState={(working, waitSeconds) => onRefreshState(profile.id, working, waitSeconds)}
          onConnectionChanged={() => onRefreshConnection(profile.id)}
          onActivitySaved={async value => {
            await Promise.all([activityCallbacks.current.onSaved(value), quotaCallbacks.current.onFailed()]);
            onOperationOutcome(profile.id, 'saved');
          }}
          onActivityFailed={async () => {
            await activityCallbacks.current.onFailed();
            onOperationOutcome(profile.id, 'failed');
          }}
          onQuotaSaved={async value => {
            await Promise.all([quotaCallbacks.current.onSaved(value), activityCallbacks.current.onFailed()]);
            onOperationOutcome(profile.id, 'saved');
          }}
          onQuotaFailed={async () => {
            await quotaCallbacks.current.onFailed();
            onOperationOutcome(profile.id, 'failed');
          }}
          onCollectionSaved={async value => {
            await Promise.all([
              value.quota ? quotaCallbacks.current.onSaved({ profileId: profile.id, ...value.quota }, false) : quotaCallbacks.current.onFailed(),
              value.activity ? activityCallbacks.current.onSaved({ profileId: profile.id, ...value.activity }, false) : activityCallbacks.current.onFailed(),
            ]);
            onOperationOutcome(profile.id, value.accepted ? 'saved' : 'failed');
          }}
          onCollectionFailed={async () => {
            await Promise.all([quotaCallbacks.current.onFailed(), activityCallbacks.current.onFailed()]);
            onOperationOutcome(profile.id, 'failed');
          }}
          renderInspectorControls={({ collectionAction, cancelActions, quotaAction, activityAction, checkAction, monitoringControls }) => <>
            {monitoringControls}
            <div className="profile-actions">
              {collectionAction}
              {cancelActions}
              {managementTrigger}
            </div>
            <CollapsiblePanel keepMounted className="profile-management">
              {quotaAction}
              {activityAction}
              {checkAction}
              {managementActions}
              {settingsLinks}
            </CollapsiblePanel>
          </>}
        /> : <>
          <ProfileMonitoringControls
            profileId={profile.id}
            status={monitoringStatus}
            unavailable={monitoringUnavailable}
            approval={null}
            busy={busy || loading || currentRename}
            onAction={onMonitoringAction}
          />
          <div className="profile-actions">
            <Button
              type="button"
              variant={needsSignIn ? 'default' : 'ghost'}
              className={needsSignIn ? 'primary-button' : 'text-button'}
              data-profile-connect={profile.id}
              aria-describedby={nameId}
              disabled={busy || loading || !!monitoringStatus?.readingActive}
              onClick={() => {
                if (needsSignIn) {
                  onStartSignInFallback(profile.id);
                  onConnectAccount?.();
                } else {
                  onRefreshFallback(profile);
                }
              }}
            >{needsSignIn ? profile.connectionState === 'unauthorized' ? 'Reconnect' : 'Sign in' : 'Refresh'}</Button>
            {managementTrigger}
          </div>
          <CollapsiblePanel keepMounted className="profile-management">
            {managementActions}
            {settingsLinks}
          </CollapsiblePanel>
        </>}
        {rowError && !currentRename && renderError()}
      </Collapsible>
    </div>
  </li>;
}

/** Accounts workspace: sortable accounts table with saved runway tracks, next resets, and selected account inspector. */
export function ProfileManager({
  active,
  readingRevision,
  localLogs,
  busy,
  setBusy,
  onCount,
  providerApproval,
  onProfilesChange,
  onReadingsChanged,
  monitoring,
  monitoringUnavailable,
  onMonitoringAction,
  onConnectAccount,
  connectionPreparing = false,
  connectionError = null,
  onRetryConnection,
  onOpenSettings,
  requestedAction,
  onActionHandled,
  selectedProfileId = null,
  onSelectProfile,
  onAccountOperation,
  onRefreshState,
}: Props) {
  const [view, setView] = useState<ProfileView | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [sort, setSort] = useState<AccountSort>('left');
  const [pageView, setPageView] = useState<AccountsPageView>('accounts');
  const [usageOwn, setUsageOwn] = useState(false);
  const [label, setLabel] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [reconnectProfiles, setReconnectProfiles] = useState<Record<string, boolean>>({});
  const [managed, setManaged] = useState<string | null>(null);
  const [providerWorking, setProviderWorking] = useState<Record<string, boolean>>({});
  const [waitSecondsByProfile, setWaitSecondsByProfile] = useState<Record<string, number>>({});
  const [providerRevision, setProviderRevision] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const [quotaSnapshots, setQuotaSnapshots] = useState<Record<string, QuotaSnapshot>>({});
  const [activitySnapshots, setActivitySnapshots] = useState<Record<string, ActivitySnapshot>>({});
  const [historyByProfile, setHistoryByProfile] = useState<Record<string, QuotaHistoryEntry[]>>({});
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [narrowLayout, setNarrowLayout] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 1180px)').matches);
  const [narrowInspectorOpen, setNarrowInspectorOpen] = useState(false);
  const listPosition = useRef<{ id: string; page: number; list: number } | null>(null);
  const section = useRef<HTMLElement>(null);
  const createInput = useRef<HTMLInputElement>(null);
  const createToggle = useRef<HTMLButtonElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const viewRequest = useRef(0);
  const mounted = useRef(true);
  const handledAction = useRef(0);
  const [focusIntent, setFocusIntent] = useState(0);
  const connectingProfile = useRef<string | null>(null);
  const startRequestedProfile = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; viewRequest.current += 1; };
  }, []);

  useEffect(() => {
    if (!active) return;
    setNowSec(Math.floor(Date.now() / 1000));
    const timer = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 30_000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1180px)');
    const sync = () => setNarrowLayout(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  const reportCount = useRef(onCount);
  const reportProfiles = useRef(onProfilesChange);
  const reportReading = useRef(onReadingsChanged);
  const reportSelection = useRef(onSelectProfile);
  const reportOperation = useRef(onAccountOperation);
  const reportRefresh = useRef(onRefreshState);

  useEffect(() => { reportCount.current = onCount; }, [onCount]);
  useEffect(() => { reportProfiles.current = onProfilesChange; }, [onProfilesChange]);
  useEffect(() => { reportReading.current = onReadingsChanged; }, [onReadingsChanged]);
  useEffect(() => { reportSelection.current = onSelectProfile; }, [onSelectProfile]);
  useEffect(() => { reportOperation.current = onAccountOperation; }, [onAccountOperation]);
  useEffect(() => { reportRefresh.current = onRefreshState; }, [onRefreshState]);

  const quotasById = Object.fromEntries(Object.entries(quotaSnapshots).map(([id, snap]) => [id, snap.value]));
  const activeProfiles = view ? sortAccounts(view.profiles.filter(profile => !profile.archived), quotasById, sort) : [];
  const archivedProfiles = view ? view.profiles.filter(profile => profile.archived) : [];
  const selectedProfile = view?.profiles.find(profile => profile.id === selectedProfileId) ?? activeProfiles[0] ?? archivedProfiles[0] ?? null;
  const selectedId = selectedProfile?.id ?? null;

  useEffect(() => {
    if (!providerApproval || busy || !connectingProfile.current) return;
    let attempts = 0;
    let frame: number;
    const focusReady = () => {
      const profileId = connectingProfile.current;
      if (!profileId) return;
      const button = section.current?.querySelector<HTMLButtonElement>(`[data-login-start="${CSS.escape(profileId)}"]`);
      if (button?.getClientRects().length && !button.closest('[hidden]')) {
        button.focus();
        const start = startRequestedProfile.current === profileId;
        connectingProfile.current = null;
        startRequestedProfile.current = null;
        if (start) button.click();
      } else if (++attempts < 2) frame = requestAnimationFrame(focusReady);
    };
    frame = requestAnimationFrame(focusReady);
    return () => cancelAnimationFrame(frame);
  }, [providerApproval, busy, view, focusIntent, selectedId]);

  useEffect(() => {
    let cancelled = false;
    const request = ++viewRequest.current;
    setLoading(true);
    setFailure(null);
    setStatus(null);
    void invoke('list_profiles').then(next => {
      if (!cancelled && request === viewRequest.current) {
        setView(next);
        reportCount.current(next.activeProfiles);
        reportProfiles.current?.(next.profiles);
        setStatus('');
        if (attempt > 0) setFocusTarget('create');
      }
    }).catch((error: unknown) => {
      if (!cancelled && request === viewRequest.current) {
        setFailure({ message: errorMessage(error), target: 'load', id: null, invalidLabel: false });
        if (attempt > 0) setFocusTarget('error');
      }
    }).finally(() => { if (!cancelled && request === viewRequest.current) setLoading(false); });
    return () => { cancelled = true; };
  }, [attempt]);

  useEffect(() => {
    if (busy || loading || !focusTarget) return;
    const target = typeof focusTarget === 'object'
      ? section.current?.querySelector<HTMLButtonElement>(`[data-profile-id="${CSS.escape(focusTarget.id)}"] [data-profile-action="${focusTarget.action}"]`)
      : focusTarget === 'create' ? createInput.current
      : focusTarget === 'rename' ? renameInput.current
      : section.current?.querySelector<HTMLElement>('#profiles-error');
    if (target?.getClientRects().length && !target.closest('[hidden]')) target.focus();
    else if (createToggle.current?.getClientRects().length && !createToggle.current.closest('[hidden]')) createToggle.current.focus();
    setFocusTarget(null);
  }, [busy, loading, focusTarget, view, editing, failure, createOpen, selectedId, narrowInspectorOpen]);

  async function change(
    operation: () => Promise<ProfileView>,
    context: Pick<Failure, 'target' | 'id'>,
    done: (next: ProfileView) => void,
  ) {
    if (busy || loading || pending.current) return;
    pending.current = true;
    setReconnectProfiles({});
    viewRequest.current += 1;
    setSaving(true);
    setBusy(true);
    setFailure(null);
    setStatus(null);
    try {
      const next = await operation();
      if (!mounted.current) return;
      setView(next);
      reportCount.current(next.activeProfiles);
      reportProfiles.current?.(next.profiles);
      done(next);
    } catch (error: unknown) {
      if (!mounted.current) return;
      const fieldError = error === 'invalid_profile_label';
      setFailure({ ...context, message: errorMessage(error), invalidLabel: fieldError });
      setFocusTarget(fieldError && context.target === 'create' ? 'create'
        : fieldError && context.target === 'rename' ? 'rename' : 'error');
    } finally {
      pending.current = false;
      setSaving(false);
      setBusy(false);
    }
  }

  const refreshConnection = useCallback(async (profileId: string) => {
    if (pending.current) throw new Error('A profile change is still in progress.');
    const request = ++viewRequest.current;
    const next = await invoke('list_profiles');
    if (!mounted.current || request !== viewRequest.current) throw new Error('The connection status request was replaced.');
    if (!next.profiles.some(profile => profile.id === profileId && !profile.archived)) throw new Error('The selected profile is no longer available.');
    setView(next);
    reportCount.current(next.activeProfiles);
    reportProfiles.current?.(next.profiles);
  }, []);

  function checkLabel(value: string, target: 'create' | 'rename', id: string | null): boolean {
    if (!invalidLabel(value)) return true;
    setFailure({ message: errorMessage('invalid_profile_label'), target, id, invalidLabel: true });
    setFocusTarget(target);
    return false;
  }

  function create() {
    if (!checkLabel(label, 'create', null)) return;
    void change(() => invoke('create_profile', { label: label.trim() }), { target: 'create', id: null }, next => {
      setLabel('');
      setStatus(`Profile created. ${next.activeProfiles} of 10 active.`);
      setFocusTarget('create');
    });
  }

  function addAccount() {
    if (!view) return;
    const previousIds = new Set(view.profiles.map(profile => profile.id));
    const names = new Set(view.profiles.map(profile => profile.label));
    const name = Array.from('ABCDEFGHIJ', suffix => `Account ${suffix}`).find(value => !names.has(value)) ?? `Account ${view.profiles.length + 1}`;
    void change(() => invoke('create_profile', { label: name }), { target: 'create', id: null }, next => {
      const added = next.profiles.filter(profile => !previousIds.has(profile.id));
      setCreateOpen(false);
      setStatus('Account added. Sign in to connect it.');
      if (added.length === 1) {
        reportSelection.current?.(added[0]!.id);
        setNarrowInspectorOpen(true);
        connectingProfile.current = added[0]!.id;
      }
      if (!providerApproval) onConnectAccount?.();
    });
  }

  function reconnect(profile: ProfileRecord) {
    if (busy || loading || profile.archived) return;
    setReconnectProfiles(current => ({ ...current, [profile.id]: true }));
    if (!providerApproval) onConnectAccount?.();
  }

  function refreshAll() {
    if (busy || loading) return;
    const eligible = activeProfiles.filter(profile =>
      profile.connectionState === 'connected' && !providerWorking[profile.id] && (waitSecondsByProfile[profile.id] ?? 0) === 0,
    );
    if (eligible.length === 0) return;
    setReconnectProfiles(current => {
      const next = { ...current };
      for (const item of eligible) next[item.id] = true;
      return next;
    });
    if (!providerApproval) onConnectAccount?.();
  }

  const previousNarrow = useRef(narrowLayout);
  useEffect(() => {
    const becameNarrow = !previousNarrow.current && narrowLayout;
    previousNarrow.current = narrowLayout;
    if (!active || !selectedId) {
      listPosition.current = null;
      setNarrowInspectorOpen(false);
      return;
    }
    if (becameNarrow && section.current?.querySelector('[data-account-inspector]')?.contains(document.activeElement)) {
      setNarrowInspectorOpen(true);
    }
  }, [active, narrowLayout, selectedId]);

  useEffect(() => {
    if (!requestedAction || handledAction.current === requestedAction.sequence || busy || loading || !view) return;
    handledAction.current = requestedAction.sequence;
    onActionHandled?.(requestedAction.sequence);
    if (requestedAction.kind === 'add') { addAccount(); return; }
    const profile = view.profiles.find(item => item.id === requestedAction.profileId && (!item.archived || requestedAction.kind === 'manage' || requestedAction.kind === 'usage'));
    if (!profile) return;
    reportSelection.current?.(profile.id);
    if (requestedAction.kind === 'usage') { setPageView('accounts'); setNarrowInspectorOpen(true); return; }
    if (requestedAction.kind !== 'refresh') setNarrowInspectorOpen(true);
    if (requestedAction.kind === 'signin') {
      connectingProfile.current = profile.id;
      startRequestedProfile.current = profile.id;
      setFocusIntent(value => value + 1);
      if (!providerApproval) onConnectAccount?.();
    } else if (requestedAction.kind === 'refresh') {
      reconnect(profile);
    } else {
      if (requestedAction.kind === 'manage') setManaged(profile.id);
      if (profile.archived) setArchivedOpen(true);
      setFocusTarget({ id: profile.id, action: 'options' });
    }
  }, [requestedAction, busy, loading, view, providerApproval, onActionHandled]);

  function rename() {
    if (!editing || !checkLabel(editing.label, 'rename', editing.id)) return;
    const current = editing;
    void change(() => invoke('rename_profile', { id: current.id, label: current.label.trim() }), { target: 'rename', id: current.id }, next => {
      setEditing(null);
      setStatus(`Profile renamed. ${next.activeProfiles} of 10 active.`);
      setManaged(null);
      setFocusTarget({ id: current.id, action: next.profiles.find(profile => profile.id === current.id)?.archived ? 'rename' : 'options' });
    });
  }

  function removalFinished(profile: ProfileRecord, next: ProfileView, history: ProfileHistoryChoice, known = true) {
    if (!mounted.current) return;
    viewRequest.current += 1;
    const activeBefore = view?.profiles.filter(item => !item.archived) ?? [];
    const index = activeBefore.findIndex(item => item.id === profile.id);
    setView(next); reportCount.current(next.activeProfiles); reportProfiles.current?.(next.profiles);
    reportReading.current?.(); reportRefresh.current?.(profile.id, false, 0);
    setStatus(known ? `Profile ${history === 'archive' ? 'archived' : 'history deleted'}. ${next.activeProfiles} of 10 active.` : 'Profiles reloaded.');
    setManaged(null); setFailure(null);
    setProviderWorking(current => { const copy = { ...current }; delete copy[profile.id]; return copy; });
    const remaining = next.profiles.filter(item => !item.archived);
    const adjacent = remaining.find(item => item.id === profile.id) ?? remaining[Math.min(Math.max(index, 0), remaining.length - 1)];
    reportSelection.current?.(adjacent?.id ?? null);
    setFocusTarget(adjacent ? { id: adjacent.id, action: 'options' } : 'create');
  }

  function restoreProfile(profile: ProfileRecord) {
    void change(() => invoke('set_profile_archived', { id: profile.id, archived: false }), { target: 'row', id: profile.id }, next => {
      setStatus(`Profile restored. ${next.activeProfiles} of 10 active.`);
      setManaged(null);
      reportSelection.current?.(profile.id);
      setNarrowInspectorOpen(true);
      setFocusTarget({ id: profile.id, action: 'options' });
    });
  }

  function errorNode() {
    return failure && <p id="profiles-error" className="operation-error profile-error" role="alert" tabIndex={-1}>{failure.message}</p>;
  }

  function startProfileChange(profileId: string) {
    viewRequest.current += 1;
    if (connectingProfile.current === profileId) connectingProfile.current = null;
    if (startRequestedProfile.current === profileId) startRequestedProfile.current = null;
    setReconnectProfiles(current => {
      if (!current[profileId]) return current;
      const copy = { ...current }; delete copy[profileId]; return copy;
    });
    setFailure(null); setStatus(null);
  }

  function signedOut(profileId: string, next: ProfileView) {
    if (!mounted.current) return;
    viewRequest.current += 1;
    setView(next); reportCount.current(next.activeProfiles); reportProfiles.current?.(next.profiles);
    reportReading.current?.(); reportRefresh.current?.(profileId, false, 0);
    setProviderRevision(value => ({ ...value, [profileId]: (value[profileId] ?? 0) + 1 }));
    setManaged(null); setStatus('Signed out. Saved readings and history remain available.');
    if (!next.profiles.find(profile => profile.id === profileId)?.archived) {
      connectingProfile.current = profileId;
      setFocusIntent(value => value + 1);
    }
  }

  const handleRefreshState = useCallback((profileId: string, working: boolean, waitSeconds: number) => {
    setProviderWorking(value => value[profileId] === working ? value : { ...value, [profileId]: working });
    setWaitSecondsByProfile(value => (value[profileId] ?? 0) === waitSeconds ? value : { ...value, [profileId]: waitSeconds });
    reportRefresh.current?.(profileId, working, waitSeconds);
  }, []);

  const handleOperationOutcome = useCallback((profileId: string, outcome: 'saved' | 'failed') => {
    reportReading.current?.();
    reportOperation.current?.({ profileId, outcome });
  }, []);

  const handleQuotaSnapshot = useCallback((profileId: string, snapshot: QuotaSnapshot) => {
    setQuotaSnapshots(current => ({ ...current, [profileId]: snapshot }));
  }, []);

  const handleActivitySnapshot = useCallback((profileId: string, snapshot: ActivitySnapshot) => {
    setActivitySnapshots(current => ({ ...current, [profileId]: snapshot }));
  }, []);

  const handleHistoryEntries = useCallback((profileId: string, entries: QuotaHistoryEntry[]) => {
    setHistoryByProfile(current => ({ ...current, [profileId]: entries }));
  }, []);

  const handleReconnectRequested = useCallback((profileId: string) => {
    setReconnectProfiles(current => {
      if (!current[profileId]) return current;
      const copy = { ...current }; delete copy[profileId]; return copy;
    });
  }, []);

  const openRow = (profileId: string) => {
    reportSelection.current?.(profileId);
    if (!narrowLayout) return;
    // Hiding the list toolbar can temporarily shorten both scroll containers.
    listPosition.current = {
      id: profileId,
      page: window.scrollY,
      list: section.current?.querySelector('.accounts-scroll')?.scrollTop ?? 0,
    };
    setNarrowInspectorOpen(true);
  };

  const focusBack = (profileId: string) => {
    requestAnimationFrame(() => section.current?.querySelector<HTMLButtonElement>(
      `[data-profile-id="${CSS.escape(profileId)}"]:not([hidden]) [data-inspector-close]`,
    )?.focus());
  };

  const selectAccount = (profileId: string) => {
    openRow(profileId);
    if (narrowLayout) focusBack(profileId);
  };

  const viewUsage = (profileId: string) => {
    reportSelection.current?.(profileId);
    setUsageOwn(true);
    setPageView('activity');
    requestAnimationFrame(() => section.current?.querySelector<HTMLButtonElement>(
      `[data-activity-account="${CSS.escape(profileId)}"]`,
    )?.focus());
  };

  const quickSignIn = (profileId: string) => {
    openRow(profileId);
    connectingProfile.current = profileId;
    startRequestedProfile.current = profileId;
    setFocusIntent(value => value + 1);
    if (!providerApproval) onConnectAccount?.();
  };

  const moveRowFocus = (list: ProfileRecord[], index: number, direction: -1 | 1) => {
    const next = list[index + direction];
    if (!next) return;
    reportSelection.current?.(next.id);
    const button = section.current?.querySelector<HTMLButtonElement>(`[data-account-row="${CSS.escape(next.id)}"]`);
    button?.focus();
  };

  const closeNarrowInspector = () => {
    const position = listPosition.current;
    listPosition.current = null;
    setNarrowInspectorOpen(false);
    if (!selectedId) return;
    requestAnimationFrame(() => {
      const row = section.current?.querySelector<HTMLButtonElement>(`[data-account-row="${CSS.escape(selectedId)}"]`);
      row?.focus();
      if (position?.id !== selectedId) return;
      const list = section.current?.querySelector('.accounts-scroll');
      if (list) list.scrollTop = position.list;
      window.scrollTo(0, position.page);
    });
  };

  const activeCount = view?.activeProfiles ?? 0;
  const capacityText = view ? `${activeCount} of 10 active` : loading ? 'Loading profiles…' : 'Profiles unavailable';
  const canRefreshAll = activeProfiles.some(profile => profile.connectionState === 'connected' && (waitSecondsByProfile[profile.id] ?? 0) === 0);
  const refreshingAny = activeProfiles.some(profile => !!providerWorking[profile.id]);
  const statusText = loading ? 'Loading profiles…' : saving ? 'Saving profile changes…' : status;
  const inspectorHiddenOnNarrow = narrowLayout && !narrowInspectorOpen;

  return <section
    ref={section}
    className="deck accounts accounts-section"
    data-inspecting={narrowLayout && narrowInspectorOpen && pageView === 'accounts' && !createOpen || undefined}
    aria-labelledby="accounts-heading"
    aria-busy={busy || loading}
    onKeyDown={event => {
      if (event.key === 'Escape' && pageView === 'accounts' && narrowLayout && narrowInspectorOpen && !editing && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        closeNarrowInspector();
      }
    }}
  >
    <h2 id="accounts-heading" className="sr-only">Accounts</h2>
    <AccountsBar
      pageView={pageView}
      onPageView={next => {
        setUsageOwn(false);
        setPageView(next);
        if (next === 'accounts' && narrowLayout && narrowInspectorOpen && selectedId) focusBack(selectedId);
      }}
      sort={sort}
      onSort={setSort}
      activeCount={activeCount}
      loading={loading}
      busy={busy}
      canRefreshAll={canRefreshAll}
      refreshingAny={refreshingAny}
      onRefreshAll={refreshAll}
      createOpen={createOpen}
      onToggleCreate={() => {
        setCreateOpen(open => !open);
        if (!createOpen) setFocusTarget('create');
        else createToggle.current?.focus();
      }}
      onAddAccount={addAccount}
      createToggleRef={createToggle}
      label={label}
      onLabelChange={next => { setLabel(next); setFailure(null); }}
      onCreateSubmit={create}
      createInputRef={createInput}
      invalidCreateLabel={failure?.target === 'create' && failure.invalidLabel}
      createError={failure?.target === 'create' ? errorNode() : null}
      capacityText={capacityText}
      statusBanner={statusText ? <p className="profile-status" role="status">{statusText}</p> : null}
      loadError={<>
        {failure?.target === 'load' && errorNode()}
        {failure?.target === 'create' && !createOpen && errorNode()}
      </>}
      onReload={failure && !failure.invalidLabel ? () => { setEditing(null); setAttempt(value => value + 1); } : undefined}
    />

    {pageView === 'activity' && <AccountActivity
      profiles={activeProfiles}
      selectedId={selectedId}
      onSelect={id => reportSelection.current?.(id)}
      revision={readingRevision}
      active={active}
      initialView={usageOwn ? 'individual' : undefined}
    />}
    <div className="accounts-workspace" hidden={pageView === 'activity'} inert={pageView === 'activity'}>
      <div className="accounts-main" inert={narrowLayout && narrowInspectorOpen} aria-hidden={narrowLayout && narrowInspectorOpen || undefined}>
        <AccountsTableHead />
        <div className="accounts-scroll">
          {view && activeProfiles.length > 0 && <ul className="accounts-rows" aria-label="Accounts">
            {activeProfiles.map((profile, index) => <AccountRow
              key={profile.id}
              profile={profile}
              quota={quotasById[profile.id]}
              history={historyByProfile[profile.id]}
              selected={selectedId === profile.id}
              working={!!providerWorking[profile.id]}
              busy={busy || loading || !!monitoring?.profiles.find(item => item.profileId === profile.id)?.readingActive}
              nowSec={nowSec}
              onSelect={() => selectAccount(profile.id)}
              onQuickSignIn={() => quickSignIn(profile.id)}
              onKeyMove={direction => moveRowFocus(activeProfiles, index, direction)}
            />)}
          </ul>}
          {view && activeProfiles.length === 0 && <div className="accounts-empty">
            <h2>{archivedProfiles.length > 0 ? 'No active accounts' : 'No accounts'}</h2>
            <p className="accounts-muted">{archivedProfiles.length > 0 ? 'Restore an archived account or add an OpenAI account.' : 'Add an OpenAI account to track quotas and saved readings.'}</p>
            <Button type="button" className="primary-button" disabled={busy || loading || activeCount >= 10} onClick={addAccount}>Add OpenAI account</Button>
          </div>}
          {view && archivedProfiles.length > 0 && <details
            className="accounts-archived archived-profiles"
            open={archivedOpen}
            onToggle={event => setArchivedOpen(event.currentTarget.open)}
          >
            <summary>Archived profiles ({archivedProfiles.length})</summary>
            <p>Archived profiles keep their local data.</p>
            <ul className="accounts-rows" aria-label="Archived profiles">
              {archivedProfiles.map((profile, index) => <AccountRow
                key={profile.id}
                profile={profile}
                quota={quotasById[profile.id]}
                history={historyByProfile[profile.id]}
                selected={selectedId === profile.id}
                working={false}
                busy={busy || loading}
                nowSec={nowSec}
                onSelect={() => selectAccount(profile.id)}
                onQuickSignIn={() => selectAccount(profile.id)}
                onKeyMove={direction => moveRowFocus(archivedProfiles, index, direction)}
              />)}
            </ul>
          </details>}
        </div>
        <AccountsFooter
          activeCount={activeCount}
          localLogs={localLogs}
          disabled={busy || loading}
          onAddAccount={addAccount}
        />
      </div>

      <aside
        className={`accounts-inspector${narrowInspectorOpen ? ' open' : ''}`}
        aria-label="Account details"
        data-account-inspector
        inert={inspectorHiddenOnNarrow}
        aria-hidden={inspectorHiddenOnNarrow || undefined}
      >
        {view && view.profiles.length > 0 ? <ul className="inspector-hosts" aria-label="Selected account panel">
          {view.profiles.map(profile => <ProfileRuntime
            key={profile.id}
            profile={profile}
            selected={selectedId === profile.id}
            active={active}
            nowSec={nowSec}
            readingRevision={readingRevision}
            monitoringRevision={monitoring?.readingRevision}
            busy={busy}
            loading={loading}
            setBusy={setBusy}
            providerApproval={providerApproval}
            providerRevision={providerRevision[profile.id] ?? 0}
            reconnectRequested={!!reconnectProfiles[profile.id]}
            onReconnectRequested={handleReconnectRequested}
            monitoringStatus={monitoring?.profiles.find(value => value.profileId === profile.id) ?? null}
            monitoringUnavailable={monitoringUnavailable || !!monitoring && !monitoring.profiles.some(value => value.profileId === profile.id)}
            onMonitoringAction={onMonitoringAction}
            editing={editing}
            setEditing={setEditing}
            onRenameSubmit={rename}
            renameInputRef={renameInput}
            managed={managed === profile.id}
            onManagedChange={open => setManaged(open ? profile.id : null)}
            failure={failure}
            onClearFailure={() => setFailure(null)}
            onSetFocusTarget={setFocusTarget}
            renderError={errorNode}
            onConnectAccount={onConnectAccount}
            connectionPreparing={connectionPreparing}
            connectionError={connectionError}
            providerWorking={!!providerWorking[profile.id]}
            onRetryConnection={onRetryConnection}
            onOpenSettings={onOpenSettings}
            onStartProfileChange={startProfileChange}
            onRemovalFinished={removalFinished}
            onRestoreProfile={restoreProfile}
            onSignedOut={signedOut}
            onRefreshConnection={refreshConnection}
            onRefreshState={handleRefreshState}
            onOperationOutcome={handleOperationOutcome}
            onQuotaSnapshot={handleQuotaSnapshot}
            onActivitySnapshot={handleActivitySnapshot}
            quotaSnapshot={quotaSnapshots[profile.id]}
            activitySnapshot={activitySnapshots[profile.id]}
            historyEntries={historyByProfile[profile.id]}
            onHistoryEntries={handleHistoryEntries}
            onStartSignInFallback={id => {
              connectingProfile.current = id;
              startRequestedProfile.current = id;
            }}
            onRefreshFallback={reconnect}
            onCloseNarrowInspector={closeNarrowInspector}
            onViewUsage={viewUsage}
            onSignedOutRecheck={next => {
              if (!mounted.current) return;
              viewRequest.current += 1;
              setView(next); reportCount.current(next.activeProfiles); reportProfiles.current?.(next.profiles);
              reportReading.current?.();
            }}
            historyLoading={false}
            historyError={false}
          />)}
        </ul> : <div className="inspector-empty">
          {connectionPreparing && <p role="status">Preparing OpenAI sign-in…</p>}
          {connectionError && <div role="alert" data-accounts-connection-error className="accounts-banners">
            <p>{connectionError}</p>
            <div className="profile-actions">
              {onRetryConnection && <Button type="button" variant="outline" disabled={busy} onClick={onRetryConnection}>Retry connection</Button>}
              {onOpenSettings && <Button type="button" variant="ghost" onClick={() => onOpenSettings('connection')}>Connection details</Button>}
            </div>
          </div>}
          {!connectionPreparing && !connectionError && <p>Add an OpenAI account to inspect quotas, saved readings, and monitoring settings.</p>}
        </div>}
      </aside>
    </div>
  </section>;
}
