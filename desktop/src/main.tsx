import { createRoot } from './root';
import './page-styles';
import { DetailProvider } from './detail-panel';
import { TimeDisplay } from './time-display';
import { Button } from './components/ui/button';
import { Wordmark } from './icons';
import { StrictMode, Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { DesktopUnavailable, invoke, type Bootstrap, type ProviderExecutableApproval, type ProfileRecord } from './contracts';
import { LocalLogConsentDialog, ScanLogsButton, orderedTools, useLocalLogs, useLogScan } from './local-logs';
import { projectsChanged, readProjectSwitches } from './projects/store';
import { firstReads, pictureDrawn, profilesNow, readProfiles, readStartup, startupNow } from './start';
import { Overview } from './overview';
import { Faults, accountFaults, scanFault, useFailedScan } from './faults';
import type { AccountAction, AccountActionRequest } from './account-actions';
import { useMonitoring } from './monitoring';
import { present, presentation, presentationKnown, subscribePresentation } from './presentation';
import { providerFailure } from './provider-errors';
import type { SettingsPaneId } from './settings/board';
import { PrivacyDetails } from './settings/privacy-details';
import './styles.css';
import './workspace-layout.css';
import './dialog.css';
import './controls.css';

// The first Overview needs none of these pages, so their code loads after it, or when one of them opens.
type Pages = { ProfileManager: typeof import('./profiles').ProfileManager; SettingsPage: typeof import('./settings/page').SettingsPage; Rank: typeof import('./rank/rank').Rank };
const loadPages = async (): Promise<Pages> => {
  const [{ ProfileManager }, { SettingsPage }, { Rank }] = await Promise.all([import('./profiles'), import('./settings/page'), import('./rank/rank')]);
  return { ProfileManager, SettingsPage, Rank };
};
const LocalDataDeletion = lazy(() => import('./local-data-deletion').then(module => ({ default: module.LocalDataDeletion })));

type Startup = { kind: 'loading' } | { kind: 'desktop'; data: Bootstrap }
  | { kind: 'unavailable' } | { kind: 'failed' };

function App() {
  const [startup, setStartup] = useState<Startup>(() => { const data = startupNow(); return data ? { kind: 'desktop', data } : { kind: 'loading' }; });
  const actionSequence = useRef(0);
  const [accountAction, setAccountAction] = useState<AccountActionRequest | null>(null);
  const handledAccountAction = useCallback((sequence: number) => setAccountAction(current => current?.sequence === sequence ? null : current), []);
  const [displayScale, setDisplayScale] = useState(100);
  const [scaleBusy, setScaleBusy] = useState(false);
  const [scaleError, setScaleError] = useState(false);
  useEffect(() => { let current = true; void invoke('get_display_scale').then(value => { if (current) setDisplayScale(value.percent); }).catch(() => {}); return () => { current = false; }; }, []);
  const [view, setView] = useState<WorkspaceView>('overview');
  const [settingsPane, setSettingsPane] = useState<SettingsPaneId | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null);
  const manualRefreshes = useRef(new Set<string>());
  const [accountMessage, setAccountMessage] = useState<{ profileId: string; outcome: 'saved' | 'failed' } | null>(null);
  const reportAccountOperation = useCallback((event: { profileId: string; outcome: 'saved' | 'failed' }) => {
    if (manualRefreshes.current.delete(event.profileId)) setAccountMessage(event);
  }, []);
  const [profiles, setProfiles] = useState<ProfileRecord[]>(() => profilesNow() ?? []);
  const [readingRevision, setReadingRevision] = useState(0);
  // Accounts reports every change once it has loaded. Until then the shell reads the accounts for the first Overview.
  const accountsReported = useRef(false);
  const [accountsFailed, setAccountsFailed] = useState(false);
  const updateProfiles = useCallback((value: ProfileRecord[]) => { setAccountsFailed(false); setProfiles(current => current === value || JSON.stringify(current) === JSON.stringify(value) ? current : value); }, []);
  const reportProfiles = useCallback((value: ProfileRecord[]) => { accountsReported.current = true; updateProfiles(value); }, [updateProfiles]);
  const [signedOutHere, setSignedOutHere] = useState<ReadonlySet<string>>(new Set());
  const markSignedOut = useCallback((id: string) => setSignedOutHere(current => new Set(current).add(id)), []);
  const [pages, setPages] = useState<Pages | null>(null);
  // The hidden pages wait until the first picture is on the screen and has moved into place.
  const firstPicture = useCallback(() => {
    pictureDrawn();
    const open = () => { void loadPages().then(setPages); };
    if ('requestIdleCallback' in window) window.requestIdleCallback(open, { timeout: 1500 });
    else setTimeout(open, 800);
  }, []);
  const readingsChanged = useCallback(() => setReadingRevision(n => n + 1), []);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [profileRevision, setProfileRevision] = useState(0);
  const [providerApproval, setProviderApproval] = useState<ProviderExecutableApproval | null>(null);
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
    setProfileRevision(value => value + 1);
    setProfiles([]);
    setAccountAction(null);
    setSelectedAccount(null); manualRefreshes.current.clear(); setAccountMessage(null);
    setReadingRevision(value => value + 1);
    projectsChanged({ hide: true });
    await readProjectSwitches();
  }, []);

  const [namesHidden, setNamesHidden] = useState(() => presentation() === true);
  useEffect(() => {
    let known = presentation();
    setNamesHidden(known === true);
    return subscribePresentation(() => {
      const changed = known !== null;
      known = presentation(); setNamesHidden(known === true);
      if (!changed) return;
      setProfiles(profiles => present('list_profiles', { profiles, activeProfiles: 0 }).profiles); setAccountMessage(null); setReadingRevision(value => value + 1);
      projectsChanged({ hide: true });
    });
  }, []);

  const applyLocalDataState = useCallback((updated: Bootstrap) => {
    setStartup({ kind: 'desktop', data: updated });
    if (updated.storage === 'ready') return;
    connectionGeneration.current += 1;
    preparedRequest.current = 0;
    setConnectionRequest(0); setConnectionPreparing(false); setConnectionError(null); setProviderApproval(null);
    setProfiles([]); setProfileRevision(value => value + 1); setReadingRevision(value => value + 1);
    setAccountAction(null); setSelectedAccount(null);
    manualRefreshes.current.clear(); setAccountMessage(null);
    setOperationError(null); setView('overview');
  }, []);

  useEffect(() => {
    if (attempt === 0 && startup.kind === 'desktop') return;
    let cancelled = false;
    void readStartup(attempt > 0).then(data => {
      if (!cancelled) setStartup({ kind: 'desktop', data });
    }).catch((error: unknown) => {
      if (!cancelled) setStartup({ kind: error instanceof DesktopUnavailable ? 'unavailable' : 'failed' });
    });
    return () => { cancelled = true; };
  }, [attempt]);


  const data = startup.kind === 'desktop' ? startup.data : null;
  const ready = data?.storage === 'ready';
  const monitoring = useMonitoring(ready, profileRevision, readingsChanged);
  useEffect(() => {
    if (!ready || accountsReported.current) return;
    let current = true;
    void readProfiles().then(value => { if (current && !accountsReported.current) updateProfiles(value.profiles); }, () => { if (current) setAccountsFailed(true); });
    return () => { current = false; };
  }, [ready, updateProfiles]);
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
  const failedScan = useFailedScan(readyLogs);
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

  // A page shows when its code is there. The last choice wins.
  const wanted = useRef<WorkspaceView>('overview');
  function navigate(next: WorkspaceView) {
    wanted.current = next;
    if (next === 'overview' || pages) show(next);
    else void loadPages().then(loaded => { setPages(loaded); if (wanted.current === next) show(next); });
  }
  function show(next: WorkspaceView) {
    setView(next);
    if (!presentationKnown()) void invoke('load_surfaces').catch(() => undefined);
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
  const faults = ready ? [...accountFaults(profiles, monitoring.status, signedOutHere, requestAccountAction), ...scanFault(failedScan, logScan)] : [];
  const titles = { overview: 'Overview', accounts: 'Accounts', rank: 'Rank', settings: 'Settings' };
  return <TimeDisplay ready={ready} revision={profileRevision}><DetailProvider><div className={`app-shell${ready ? '' : ' onboarding-shell'}`}>
    <a className="skip-link" href="#main">Skip to dashboard</a>
    <header className="workspace-header" hidden={!ready}>
      <a className="brand" href="#main" onClick={() => navigate('overview')} aria-label="OpenUsage dashboard"><Wordmark /></a>
      <nav className="workspace-nav" aria-label="Main">{(Object.keys(titles) as WorkspaceView[]).map(name => <a key={name} href={`#${name}`} data-workspace-nav={name} aria-current={view === name ? 'page' : undefined} onClick={event => { event.preventDefault(); if (name === 'settings') setSettingsPane(null); navigate(name); }}><NavIcon view={name} /><span>{titles[name]}</span></a>)}</nav>
      <div id="workspace-tools" className="workspace-tools" />
      {ready && <div className="workspace-appearance"><button type="button" className="repository-star" aria-label="Star OpenUsage on GitHub" onClick={() => { void invoke('open_repository_page').catch(() => undefined); }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z" /></svg>Star on GitHub</button><span className={monitoringQuiet ? 'sr-only' : 'status-pill'} data-global-monitoring={!monitoring.unavailable ? monitoring.status?.state : undefined}><span className="status-dot" aria-hidden="true" />{monitoring.unavailable ? 'Monitoring status unavailable' : monitoring.status ? `Monitoring ${monitoring.status.state}` : 'Loading monitoring status…'}</span>{namesHidden && <button type="button" className="status-pill" data-names-hidden onClick={() => { setSettingsPane('tray'); navigate('settings'); }}>Names hidden</button>}</div>}
    </header>
    <div className="workspace">
      {!ready && <header className="onboarding-header"><a className="brand" href="#main" aria-label="OpenUsage"><Wordmark /></a></header>}
      {view !== 'overview' && <Faults faults={faults} />}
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
        {deletionPending && <Suspense fallback={null}><LocalDataDeletion pending busy={busy} setBusy={setBusy} onChanged={applyLocalDataState} /></Suspense>}
        {!ready && <PrivacyDetails ready={false} />}
        {ready && <section data-workspace-view="overview" hidden={view !== 'overview'} inert={view !== 'overview'} aria-label="Overview"><Overview scanButton={<ScanLogsButton scan={logScan} disabled={busy} name="Scan logs" />} key={`${profileRevision}:${namesHidden}`} notices={<>{view === 'overview' && <Faults faults={faults} />}{overviewNotices}</>} tools={readyLogs?.tools} active={view === 'overview'} profiles={profiles} revision={readingRevision} monitoring={monitoring.status} onAccounts={() => { setSelectedAccount(null); navigate('accounts'); }} onOpenAccount={profileId => { setSelectedAccount(profileId); navigate('accounts'); }} onAccountAction={requestAccountAction} connections={readyLogs?.connections ?? []} busy={busy} expectedProfiles={data?.activeProfiles ?? 0} accountsFailed={accountsFailed} onFirstPicture={firstPicture} /></section>}
        {ready && <section data-workspace-view="accounts" hidden={view !== 'accounts'} inert={view !== 'accounts'} aria-label="Accounts">
          {pages && <pages.ProfileManager key={profileRevision} active={view === 'accounts'} readingRevision={readingRevision} selectedProfileId={selectedAccount} onSelectProfile={setSelectedAccount} onAccountOperation={reportAccountOperation} busy={busy} setBusy={setBusy} onCount={updateProfileCount} requestedAction={accountAction} onActionHandled={handledAccountAction} providerApproval={providerApproval} onProfilesChange={reportProfiles} onSignedOut={markSignedOut} onReadingsChanged={readingsChanged} monitoring={monitoring.status} monitoringUnavailable={monitoring.unavailable} onMonitoringAction={monitoring.action} onConnectAccount={() => setConnectionRequest(value => value + 1)} connectionPreparing={connectionPreparing} connectionError={connectionError} onRetryConnection={() => setConnectionRequest(value => value + 1)} onOpenSettings={pane => { setSettingsPane(pane); navigate('settings'); }} />}
        </section>}
        {ready && <section data-workspace-view="rank" hidden={view !== 'rank'} inert={view !== 'rank'} aria-label="Rank">{view === 'rank' && pages && <pages.Rank busy={busy} />}</section>}
        <section data-workspace-view="settings" hidden={!ready || view !== 'settings'} inert={!ready || view !== 'settings'} aria-label="Workspace settings">
          {ready && data && pages && <pages.SettingsPage active={view === 'settings'} pane={settingsPane} onPane={setSettingsPane}
            data={data} busy={busy} setBusy={setBusy} profiles={profiles} readingRevision={readingRevision} profileRevision={profileRevision}
            logs={readyLogs} onLogs={setReadyLogs} scan={logScan} scale={displayScale} scaleBusy={scaleBusy} scaleAlert={generalOpen && scaleAlert} onScaleChange={changeScale}
            providerApproval={providerApproval} onProviderApproval={setProviderApproval} onAccount={requestAccountAction}
            onAccounts={all => { if (all) setSelectedAccount(null); navigate('accounts'); }} onRank={() => navigate('rank')} onRestored={refreshRestoredWorkspace} onDataChanged={applyLocalDataState} />}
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

void firstReads().then(() => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>));
