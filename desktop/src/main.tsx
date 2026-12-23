import { DetailProvider } from './detail-panel';
import { TimeDisplay, TimeSettings } from './time-display';
import openusageLogo from './assets/openusage-logo.png';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Checkbox } from './components/ui/checkbox';
import { Field, FieldLabel } from './components/ui/field';
import { GeneralSettings } from './settings/general';
import { TraySettings, trayTile } from './settings/tray';
import type { TrayState } from './tray-contract';
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DesktopUnavailable, invoke, type BackupReceipt, type Bootstrap, type Theme, type NotificationPreferences, type ProviderExecutableApproval, type ProfileRecord, type PrivateSyncView } from './contracts';
import { LocalLogConsentDialog, LocalLogSettings, ScanLogsButton, orderedTools, usedTools, useLocalLogs, useLogScan, useToolUsage } from './local-logs';
import { ProfileManager } from './profiles';
import { BackupInspection } from './backup-inspection';
import { DataExport } from './data-export';
import { ApplicationExport } from './application-export';
import { LocalDataDeletion } from './local-data-deletion';
import { CheckpointRecovery } from './checkpoint-recovery';
import { AlertHistory } from './alert-history';
import { AccountSettings } from './settings/accounts';
import { PrivacySummary } from './settings/privacy';
import { projectsChanged, readProjectSwitches, useProjectSwitches } from './projects/store';
import { WebsiteSettings, websiteTile } from './settings/website';
import { ResetNotifications } from './reset-notifications';
import { ProviderSettings } from './provider';
import { Overview } from './overview';
import type { AccountAction, AccountActionRequest } from './account-actions';
// The styles of these pages build on the styles of Overview, so they come after it.
import { Rank } from './rank/rank';
import { useMonitoring } from './monitoring';
import { providerFailure } from './provider-errors';
import { SettingsBoard, SettingsPane, type SettingsPaneId, useAccountsTile, connection as connectionTile, data as dataTile, general as generalTile, notifications as notificationsTile, privacy as privacyTile, tools as toolsTile } from './settings/board';
import './styles.css';
import './workspace-layout.css';
import './dialog.css';
import './noir.css';

type Startup = { kind: 'loading' } | { kind: 'desktop'; data: Bootstrap }
  | { kind: 'unavailable' } | { kind: 'failed' };

function App() {
  const [startup, setStartup] = useState<Startup>({ kind: 'loading' });
  const actionSequence = useRef(0);
  const [accountAction, setAccountAction] = useState<AccountActionRequest | null>(null);
  const handledAccountAction = useCallback((sequence: number) => setAccountAction(current => current?.sequence === sequence ? null : current), []);
  const [displayScale, setDisplayScale] = useState(100);
  const [scaleBusy, setScaleBusy] = useState(false);
  const [scaleError, setScaleError] = useState(false);
  useEffect(() => { let current = true; void invoke('get_display_scale').then(value => { if (current) setDisplayScale(value.percent); }).catch(() => {}); return () => { current = false; }; }, []);
  const [view, setView] = useState<WorkspaceView>('overview');
  const [settingsPane, setSettingsPane] = useState<SettingsPaneId | null>(null);
  const [alertPreferences, setAlertPreferences] = useState<NotificationPreferences | null>(null);
  const [trayState, setTrayState] = useState<TrayState | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null);
  const manualRefreshes = useRef(new Set<string>());
  const [accountMessage, setAccountMessage] = useState<{ profileId: string; outcome: 'saved' | 'failed' } | null>(null);
  const reportAccountOperation = useCallback((event: { profileId: string; outcome: 'saved' | 'failed' }) => {
    if (manualRefreshes.current.delete(event.profileId)) setAccountMessage(event);
  }, []);
  const [profiles, setProfiles] = useState<ProfileRecord[]>([]);
  const [readingRevision, setReadingRevision] = useState(0);
  const updateProfiles = useCallback((value: ProfileRecord[]) => setProfiles(value), []);
  const readingsChanged = useCallback(() => setReadingRevision(n => n + 1), []);
  const [theme, setTheme] = useState<Theme>('system');
  const [attempt, setAttempt] = useState(0);
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [themeFocusPending, setThemeFocusPending] = useState(false);
  const themeControl = useRef<HTMLButtonElement>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [backupAction, setBackupAction] = useState<'create' | 'inspect' | 'recover' | null>(null);
  const [backupRecords, setBackupRecords] = useState(false);
  const [backupNames, setBackupNames] = useState(false), namesOffered = useProjectSwitches(startup.kind === 'desktop' && startup.data.storage === 'ready' && view === 'settings') !== null;
  const [backupPassword, setBackupPassword] = useState('');
  const [backupConfirmation, setBackupConfirmation] = useState('');
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupErrorField, setBackupErrorField] = useState<'backup-password' | 'backup-confirmation' | null>(null);
  const [backupReceipt, setBackupReceipt] = useState<BackupReceipt | null>(null);
  const backupToggle = useRef<HTMLButtonElement>(null);
  const [profileRevision, setProfileRevision] = useState(0);
  const [providerApproval, setProviderApproval] = useState<ProviderExecutableApproval | null>(null);
  const [websiteView, setWebsiteView] = useState<PrivateSyncView | null>(null);
  const [connectionRequest, setConnectionRequest] = useState(0);
  const preparedRequest = useRef(0);
  const connectionGeneration = useRef(0);
  const [connectionPreparing, setConnectionPreparing] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  useEffect(() => () => { connectionGeneration.current += 1; }, []);
  useEffect(() => {
    if (!connectionRequest || connectionRequest === preparedRequest.current || busy || providerApproval) return;
    preparedRequest.current = connectionRequest;
    const generation = connectionGeneration.current;
    setBusy(true); setConnectionPreparing(true); setConnectionError(null);
    void invoke('prepare_provider_connection').then(value => {
      if (generation === connectionGeneration.current) setProviderApproval(value);
    }).catch(error => {
      if (generation === connectionGeneration.current) setConnectionError(error === 'provider_source_unverified' || error === 'stale_provider_approval'
        ? 'OpenUsage could not verify its OpenAI companion. Check the application installation or open Connection details.'
        : providerFailure(error));
    }).finally(() => {
      if (generation === connectionGeneration.current) { setConnectionPreparing(false); setBusy(false); }
    });
  }, [connectionRequest, busy, providerApproval]);
  const updateProfileCount = useCallback((count: number) => {
    setStartup(current => current.kind === 'desktop' && current.data.storage === 'ready'
      ? { ...current, data: { ...current.data, activeProfiles: count } } : current);
  }, []);
  const refreshRestoredWorkspace = useCallback(async () => {
    connectionGeneration.current += 1;
    setConnectionPreparing(false); setConnectionError(null);
    const updated = await invoke('bootstrap');
    setStartup({ kind: 'desktop', data: updated });
    setTheme(updated.theme);
    setProfileRevision(value => value + 1);
    setProfiles([]);
    setAccountAction(null);
    setSelectedAccount(null); manualRefreshes.current.clear(); setAccountMessage(null);
    setReadingRevision(value => value + 1);
    projectsChanged({ hide: true });
    await readProjectSwitches();
  }, []);

  const applyLocalDataState = useCallback((updated: Bootstrap) => {
    setStartup({ kind: 'desktop', data: updated });
    setTheme(updated.theme);
    if (updated.storage === 'ready') return;
    connectionGeneration.current += 1;
    preparedRequest.current = 0;
    setConnectionRequest(0); setConnectionPreparing(false); setConnectionError(null); setProviderApproval(null);
    setProfiles([]); setProfileRevision(value => value + 1); setReadingRevision(value => value + 1);
    setAccountAction(null); setSelectedAccount(null);
    manualRefreshes.current.clear(); setAccountMessage(null);
    setBackupAction(null); setBackupReceipt(null); setBackupRecords(false); setBackupError(null);
    setBackupPassword(''); setBackupConfirmation('');
    setOperationError(null); setPrivacy(false); setView('overview');
  }, []);

  useEffect(() => {
    let cancelled = false;
    void invoke('bootstrap').then(data => {
      if (!cancelled) { setStartup({ kind: 'desktop', data }); setTheme(data.theme); }
    }).catch((error: unknown) => {
      if (!cancelled) setStartup({ kind: error instanceof DesktopUnavailable ? 'unavailable' : 'failed' });
    });
    return () => { cancelled = true; };
  }, [attempt]);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    if (busy || !themeFocusPending || !themeControl.current) return;
    const trigger = themeControl.current;
    const restoreWhenEnabled = () => {
      if (trigger.disabled) return;
      if (document.activeElement === document.body) trigger.focus({ preventScroll: true });
      setThemeFocusPending(false);
    };
    // The composite control can commit its enabled state after this effect.
    const observer = new MutationObserver(restoreWhenEnabled);
    observer.observe(trigger, { attributes: true, attributeFilter: ['disabled'] });
    restoreWhenEnabled();
    return () => observer.disconnect();
  }, [busy, themeFocusPending]);
  useEffect(() => { if (backupReceipt) backupToggle.current?.focus(); }, [backupReceipt]);
  useEffect(() => {
    if (!busy && backupError && backupErrorField) document.getElementById(backupErrorField)?.focus();
  }, [busy, backupError, backupErrorField]);

  const data = startup.kind === 'desktop' ? startup.data : null;
  const backupOpen = backupAction === 'create';
  const ready = data?.storage === 'ready';
  useEffect(() => {
    if (ready) invoke('load_private_sync').then(setWebsiteView, () => {});
  }, [ready]);
  const monitoring = useMonitoring(ready, profileRevision, readingsChanged);
  const recovery = data?.storage === 'recovery_required';
  const deletionPending = recovery && data?.storageIssue === 'local_deletion_incomplete';
  const [readyLogs, setReadyLogs] = useLocalLogs(ready, view);
  const logScan = useLogScan(setReadyLogs);
  // Refresh local views and status immediately when Rust's background scanner finishes (OU-UI-031).
  useEffect(() => {
    if (!ready) return;
    const listen = window.__TAURI__?.event?.listen;
    if (!listen) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen('openusage:scanned', event => {
      if (!active) return;
      void invoke('load_local_logs').then(next => { if (active) setReadyLogs(next); }, () => {});
      if (event?.payload !== false) window.dispatchEvent(new Event('openusage:scanned'));
    }).then(fn => {
      if (active) {
        unlisten = fn;
        // Pick up any background scan that finished while the web view was loading.
        window.dispatchEvent(new Event('openusage:scanned'));
      } else fn();
    }).catch(() => {});
    return () => { active = false; unlisten?.(); };
  }, [ready, setReadyLogs]);
  const toolUsage = useToolUsage(ready && view === 'settings' ? readyLogs : null);
  const accountsTile = useAccountsTile(profiles, readingRevision, ready && view === 'settings' && !settingsPane);
  const setupWorkspace = () => invoke('setup_workspace', {});
  // Launch needs no input: OpenUsage creates its workspace at once (SC-032).
  // After local data deletion in the same session, the button waits for the user.
  const setupAttempt = useRef(-1);
  useEffect(() => {
    if (startup.kind !== 'desktop' || setupAttempt.current === attempt) return;
    setupAttempt.current = attempt;
    if (startup.data.storage === 'setup_required') void updateWorkspace(setupWorkspace);
  }, [startup, attempt]);
  // Detected tools are read by default, and Settings turns a tool off (SC-032, OU-LOG-002).
  // The Local logs dialog appears only when this save fails.
  const [consentFailed, setConsentFailed] = useState(false);
  const consentSaving = useRef(false);
  useEffect(() => {
    if (!ready || !readyLogs?.consentRequired || consentFailed || consentSaving.current) return;
    consentSaving.current = true;
    void invoke('save_local_log_consent', { tools: orderedTools(readyLogs.tools.filter(t => t.detected).map(t => t.tool)) })
      .then(setReadyLogs).catch(() => setConsentFailed(true)).finally(() => { consentSaving.current = false; });
  }, [ready, readyLogs, consentFailed, setReadyLogs]);

  async function updateWorkspace(operation: () => Promise<Bootstrap>) {
    setBusy(true);
    setOperationError(null);
    try {
      const updated = await operation();
      setStartup({ kind: 'desktop', data: updated });
      setTheme(updated.theme);
    } catch (error: unknown) {
      const messages: Record<string, string> = {
        workspace_in_use: 'OpenUsage already uses this workspace in another window. Close that window, then try again.',
        workspace_locked: 'Unlock your workspace before you save changes.',
        already_initialized: 'This workspace already exists. Check its current state before you continue.',
      };
      setOperationError(typeof error === 'string' && messages[error]
        ? messages[error] : 'OpenUsage could not complete this change. Keep your workspace files, then try again.');
    } finally {
      setBusy(false);
    }
  }

  function changeTheme(next: Theme) {
    if (ready) {
      void updateWorkspace(() => invoke('set_theme', { theme: next })).then(() => {
        setThemeFocusPending(true);
      });
    } else {
      setTheme(next);
    }
  }

  async function saveBackup() {
    if (!backupRecords) return;
    if (backupPassword !== backupConfirmation) {
      setBackupError('The passwords do not match.');
      setBackupErrorField('backup-confirmation');
      return;
    }
    setBusy(true);
    setBackupError(null);
    setBackupErrorField(null);
    setBackupReceipt(null);
    try {
      setBackupReceipt(await invoke('create_backup', { password: backupPassword, ...(namesOffered && backupNames && { includeProjectNames: true }) }));
      setBackupAction(null);
      setBackupRecords(false);
      setBackupNames(false);
    } catch (error: unknown) {
      const messages: Record<string, string> = {
        passphrase_too_short: 'Use a backup password with at least 12 characters.',
        passphrase_too_long: 'Use a shorter backup password.',
        insufficient_space: 'There is not enough free space for a verified backup. Free space in your Downloads folder, then try again.',
        workspace_locked: 'Unlock your workspace before you save a backup.',
      };
      setBackupError(typeof error === 'string' && messages[error]
        ? messages[error] : 'OpenUsage could not save the backup. Keep your workspace files, then try again.');
      if (error === 'passphrase_too_short' || error === 'passphrase_too_long') setBackupErrorField('backup-password');
    } finally {
      setBackupPassword('');
      setBackupConfirmation('');
      setBusy(false);
    }
  }
  function toggleBackup(action: 'create' | 'inspect' | 'recover') {
    setBackupAction(current => current === action ? null : action);
    setBackupPassword('');
    setBackupConfirmation('');
    setBackupNames(false);
    setBackupError(null);
  }
  const message = startup.kind === 'loading' ? 'Checking local storage…'
    : startup.kind === 'unavailable' ? 'OpenUsage needs its desktop application'
    : startup.kind === 'failed' ? 'OpenUsage could not read its local state'
    : deletionPending ? 'Finish deleting local data' : recovery ? 'Your local data needs recovery'
    : data?.storage === 'locked' ? 'Welcome back' : 'Welcome to OpenUsage';
  const recoveryMessage = deletionPending ? 'Local deletion did not finish. Confirm again to remove the remaining OpenUsage account data.'
    : data?.storageIssue === 'workspace_in_use'
    ? 'Another OpenUsage window uses this workspace. Close that window, then check the workspace again.'
    : data?.storageIssue === 'missing_database'
    ? 'The protected key exists, but its database is missing. Keep your database and key files. Recover your original encrypted database before you try again.'
    : 'OpenUsage cannot open the existing database. Keep your database and key files. Recover the original database and its protected key before you try again.';

  function navigate(next: WorkspaceView) {
    setView(next);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function requestAccountAction(action: AccountAction) {
    if (action.kind === 'refresh') { manualRefreshes.current.add(action.profileId); setAccountMessage(null); setAccountAction({ ...action, sequence: ++actionSequence.current }); return; }
    setSelectedAccount(action.kind === 'add' ? null : action.profileId);
    setAccountAction({ ...action, sequence: ++actionSequence.current });
    navigate('accounts');
  }
  async function changeScale(percent: number) {
    if (scaleBusy) return;
    setScaleBusy(true); setScaleError(false);
    try { setDisplayScale((await invoke('set_display_scale', { percent })).percent); }
    catch { setScaleError(true); }
    finally { setScaleBusy(false); }
  }
  const scaleAlert = scaleError && <p id="display-scale-error" role="alert" className="operation-error">Display size could not be saved. Try again.</p>;
  const generalOpen = ready && view === 'settings' && settingsPane === 'general';
  const monitoringQuiet = !monitoring.unavailable && (!monitoring.status || monitoring.status.state === 'running');
  const overviewNotices = <>
    {ready && view === 'overview' && connectionError && <div className="account-refresh-feedback" role="alert" data-overview-connection-error><p>{connectionError}</p><Button variant="outline" onClick={() => { setSettingsPane('connection'); navigate('settings'); }}>Connection details</Button><Button variant="ghost" onClick={() => setConnectionError(null)}>Dismiss</Button></div>}
    {ready && view === 'overview' && accountMessage && <div className="account-refresh-feedback" role={accountMessage.outcome === 'failed' ? 'alert' : 'status'} data-account-refresh-message><p>{profiles.find(profile => profile.id === accountMessage.profileId)?.label ?? 'Account'}: {accountMessage.outcome === 'saved' ? 'Readings updated.' : 'Could not finish refreshing. Saved readings are still available.'}</p>{accountMessage.outcome === 'failed' && <Button variant="outline" onClick={() => requestAccountAction({ kind: 'manage', profileId: accountMessage.profileId })}>View account details</Button>}<Button variant="ghost" aria-label="Dismiss account update" onClick={() => setAccountMessage(null)}>Dismiss</Button></div>}
  </>;
  const titles = { overview: 'Overview', accounts: 'Accounts', rank: 'Rank', settings: 'Settings' };
  const settingsStates = {
    general: generalTile(theme, displayScale), accounts: accountsTile,
    tools: toolsTile(usedTools(readyLogs, toolUsage), readyLogs?.tools.map(t => t.tool) ?? [], toolUsage === 'loading'),
    notifications: notificationsTile(alertPreferences), tray: trayTile(trayState),
    data: dataTile(backupReceipt !== null), connection: connectionTile(providerApproval !== null), website: websiteTile(websiteView), privacy: privacyTile(data?.keyProtection ?? 'unavailable'),
  };
  const privacyControls = <>
    <Button variant="ghost" className={`row-disclosure ${ready ? 'settings-privacy' : 'onboarding-privacy'}`} onClick={() => setPrivacy(!privacy)} aria-expanded={privacy} aria-controls="privacy-details">Privacy details</Button>
    {privacy && <section className="privacy-details" id="privacy-details" aria-labelledby="privacy-heading"><h2 id="privacy-heading">Privacy and local storage</h2><p>OpenUsage has no hosted account or telemetry. Account connections require your approval. Provider credentials stay with Codex.</p><p>Encrypted storage protects application records. It does not encrypt provider credential files or operating-system swap.</p><p>Codex handles approved sign-in requests, connection checks, and readings. Monitoring runs only while OpenUsage is open and your workspace is unlocked.</p><p>OpenUsage reads token counts from the local logs of {ready ? 'enabled tools' : 'the tools you choose'} and never saves prompts, responses, or code. Its bundled ccusage reader (MIT License, github.com/ryoppippi/ccusage, modified with OpenUsage patches at github.com/Debrato2005/OpenUsage/tree/main/patches/ccusage) runs with your user rights and is not sandboxed.</p></section>}
  </>;
  return <TimeDisplay ready={ready} revision={profileRevision}><DetailProvider><div className={`app-shell${ready ? '' : ' onboarding-shell'}`}>
    <a className="skip-link" href="#main">Skip to dashboard</a>
    <header className="workspace-header" hidden={!ready}>
      <a className="brand" href="#main" onClick={() => navigate('overview')} aria-label="OpenUsage dashboard"><span className="brand-wordmark"><img src={openusageLogo} alt="OpenUsage" /></span></a>
      <nav className="workspace-nav" aria-label="Main">{(Object.keys(titles) as WorkspaceView[]).map(name => <a key={name} href={`#${name}`} data-workspace-nav={name} aria-current={view === name ? 'page' : undefined} onClick={event => { event.preventDefault(); if (name === 'settings') setSettingsPane(null); navigate(name); }}><NavIcon view={name} /><span>{titles[name]}</span></a>)}</nav>
      <div id="workspace-tools" className="workspace-tools" />
      {ready && <div className="workspace-appearance"><button type="button" className="repository-star" aria-label="Star OpenUsage on GitHub" onClick={() => { void invoke('open_repository_page').catch(() => undefined); }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z" /></svg>Star on GitHub</button><span className={monitoringQuiet ? 'sr-only' : 'status-pill'} data-global-monitoring={!monitoring.unavailable ? monitoring.status?.state : undefined}><span className="status-dot" aria-hidden="true" />{monitoring.unavailable ? 'Monitoring status unavailable' : monitoring.status ? `Monitoring ${monitoring.status.state}` : 'Loading monitoring status…'}</span></div>}
    </header>
    <div className="workspace">
      {!ready && <header className="onboarding-header"><a className="brand" href="#main" aria-label="OpenUsage"><span className="brand-wordmark"><img src={openusageLogo} alt="OpenUsage" /></span></a></header>}
      <main id="main" tabIndex={-1}>
        {ready && <div className="page-heading"><h1>{titles[view]}</h1></div>}
        {!generalOpen && scaleAlert}
        {!ready && <section className="startup-panel" data-storage={data?.storage ?? startup.kind} aria-labelledby="startup-heading" aria-busy={startup.kind === 'loading' || busy}>
          <div className="startup-content"><h1 id="startup-heading" role="status">{message}</h1>
            {(startup.kind === 'unavailable' || startup.kind === 'failed' || recovery) && <p>{startup.kind === 'unavailable' ? 'This browser view cannot access encrypted storage or connect an account. Open the desktop application to continue.'
              : startup.kind === 'failed' ? 'Restart the desktop application, then try again. Your existing database stays unchanged.'
              : recoveryMessage}</p>}
            {(startup.kind === 'failed' || startup.kind === 'unavailable') && <Button className="primary-button" onClick={() => { setStartup({ kind: 'loading' }); setAttempt(n => n + 1); }}>Check desktop connection</Button>}
            {startup.kind === 'desktop' && data?.storage === 'setup_required' && <Button className="primary-button" disabled={busy} onClick={() => { void updateWorkspace(setupWorkspace); }}>{busy ? 'Creating workspace…' : 'Create private workspace'}</Button>}
            {data?.storage === 'locked' && <p className="development-note">Unlock your system key store, then check the workspace again.</p>}
            {(recovery || data?.storage === 'locked') && <Button className="primary-button" disabled={busy} onClick={() => { setOperationError(null); setStartup({ kind: 'loading' }); setAttempt(n => n + 1); }}>Check workspace</Button>}
            {operationError && <p id="workspace-error" className="operation-error" role="alert">{operationError}</p>}
          </div>
        </section>}
        {ready && operationError && <p id="workspace-error" className="operation-error" role="alert">{operationError}</p>}
        {ready && readyLogs?.consentRequired && consentFailed && <LocalLogConsentDialog view={readyLogs} busy={busy} onSaved={setReadyLogs} />}
        {deletionPending && <LocalDataDeletion key="pending" pending busy={busy} setBusy={setBusy} onChanged={applyLocalDataState} />}
        {!ready && privacyControls}
        {ready && <section data-workspace-view="overview" hidden={view !== 'overview'} inert={view !== 'overview'} aria-label="Overview"><Overview scanButton={<ScanLogsButton scan={logScan} disabled={busy} />} key={profileRevision} notices={overviewNotices} active={view === 'overview'} profiles={profiles} revision={readingRevision} monitoring={monitoring.status} onAccounts={() => { setSelectedAccount(null); navigate('accounts'); }} onOpenAccount={profileId => { setSelectedAccount(profileId); navigate('accounts'); }} onAccountAction={requestAccountAction} connections={readyLogs?.connections ?? []} busy={busy} expectedProfiles={data?.activeProfiles ?? 0} /></section>}
        {ready && <section data-workspace-view="accounts" hidden={view !== 'accounts'} inert={view !== 'accounts'} aria-label="Accounts">
          <ProfileManager key={profileRevision} active={view === 'accounts'} readingRevision={readingRevision} localLogs={readyLogs} selectedProfileId={selectedAccount} onSelectProfile={setSelectedAccount} onAccountOperation={reportAccountOperation} busy={busy} setBusy={setBusy} onCount={updateProfileCount} requestedAction={accountAction} onActionHandled={handledAccountAction} providerApproval={providerApproval} onProfilesChange={updateProfiles} onReadingsChanged={readingsChanged} monitoring={monitoring.status} monitoringUnavailable={monitoring.unavailable} onMonitoringAction={monitoring.action} onConnectAccount={() => setConnectionRequest(value => value + 1)} connectionPreparing={connectionPreparing} connectionError={connectionError} onRetryConnection={() => setConnectionRequest(value => value + 1)} onOpenSettings={pane => { setSettingsPane(pane); navigate('settings'); }} />
        </section>}
        {ready && <section data-workspace-view="rank" hidden={view !== 'rank'} inert={view !== 'rank'} aria-label="Rank">{view === 'rank' && <Rank busy={busy} />}</section>}
        <section data-workspace-view="settings" hidden={!ready || view !== 'settings'} inert={!ready || view !== 'settings'} aria-label="Workspace settings">
        {ready && <SettingsBoard open={settingsPane} onOpen={setSettingsPane} active={view === 'settings'} states={settingsStates}>
            <SettingsPane id="general" open={settingsPane}>
              <GeneralSettings theme={theme} themeControl={themeControl} busy={busy} onThemeChange={changeTheme}
                scale={displayScale} scaleBusy={scaleBusy} scaleAlert={generalOpen && scaleAlert} onScaleChange={changeScale} />
            </SettingsPane>
            <SettingsPane id="time" open={settingsPane}><TimeSettings active={view === 'settings' && settingsPane === 'time'} /></SettingsPane>
            <SettingsPane id="accounts" open={settingsPane}>
              {view === 'settings' && <AccountSettings profiles={profiles} active={settingsPane === 'accounts'}
                revision={readingRevision} profileRevision={profileRevision} busy={busy} setBusy={setBusy}
                onAccount={requestAccountAction} onManage={() => { setSelectedAccount(null); navigate('accounts'); }} />}
            </SettingsPane>
            <SettingsPane id="tools" open={settingsPane}>{view === 'settings' && <LocalLogSettings view={readyLogs} usage={toolUsage} scan={logScan} busy={busy} setBusy={setBusy} onSaved={setReadyLogs} />}</SettingsPane>
            <SettingsPane id="notifications" open={settingsPane}>
                {view === 'settings' && <ResetNotifications onLoaded={setAlertPreferences} profiles={profiles} revision={String(profileRevision)} busy={busy} setBusy={setBusy} />}
                <AlertHistory revision={`${profileRevision}:${readingRevision}`} onViewUsage={profileId => requestAccountAction({ kind: 'usage', profileId })} onViewAccount={profileId => requestAccountAction({ kind: 'manage', profileId })} />
            </SettingsPane>
            <SettingsPane id="tray" open={settingsPane}><TraySettings active={view === 'settings'} onState={setTrayState} /></SettingsPane>
            <SettingsPane id="data" open={settingsPane}>
                <section className="backup-panel" aria-labelledby="backup-heading">
                  <h2 className="archive-heading" id="backup-heading">Encrypted backups</h2>
                  <div className="archive-row">
                    <div><h3>Workspace records</h3><p>Protected by a separate password. Provider credentials are excluded.</p></div>
                    <Button ref={backupToggle} variant="outline" className="secondary-button" disabled={busy} onClick={() => toggleBackup('create')} aria-expanded={backupOpen} aria-controls="backup-form">{backupOpen ? 'Hide backup form' : 'Create a backup'}</Button>
                  </div>
                  {backupOpen && <form id="backup-form" className="unlock-form backup-form" onSubmit={event => { event.preventDefault(); void saveBackup(); }}>
                    <p id="backup-records-help">Application records can include account names, email addresses, and activity. Provider credentials and local evidence are excluded.</p>
                    <Field disabled={busy}><FieldLabel className="backup-selection"><Checkbox nativeButton render={<button type="button" />} id="backup-records" name="backup-records" required checked={backupRecords} disabled={busy} aria-describedby="backup-records-help" onCheckedChange={checked => setBackupRecords(checked === true)} />Application records</FieldLabel></Field>
                    {namesOffered && <Field disabled={busy}><FieldLabel className="backup-selection"><Checkbox nativeButton render={<button type="button" />} id="backup-names" name="backup-names" checked={backupNames} disabled={busy} onCheckedChange={checked => setBackupNames(checked === true)} />Include project names</FieldLabel></Field>}
                    <Field><FieldLabel htmlFor="backup-password">Backup password</FieldLabel><Input nativeInput id="backup-password" name="backup-password" type="password" autoComplete="new-password" required minLength={12} maxLength={1024} disabled={busy} aria-invalid={!!backupError && backupErrorField === 'backup-password'} aria-describedby={`backup-password-help${backupError && backupErrorField === 'backup-password' ? ' backup-error' : ''}`} value={backupPassword} onChange={event => { setBackupPassword(event.target.value); setBackupError(null); }} /></Field>
                    <Field><FieldLabel htmlFor="backup-confirmation">Confirm backup password</FieldLabel><Input nativeInput id="backup-confirmation" name="backup-confirmation" type="password" autoComplete="new-password" required minLength={12} maxLength={1024} disabled={busy} aria-invalid={!!backupError && backupErrorField === 'backup-confirmation'} aria-describedby={backupError && backupErrorField === 'backup-confirmation' ? 'backup-error' : undefined} value={backupConfirmation} onChange={event => { setBackupConfirmation(event.target.value); setBackupError(null); }} /></Field>
                    <p id="backup-password-help">Use at least 12 characters. Keep this password. OpenUsage cannot recover it.</p>
                    <Button className="primary-button" type="submit" disabled={busy || !backupRecords}>{busy ? 'Encrypting backup…' : 'Save encrypted backup'}</Button>
                    {backupError && <p id="backup-error" className="operation-error" role="alert">{backupError}</p>}
                  </form>}
                  {backupReceipt && <div className="backup-receipt" role="status"><p>Backup saved and authenticated.</p><p><strong>{backupReceipt.fileName}</strong><br />{backupReceipt.directory}</p></div>}
                  <div className="archive-row">
                    <div><h3>Restore from a backup</h3><p>Review what will change before replacing your records.</p></div>
                    <Button variant="outline" className="secondary-button" disabled={busy} onClick={() => toggleBackup('inspect')} aria-expanded={backupAction === 'inspect'} aria-controls="backup-inspection">{backupAction === 'inspect' ? 'Hide backup inspection' : 'Inspect a backup'}</Button>
                  </div>
                  {backupAction === 'inspect' && <section id="backup-inspection" className="backup-inspection" aria-labelledby="backup-inspection-heading"><h3 id="backup-inspection-heading">Inspect a backup</h3><BackupInspection busy={busy} setBusy={setBusy} onRestored={refreshRestoredWorkspace} /></section>}
                  <div className="archive-row">
                    <div><h3>Saved copies</h3><p>Preview a local copy of your records from before a restore.</p></div>
                    <Button variant="outline" className="secondary-button" disabled={busy} onClick={() => toggleBackup('recover')} aria-expanded={backupAction === 'recover'} aria-controls="checkpoint-recovery">{backupAction === 'recover' ? 'Hide saved copies' : 'Undo a restore'}</Button>
                  </div>
                  {backupAction === 'recover' && <CheckpointRecovery busy={busy} setBusy={setBusy} onRestored={refreshRestoredWorkspace} />}
                </section>
                <h2 className="export-heading">Unencrypted exports</h2>
                <DataExport key={profileRevision} profiles={profiles} busy={busy} setBusy={setBusy} />
                {view === 'settings' && <ApplicationExport busy={busy} setBusy={setBusy} />}
            </SettingsPane>
            <SettingsPane id="connection" open={settingsPane}><ProviderSettings busy={busy} setBusy={setBusy} approval={providerApproval} onApproved={setProviderApproval} onOpenAccounts={() => navigate('accounts')} /></SettingsPane>
            <SettingsPane id="website" open={settingsPane}>{view === 'settings' && <WebsiteSettings active={settingsPane === 'website'} onView={setWebsiteView} />}</SettingsPane>
            <SettingsPane id="privacy" open={settingsPane}>
                {view === 'settings' && <div className="settings-privacy-row">
                  <PrivacySummary protection={data?.keyProtection ?? 'unavailable'}
                    permitted={readyLogs?.tools.filter(t => t.granted).length ?? null} onTools={() => setSettingsPane('tools')} />
                  {privacyControls}
                </div>}
                {view === 'settings' && <LocalDataDeletion key="ready" busy={busy} setBusy={setBusy} onChanged={applyLocalDataState} />}
            </SettingsPane>
        </SettingsBoard>}
        </section>
      </main>
    </div>
  </div></DetailProvider></TimeDisplay>;
}

type WorkspaceView = 'overview' | 'accounts' | 'rank' | 'settings';
function NavIcon({ view }: { view: WorkspaceView }) {
  const paths = {
    overview: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z" /></>,
    accounts: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 19.5c.8-3.8 3.6-5.5 7-5.5s6.2 1.7 7 5.5" /></>,
    rank: <path d="M4 20v-6h5v6M9 20V8h6v12M15 20v-9h5v9" />,
    settings: <><path d="m9 3-1 3-3 1-2 4 2 2v4l4 3 3-1 3 1 4-3v-4l2-2-2-4-3-1-1-3Z" /><circle cx="12" cy="12" r="3" /></>,
  };
  return <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[view]}</svg>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
