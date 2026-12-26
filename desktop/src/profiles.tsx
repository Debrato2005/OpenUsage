import { isProfileView, isSavedProfileQuota } from './contracts';
import { present, presentation, subscribePresentation } from './presentation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountActionRequest } from './account-actions';
import {
  AccountRow,
  AccountsBar,
  AccountsTableHead,
  ProviderBadge,
  groupAccountsByProvider,
  profileProvider,
  sortAccounts,
  USER_KEY_PROVIDERS,
  type AccountSort,
  type AccountsPageView,
} from './accounts/accounts';
import { AccountActivity } from './accounts/activity';
import { ProfileRuntime, type ActivitySnapshot, type QuotaSnapshot } from './accounts/inspector';
import { Button } from './components/ui/button';
import {
  invoke,
  type MonitoringStatus,
  type ProfileHistoryChoice,
  type ProfileProvider,
  type ProfileAuthMode,
  type ProfileRecord,
  type ProfileView,
  type ProviderExecutableApproval,
  type QuotaHistoryEntry,
  type SavedProfileQuota,
} from './contracts';
import type { MonitoringAction } from './monitoring';
import './profile-actions.css';
import './profile-layout.css';
import './accounts/accounts.css';

type Props = {
  active: boolean;
  readingRevision: number;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onCount: (count: number) => void;
  providerApproval: ProviderExecutableApproval | null;
  onProfilesChange?: (profiles: ProfileRecord[]) => void;
  onReadingsChanged?: () => void;
  onSignedOut?: (profileId: string) => void;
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
  | { id: string; action: 'options' | 'rename' | 'restore' | 'row' };

/** Each account matches by itself, so an email never joins two of them (OU-UI-005). */
function matches({ label, returnedEmail }: ProfileRecord, query: string): boolean {
  const words = query.trim().toLocaleLowerCase();
  return [label, returnedEmail].some(text => text?.toLocaleLowerCase().includes(words));
}

function invalidLabel(value: string): boolean {
  if (new TextEncoder().encode(value).length > 1024 || /\p{Cc}/u.test(value)) return true;
  const length = Array.from(value.trim()).length;
  return length < 1 || length > 100;
}

function errorMessage(error: unknown): string {
  const messages: Record<string, string> = {
    invalid_profile_label: 'Use 1 to 100 characters without control characters.',
    invalid_profile_id: 'OpenUsage could not select this profile. Reload profiles and try again.',
    profile_not_found: 'This profile no longer exists. Reload profiles and try again.',
    workspace_locked: 'Unlock your workspace before you manage profiles.',
    profile_unavailable: 'OpenUsage could not complete this profile request. Keep your workspace files, then try again.',
  };
  return typeof error === 'string' && messages[error]
    ? messages[error] : 'OpenUsage could not complete this profile request. Reload profiles and try again.';
}

/** Accounts workspace: sortable accounts table with saved runway tracks, next resets, and selected account inspector. */
export function ProfileManager({
  active,
  readingRevision,
  busy,
  setBusy,
  onCount,
  providerApproval,
  onProfilesChange,
  onReadingsChanged,
  onSignedOut,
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
  const [routes, setRoutes] = useState(false);
  const [newProvider, setNewProvider] = useState<ProfileProvider>('codex');
  const [newAuthMode, setNewAuthMode] = useState<ProfileAuthMode>('device_code');
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [archiveQuery, setArchiveQuery] = useState('');
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [reconnectProfiles, setReconnectProfiles] = useState<Record<string, boolean>>({});
  const [managed, setManaged] = useState<string | null>(null);
  const [providerWorking, setProviderWorking] = useState<Record<string, boolean>>({});
  const [waitSecondsByProfile, setWaitSecondsByProfile] = useState<Record<string, number>>({});
  const [providerRevision, setProviderRevision] = useState<Record<string, number>>({});
  const [cliSignInRequests, setCliSignInRequests] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const [quotaSnapshots, setQuotaSnapshots] = useState<Record<string, QuotaSnapshot>>({});
  const [seededQuotas, setSeededQuotas] = useState<Record<string, { value: SavedProfileQuota | null; seq: number }>>({});
  const pushSeq = useRef(0);
  const [activitySnapshots, setActivitySnapshots] = useState<Record<string, ActivitySnapshot>>({});
  const [historyByProfile, setHistoryByProfile] = useState<Record<string, QuotaHistoryEntry[]>>({});
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [narrowLayout, setNarrowLayout] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 1180px)').matches);
  const [narrowInspectorOpen, setNarrowInspectorOpen] = useState(false);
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
    // Only the part that holds the focus stays open when the window becomes narrow, so the focus never sits in a closed part.
    const change = () => {
      if (media.matches) setNarrowInspectorOpen(!!section.current?.querySelector('[data-account-inspector]')?.contains(document.activeElement));
      setNarrowLayout(media.matches);
    };
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);

  const openedByRow = useRef(false);
  useEffect(() => {
    if (!openedByRow.current) return;
    openedByRow.current = false;
    if (narrowLayout && narrowInspectorOpen) section.current?.querySelector<HTMLElement>('[data-profile-id]:not([hidden]) [data-inspector-close]')?.focus();
  });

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

  useEffect(() => {
    const unlisten = window.__TAURI__?.event?.listen<unknown>('openusage:profiles-created', ({ payload }) => {
      if (!isProfileView(payload)) return;
      const next = present('list_profiles', payload);
      setView(next);
      reportCount.current(next.activeProfiles);
      reportProfiles.current?.(next.profiles);
    });
    return () => { if (unlisten) void unlisten.then(stop => stop()); };
  }, []);

  useEffect(() => {
    const unlisten = window.__TAURI__?.event?.listen<{ view: unknown; readings: unknown[]; routes: boolean }>('openusage:monitoring', ({ payload }) => {
      if (!isProfileView(payload.view)) return;
      const next = present('list_profiles', payload.view);
      setRoutes(payload.routes === true);
      setView(next);
      reportCount.current(next.activeProfiles);
      reportProfiles.current?.(next.profiles);
      if (payload.readings.length) {
        const seq = ++pushSeq.current;
        const snapshots: Record<string, QuotaSnapshot> = {};
        const seeded: Record<string, { value: SavedProfileQuota | null; seq: number }> = {};
        for (const value of payload.readings) {
          if (value && isSavedProfileQuota(value)) {
            snapshots[value.profileId] = { value, loading: false, error: false };
            seeded[value.profileId] = { value, seq };
          }
        }
        setQuotaSnapshots(snapshots);
        setSeededQuotas(seeded);
      }
    });
    return () => { if (unlisten) void unlisten.then(stop => stop()); };
  }, []);

  // The names change with presentation mode. A sign-in that runs here goes on.
  useEffect(() => subscribePresentation(() => {
    setEditing(null);
    if (presentation()) { setQuery(''); setArchiveQuery(''); }
    setView(view => view && present('list_profiles', view));
    void invoke('list_profiles').then(value => {
      if (!mounted.current) return;
      setView(value);
      reportProfiles.current?.(value.profiles);
    }, () => { if (mounted.current) setAttempt(value => value + 1); });
  }), []);

  useEffect(() => {
    if (!active || !routes) return;
    let current = true;
    void invoke('list_profiles').then(value => { if (current) setView(value); }, () => {});
    return () => { current = false; };
  }, [active, routes]);

  const quotasById = Object.fromEntries(Object.entries(quotaSnapshots).map(([id, snap]) => [id, snap.value]));
  const activeProfiles = view ? sortAccounts(view.profiles.filter(profile => !profile.archived), quotasById, sort) : [];
  const providerGroups = view ? groupAccountsByProvider(view.profiles.filter(profile => !profile.archived), quotasById, sort) : [];
  const matchingGroups = providerGroups.map(group => ({ ...group, profiles: group.profiles.filter(profile => matches(profile, query)) })).filter(group => group.profiles.length > 0);
  const matching = matchingGroups.reduce((count, group) => count + group.profiles.length, 0);
  const archivedProfiles = view ? view.profiles.filter(profile => profile.archived) : [];
  const matchingArchived = archivedProfiles.filter(profile => matches(profile, archiveQuery));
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
      ? focusTarget.action === 'row'
        ? section.current?.querySelector<HTMLButtonElement>(`[data-account-row="${CSS.escape(focusTarget.id)}"]`)
        : section.current?.querySelector<HTMLButtonElement>(`[data-profile-id="${CSS.escape(focusTarget.id)}"] [data-profile-action="${focusTarget.action}"]`)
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
      setFailure({ ...context, message: context.target === 'create' && error === 'profile_unavailable'
        ? 'Could not add the account. Check available storage and try again.' : errorMessage(error), invalidLabel: fieldError });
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

  function create(form: HTMLFormElement) {
    if (!checkLabel(label, 'create', null)) return;
    const previousIds = new Set(view?.profiles.map(profile => profile.id) ?? []);
    const selectedProvider = newProvider;
    const field = form.elements.namedItem('apiKey');
    const apiKey = field instanceof HTMLInputElement ? field.value : undefined;
    if (field instanceof HTMLInputElement) field.value = '';
    const authMode: ProfileAuthMode = selectedProvider === 'fixture_api' || USER_KEY_PROVIDERS.includes(selectedProvider) ? 'api_key'
      : selectedProvider === 'fixture_device' || selectedProvider === 'github-copilot' ? 'device_code'
      : selectedProvider === 'codex'
      ? (newAuthMode === 'browser' ? 'browser' : 'device_code')
      : selectedProvider === 'claude' ? 'status_line'
        : selectedProvider === 'antigravity' || selectedProvider === 'kiro' ? 'cli'
          : 'local_only';
    void change(() => invoke('create_profile', { label: label.trim(), provider: selectedProvider, authMode, ...(apiKey && { apiKey }) }), { target: 'create', id: null }, next => {
      const added = next.profiles.filter(profile => !previousIds.has(profile.id));
      setLabel('');
      setQuery('');
      setNewProvider('codex');
      setNewAuthMode('device_code');
      setCreateOpen(false);
      setStatus(`Account added. ${next.activeProfiles} active.`);
      if (added.length === 1) {
        reportSelection.current?.(added[0]!.id);
        setNarrowInspectorOpen(true);
        if (selectedProvider === 'codex') {
          connectingProfile.current = added[0]!.id;
          if (!providerApproval) onConnectAccount?.();
        }
      }
    });
  }

  function closeCreate() {
    setCreateOpen(false);
    createToggle.current?.focus();
  }

  function addAccount() {
    if (createOpen) { closeCreate(); return; }
    setCreateOpen(true);
    setFocusTarget('create');
  }

  function reconnect(profile: ProfileRecord) {
    if (busy || loading || profile.archived) return;
    if (profileProvider(profile) !== 'codex') {
      void refreshCli([profile]);
      return;
    }
    setReconnectProfiles(current => ({ ...current, [profile.id]: true }));
    if (!providerApproval) onConnectAccount?.();
  }

  async function refreshCli(accounts: ProfileRecord[]) {
    for (const { id } of accounts) {
      handleRefreshState(id, true, 0);
      try {
        const result = await invoke('refresh_provider_quota', { profileId: id });
        if (result.profileId !== id || result.quota && result.quota.profileId !== id) throw new Error();
        if (result.quota) handleQuotaSnapshot(id, { value: result.quota, loading: false, error: false });
        handleOperationOutcome(id, result.status === 'saved' ? 'saved' : 'failed');
      } catch {
        handleOperationOutcome(id, 'failed');
      } finally {
        handleRefreshState(id, false, 0);
      }
    }
  }

  function refreshAll() {
    if (busy || loading) return;
    const available = activeProfiles.filter(profile => profile.connectionState === 'connected' &&
      !providerWorking[profile.id] && !monitoring?.profiles.some(s => s.profileId === profile.id && s.readingActive));
    void refreshCli(available.filter(p => profileProvider(p) !== 'codex' && profileProvider(p) !== 'gemini'));
    const eligible = available.filter(profile =>
      profileProvider(profile) === 'codex' && (waitSecondsByProfile[profile.id] ?? 0) === 0,
    );
    if (eligible.length === 0) return;
    setReconnectProfiles(current => {
      const next = { ...current };
      for (const item of eligible) next[item.id] = true;
      return next;
    });
    if (!providerApproval) onConnectAccount?.();
  }

  useEffect(() => {
    if (!active) setNarrowInspectorOpen(false);
  }, [active]);

  useEffect(() => {
    if (!requestedAction || handledAction.current === requestedAction.sequence || busy || loading || !view) return;
    handledAction.current = requestedAction.sequence;
    onActionHandled?.(requestedAction.sequence);
    if (requestedAction.kind === 'add') {
      setPageView('accounts');
      setNarrowInspectorOpen(false);
      setNewProvider(requestedAction.provider ?? 'codex');
      setCreateOpen(true);
      setFocusTarget('create');
      return;
    }
    const profile = view.profiles.find(item => item.id === requestedAction.profileId && (!item.archived || requestedAction.kind === 'manage' || requestedAction.kind === 'usage'));
    if (!profile) return;
    reportSelection.current?.(profile.id);
    if (requestedAction.kind === 'usage') { setPageView('accounts'); setNarrowInspectorOpen(true); return; }
    if (requestedAction.kind !== 'refresh') setNarrowInspectorOpen(true);
    if (requestedAction.kind === 'signin') {
      if (profileProvider(profile) !== 'codex') {
        if (profileProvider(profile) !== 'fixture_api' && !USER_KEY_PROVIDERS.includes(profileProvider(profile))) {
          setCliSignInRequests(current => ({ ...current, [profile.id]: (current[profile.id] ?? 0) + 1 }));
        }
        return;
      }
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
      setStatus(`Profile renamed. ${next.activeProfiles} active.`);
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
    setStatus(known ? `Profile ${history === 'archive' ? 'archived' : 'history deleted'}. ${next.activeProfiles} active.` : 'Profiles reloaded.');
    setManaged(null); setFailure(null);
    setProviderWorking(current => { const copy = { ...current }; delete copy[profile.id]; return copy; });
    const remaining = next.profiles.filter(item => !item.archived);
    const adjacent = remaining.find(item => item.id === profile.id) ?? remaining[Math.min(Math.max(index, 0), remaining.length - 1)];
    reportSelection.current?.(adjacent?.id ?? null);
    setNarrowInspectorOpen(false);
    setFocusTarget(adjacent ? { id: adjacent.id, action: narrowLayout ? 'row' : 'options' } : 'create');
  }

  function restoreProfile(profile: ProfileRecord) {
    void change(() => invoke('set_profile_archived', { id: profile.id, archived: false }), { target: 'row', id: profile.id }, next => {
      setStatus(`Profile restored. ${next.activeProfiles} active.`);
      setQuery('');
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
    onSignedOut?.(profileId);
    setView(next); reportCount.current(next.activeProfiles); reportProfiles.current?.(next.profiles);
    reportReading.current?.(); reportRefresh.current?.(profileId, false, 0);
    setProviderRevision(value => ({ ...value, [profileId]: (value[profileId] ?? 0) + 1 }));
    setManaged(null); setStatus('Disconnected. Saved readings and history remain available.');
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
    setQuotaSnapshots(current => {
      const existing = current[profileId];
      const value = snapshot.loading && !snapshot.value && !snapshot.error && existing?.value
        ? existing.value : snapshot.value;
      return { ...current, [profileId]: { ...snapshot, value } };
    });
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

  const selectAccount = (profileId: string) => {
    openedByRow.current = narrowLayout;
    reportSelection.current?.(profileId);
    setNarrowInspectorOpen(true);
  };

  const viewUsage = (profileId: string) => {
    reportSelection.current?.(profileId);
    setUsageOwn(true);
    setPageView('activity');
  };

  const quickSignIn = (profileId: string) => {
    const target = view?.profiles.find(profile => profile.id === profileId);
    reportSelection.current?.(profileId);
    setNarrowInspectorOpen(true);
    if (target && profileProvider(target) !== 'codex') {
      if (profileProvider(target) === 'fixture_api' || USER_KEY_PROVIDERS.includes(profileProvider(target))) return;
      const button = section.current?.querySelector<HTMLButtonElement>(`[data-provider-login="${CSS.escape(profileId)}"]`);
      if (button && !button.disabled && button.getClientRects().length && !button.closest('[hidden]')) {
        button.click();
      } else {
        setCliSignInRequests(current => ({ ...current, [profileId]: (current[profileId] ?? 0) + 1 }));
      }
      return;
    }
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
    setNarrowInspectorOpen(false);
    if (selectedId) {
      requestAnimationFrame(() => {
        section.current?.querySelector<HTMLButtonElement>(`[data-account-row="${CSS.escape(selectedId)}"]`)?.focus();
      });
    }
  };

  const activeCount = view?.activeProfiles ?? 0;
  const capacityText = view ? `${activeCount} active` : loading ? 'Loading profiles…' : 'Profiles unavailable';
  const canRefreshAll = activeProfiles.some(profile => profile.connectionState === 'connected' && (waitSecondsByProfile[profile.id] ?? 0) === 0);
  const refreshingAny = activeProfiles.some(profile => !!providerWorking[profile.id]);
  const statusText = loading ? 'Loading profiles…' : saving ? 'Saving profile changes…' : status;
  const inspectorHiddenOnNarrow = narrowLayout && !narrowInspectorOpen;

  return <section
    ref={section}
    className="deck accounts accounts-section"
    aria-labelledby="accounts-heading"
    aria-busy={busy || loading}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (createOpen && event.target instanceof Node && section.current?.querySelector('#profile-add-panel')?.contains(event.target)) {
        event.preventDefault();
        closeCreate();
      } else if (narrowLayout && narrowInspectorOpen && !editing) {
        event.preventDefault();
        closeNarrowInspector();
      }
    }}
  >
    <h2 id="accounts-heading" className="sr-only">Accounts</h2>
    <AccountsBar
      pageView={pageView}
      onPageView={next => { setUsageOwn(false); setPageView(next); }}
      sort={sort}
      onSort={setSort}
      loading={loading}
      busy={busy}
      canRefreshAll={canRefreshAll}
      refreshingAny={refreshingAny}
      onRefreshAll={refreshAll}
      createOpen={createOpen}
      onToggleCreate={addAccount}
      onAddAccount={addAccount}
      createToggleRef={createToggle}
      routes={routes}
      provider={newProvider}
      onProviderChange={next => {
        setNewProvider(next);
        if (next === 'codex') setNewAuthMode('device_code');
      }}
      authMode={newAuthMode}
      onAuthModeChange={setNewAuthMode}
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
        {activeProfiles.length > 0 && <div className="accounts-find">
          <input type="search" aria-label="Find account" placeholder="Find account" autoComplete="off" spellCheck={false} value={query} onChange={event => setQuery(event.target.value)} />
          <span role="status">{query.trim() && `${matching} of ${activeProfiles.length}`}</span>
        </div>}
        <div className="accounts-scroll">
          {matching > 0 && <AccountsTableHead />}
          {activeProfiles.length > 0 && matching === 0 && <p className="accounts-none">No matching accounts</p>}
          {matchingGroups.map(group => <section key={group.provider} data-accounts-provider-group={group.provider} aria-label={`${group.provider} accounts`}>
            {providerGroups.length > 1 && <div className="accounts-provider-head"><ProviderBadge provider={group.provider} /><span>{group.profiles.length}</span></div>}
            <ul className="accounts-rows" aria-label={`${group.provider} accounts`}>
              {group.profiles.map((profile, index) => <AccountRow
                key={profile.id}
                profile={profile}
                quota={quotasById[profile.id]}
                history={historyByProfile[profile.id]}
                selected={selectedId === profile.id}
                working={!!providerWorking[profile.id]}
                queue={monitoring?.profiles.find(item => item.profileId === profile.id)?.queue}
                busy={busy || loading || !!monitoring?.profiles.find(item => item.profileId === profile.id)?.readingActive}
                nowSec={nowSec}
                onSelect={() => selectAccount(profile.id)}
                onQuickSignIn={() => quickSignIn(profile.id)}
                onKeyMove={direction => moveRowFocus(group.profiles, index, direction)}
              />)}
            </ul>
          </section>)}
          {view && activeProfiles.length === 0 && <div className="accounts-empty">
            <h2>{archivedProfiles.length > 0 ? 'No active accounts' : 'No accounts'}</h2>
            <Button type="button" className="primary-button" disabled={busy || loading} onClick={addAccount}>Add account</Button>
          </div>}
          {view && archivedProfiles.length > 0 && <details
            className="accounts-archived archived-profiles"
            open={archivedOpen}
            onToggle={event => setArchivedOpen(event.currentTarget.open)}
          >
            <summary>Archived profiles ({archivedProfiles.length})</summary>
            <input type="search" aria-label="Find archived account" placeholder="Find archived account"
              value={archiveQuery} onChange={event => setArchiveQuery(event.target.value)} />
            {!matchingArchived.length && <p role="status">No matching accounts</p>}
            <ul className="accounts-rows" aria-label="Archived profiles">
              {matchingArchived.map((profile, index) => <AccountRow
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
                onKeyMove={direction => moveRowFocus(matchingArchived, index, direction)}
              />)}
            </ul>
          </details>}
        </div>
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
            activeProfiles={activeProfiles}
            nowSec={nowSec}
            selected={selectedId === profile.id}
            active={active}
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
            monitoringUnavailable={monitoringUnavailable}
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
            onCliQuotaUpdated={(id, quota) => handleQuotaSnapshot(id, { value: quota, loading: false, error: false })}
            cliSignInRequest={cliSignInRequests[profile.id] ?? 0}
            seededQuota={seededQuotas[profile.id]}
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
          {!connectionPreparing && !connectionError && <p>No account selected</p>}
        </div>}
      </aside>
    </div>
  </section>;
}
