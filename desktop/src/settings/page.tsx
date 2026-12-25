import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AccountAction } from '../account-actions';
import { AlertHistory } from '../alert-history';
import { ApplicationExport } from '../application-export';
import { BackupInspection } from '../backup-inspection';
import { CheckpointRecovery } from '../checkpoint-recovery';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Field, FieldLabel } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { invoke, type BackupReceipt, type Bootstrap, type LocalLogsView, type NotificationPreferences, type PrivateSyncView, type ProfileRecord, type ProviderExecutableApproval } from '../contracts';
import { DataExport } from '../data-export';
import { Line, Plate } from '../machine/parts';
import { LocalDataDeletion } from '../local-data-deletion';
import type { useLogScan } from '../local-logs';
import { useProjectSwitches } from '../projects/store';
import { ProviderSettings } from '../provider';
import { ResetNotifications } from '../reset-notifications';
import { TimeSettings } from '../time-display';
import type { TrayState } from '../tray-contract';
import { AccountSettings } from './accounts';
import { SettingsBoard, SettingsPane, type SettingsPaneId, useAccountsTile, connection as connectionTile, data as dataTile, general as generalTile, notifications as notificationsTile, privacy as privacyTile, tools as toolsTile } from './board';
import { GeneralSettings } from './general';
import { McpAccess } from './mcp';
import { PrivacySummary } from './privacy';
import { PrivacyDetails } from './privacy-details';
import { SharingSettings, sharingTile, useSharing } from './sharing';
import { LocalLogSettings, usedTools, useToolUsage } from './tools';
import { TraySettings, trayTile } from './tray';
import { UsageExport } from './usage-export';
import { WebsiteSettings, websiteTile } from './website';

type Props = {
  active: boolean; pane: SettingsPaneId | null; onPane: (pane: SettingsPaneId | null) => void;
  data: Bootstrap; busy: boolean; setBusy: (busy: boolean) => void;
  profiles: ProfileRecord[]; readingRevision: number; profileRevision: number;
  logs: LocalLogsView | null; onLogs: (view: LocalLogsView | null) => void; scan: ReturnType<typeof useLogScan>;
  scale: number; scaleBusy: boolean; scaleAlert: ReactNode; onScaleChange: (percent: number) => Promise<void>;
  providerApproval: ProviderExecutableApproval | null; onProviderApproval: (approval: ProviderExecutableApproval | null) => void;
  onAccount: (action: AccountAction) => void; onAccounts: (all: boolean) => void; onRank: () => void;
  onRestored: () => Promise<void>; onDataChanged: (updated: Bootstrap) => void;
};

/** Every pane of Settings. It loads after the first Overview, or when Settings opens. */
export function SettingsPage({ active, pane, onPane, data, busy, setBusy, profiles, readingRevision, profileRevision, logs, onLogs, scan, scale, scaleBusy, scaleAlert, onScaleChange, providerApproval, onProviderApproval, onAccount, onAccounts, onRank, onRestored, onDataChanged }: Props) {
  const [alertPreferences, setAlertPreferences] = useState<NotificationPreferences | null>(null);
  const [trayState, setTrayState] = useState<TrayState | null>(null);
  const [websiteView, setWebsiteView] = useState<PrivateSyncView | null>(null);
  const loadWebsite = () => { invoke('load_private_sync').then(setWebsiteView, () => {}); };
  useEffect(loadWebsite, []);
  const sharing = useSharing(active && (pane === null || pane === 'sharing'));
  const [backupAction, setBackupAction] = useState<'create' | 'inspect' | 'recover' | null>(null);
  const [backupRecords, setBackupRecords] = useState(false);
  const [backupNames, setBackupNames] = useState(false), namesOffered = useProjectSwitches(active) !== null;
  const [backupPassword, setBackupPassword] = useState('');
  const [backupConfirmation, setBackupConfirmation] = useState('');
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupErrorField, setBackupErrorField] = useState<'backup-password' | 'backup-confirmation' | null>(null);
  const [backupReceipt, setBackupReceipt] = useState<BackupReceipt | null>(null);
  const backupToggle = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (backupReceipt) backupToggle.current?.focus(); }, [backupReceipt]);
  useEffect(() => {
    if (!busy && backupError && backupErrorField) document.getElementById(backupErrorField)?.focus();
  }, [busy, backupError, backupErrorField]);
  const backupOpen = backupAction === 'create';
  const toolUsage = useToolUsage(active ? logs : null);
  const accountsTile = useAccountsTile(profiles, readingRevision, active && !pane);

  async function saveBackup() {
    if (!backupRecords) return;
    if (backupPassword !== backupConfirmation) {
      setBackupError('The passwords are different.');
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
  const states = {
    general: generalTile(scale), accounts: accountsTile,
    tools: toolsTile(usedTools(logs, toolUsage), logs?.tools.map(t => t.tool) ?? [], toolUsage === 'loading'),
    notifications: notificationsTile(alertPreferences), tray: trayTile(trayState),
    data: dataTile(backupReceipt !== null), connection: connectionTile(providerApproval !== null), website: websiteTile(websiteView), sharing: sharingTile(sharing), privacy: privacyTile(data.keyProtection),
  };
  return <SettingsBoard open={pane} onOpen={onPane} active={active} states={states}>
    <SettingsPane id="general" open={pane}>
      <GeneralSettings scale={scale} scaleBusy={scaleBusy} scaleAlert={pane === 'general' && scaleAlert} onScaleChange={onScaleChange} />
    </SettingsPane>
    <SettingsPane id="time" open={pane}><TimeSettings active={active && pane === 'time'} /></SettingsPane>
    <SettingsPane id="accounts" open={pane}>
      {active && <AccountSettings profiles={profiles} active={pane === 'accounts'}
        revision={readingRevision} profileRevision={profileRevision} busy={busy} setBusy={setBusy}
        onAccount={onAccount} onManage={() => onAccounts(true)} />}
    </SettingsPane>
    <SettingsPane id="tools" open={pane}>{active && <LocalLogSettings view={logs} usage={toolUsage} scan={scan} busy={busy} setBusy={setBusy} onSaved={onLogs} />}</SettingsPane>
    <SettingsPane id="notifications" open={pane}>
        {active && <ResetNotifications onLoaded={setAlertPreferences} profiles={profiles} revision={String(profileRevision)} busy={busy} setBusy={setBusy} />}
        <AlertHistory revision={`${profileRevision}:${readingRevision}`} onViewUsage={profileId => onAccount({ kind: 'usage', profileId })} onViewAccount={profileId => onAccount({ kind: 'manage', profileId })} />
    </SettingsPane>
    <SettingsPane id="tray" open={pane}><TraySettings active={active} onState={setTrayState} /></SettingsPane>
    <SettingsPane id="data" open={pane}>
        <section className="backup-panel plate rack" aria-labelledby="backup-heading">
          <h3 id="backup-heading">Encrypted backups</h3>
          <Line name="Backup"><Button ref={backupToggle} variant="outline" className="secondary-button" disabled={busy} onClick={() => toggleBackup('create')} aria-expanded={backupOpen} aria-controls="backup-form">{backupOpen ? 'Hide backup form' : 'Create a backup'}</Button></Line>
          {backupOpen && <form id="backup-form" className="unlock-form backup-form" onSubmit={event => { event.preventDefault(); void saveBackup(); }}>
            <p id="backup-records-help">Application records can include account names, email addresses, and activity. Provider credentials and local evidence are excluded.</p>
            <Field disabled={busy}><FieldLabel className="toggle-line"><Checkbox nativeButton render={<button type="button" />} id="backup-records" name="backup-records" required checked={backupRecords} disabled={busy} aria-describedby="backup-records-help" onCheckedChange={checked => setBackupRecords(checked === true)} />Application records</FieldLabel></Field>
            {namesOffered && <Field disabled={busy}><FieldLabel className="toggle-line"><Checkbox nativeButton render={<button type="button" />} id="backup-names" name="backup-names" checked={backupNames} disabled={busy} onCheckedChange={checked => setBackupNames(checked === true)} />Include project names</FieldLabel></Field>}
            <Field><FieldLabel htmlFor="backup-password">Backup password</FieldLabel><Input nativeInput id="backup-password" name="backup-password" type="password" autoComplete="new-password" required minLength={12} maxLength={1024} disabled={busy} aria-invalid={!!backupError && backupErrorField === 'backup-password'} aria-describedby={`backup-password-help${backupError && backupErrorField === 'backup-password' ? ' backup-error' : ''}`} value={backupPassword} onChange={event => { setBackupPassword(event.target.value); setBackupError(null); }} /></Field>
            <Field><FieldLabel htmlFor="backup-confirmation">Confirm backup password</FieldLabel><Input nativeInput id="backup-confirmation" name="backup-confirmation" type="password" autoComplete="new-password" required minLength={12} maxLength={1024} disabled={busy} aria-invalid={!!backupError && backupErrorField === 'backup-confirmation'} aria-describedby={backupError && backupErrorField === 'backup-confirmation' ? 'backup-error' : undefined} value={backupConfirmation} onChange={event => { setBackupConfirmation(event.target.value); setBackupError(null); }} /></Field>
            <p id="backup-password-help">Use at least 12 characters. Keep this password. OpenUsage cannot recover it.</p>
            <Button className="primary-button" type="submit" disabled={busy || !backupRecords}>{busy ? 'Encrypting backup…' : 'Save encrypted backup'}</Button>
            {backupError && <p id="backup-error" className="operation-error" role="alert">{backupError}</p>}
          </form>}
          {backupReceipt && <div className="backup-receipt" role="status"><p>Backup saved and authenticated.</p><p><strong>{backupReceipt.fileName}</strong><br />{backupReceipt.directory}</p></div>}
          <Line name="Restore"><Button variant="outline" className="secondary-button" disabled={busy} onClick={() => toggleBackup('inspect')} aria-expanded={backupAction === 'inspect'} aria-controls="backup-inspection">{backupAction === 'inspect' ? 'Hide backup inspection' : 'Inspect a backup'}</Button></Line>
          {backupAction === 'inspect' && <section id="backup-inspection" className="backup-inspection" aria-labelledby="backup-inspection-heading"><h4 id="backup-inspection-heading">Inspect a backup</h4><BackupInspection busy={busy} setBusy={setBusy} onRestored={onRestored} /></section>}
          <Line name="Saved copies"><Button variant="outline" className="secondary-button" disabled={busy} onClick={() => toggleBackup('recover')} aria-expanded={backupAction === 'recover'} aria-controls="checkpoint-recovery">{backupAction === 'recover' ? 'Hide saved copies' : 'Undo a restore'}</Button></Line>
          {backupAction === 'recover' && <CheckpointRecovery busy={busy} setBusy={setBusy} onRestored={onRestored} />}
        </section>
        <UsageExport busy={busy} />
        <Plate title="Unencrypted exports">
          <DataExport key={profileRevision} profiles={profiles} busy={busy} setBusy={setBusy} />
          {active && <ApplicationExport busy={busy} setBusy={setBusy} />}
        </Plate>
    </SettingsPane>
    <SettingsPane id="connection" open={pane}><ProviderSettings busy={busy} setBusy={setBusy} approval={providerApproval} onApproved={onProviderApproval} onOpenAccounts={() => onAccounts(false)} /><McpAccess key={profileRevision} profiles={profiles} active={active && pane === 'connection'} /></SettingsPane>
    <SettingsPane id="website" open={pane}>{active && <WebsiteSettings active={pane === 'website'} onView={setWebsiteView} />}</SettingsPane>
    <SettingsPane id="sharing" open={pane}>{active && <SharingSettings sharing={sharing} profiles={profiles} onRank={onRank} onWebsite={() => onPane('website')} onStopped={loadWebsite} />}</SettingsPane>
    <SettingsPane id="privacy" open={pane}>
        {active && <div className="settings-privacy-row">
          <PrivacySummary protection={data.keyProtection} schemaVersion={data.schemaVersion}
            permitted={logs?.tools.filter(t => t.granted).length ?? null} onTools={() => onPane('tools')} />
          <PrivacyDetails ready />
        </div>}
        {active && <LocalDataDeletion key="ready" busy={busy} setBusy={setBusy} onChanged={onDataChanged} />}
    </SettingsPane>
  </SettingsBoard>;
}
