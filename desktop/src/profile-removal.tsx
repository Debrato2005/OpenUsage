import { useEffect, useId, useRef, useState } from 'react';
import { Button } from './components/ui/button';
import { Question } from './components/question';
import { Radio, RadioGroup } from './components/ui/radio-group';
import { invoke, type ProfileHistoryChoice, type ProfileRecord, type ProfileRemovalPreview, type ProfileView } from './contracts';
import './profile-removal.css';

type Props = {
  profile: ProfileRecord;
  busy: boolean;
  setBusy: (value: boolean) => void;
  onStarted: () => void;
  onRemoved: (view: ProfileView, history: ProfileHistoryChoice) => void;
  onRechecked: (view: ProfileView) => void;
};

function message(error: unknown, preparing: boolean) {
  if (error === 'stale_profile_removal' || error === 'profile_not_found') return 'The profile changed. Review removal again.';
  if (error === 'workspace_locked') return 'Unlock OpenUsage before removing a profile.';
  if (error === 'provider_cleanup_failed' || error === 'provider_shutting_down') return 'Profile work could not stop. Reload profiles before trying again.';
  return preparing ? 'Could not prepare removal. Review again.' : 'The removal result is unavailable. Reload profiles before trying again.';
}

function cancelPreview(preview: ProfileRemovalPreview | null) {
  if (preview) void invoke('cancel_profile_removal', { approvalId: preview.approvalId }).catch(() => undefined);
}

export function ProfileRemoval({ profile, busy, setBusy, onStarted, onRemoved, onRechecked }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<ProfileHistoryChoice>('archive');
  const [preview, setPreview] = useState<ProfileRemovalPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const approval = useRef<ProfileRemovalPreview | null>(null);
  const generation = useRef(0);
  const pending = useRef(false);
  const ownsBusy = useRef(false);

  useEffect(() => {
    generation.current += 1;
    return () => {
      generation.current += 1;
      cancelPreview(approval.current);
      approval.current = null;
      if (ownsBusy.current) { ownsBusy.current = false; setBusy(false); }
    };
  }, [profile.id, setBusy]);

  async function prepare(choice: ProfileHistoryChoice) {
    const epoch = ++generation.current;
    cancelPreview(approval.current);
    approval.current = null;
    setPreview(null); setConfirmed(false); setFailure(null); setPreparing(true);
    try {
      const value = await invoke('prepare_profile_removal', { profileId: profile.id, history: choice });
      if (generation.current !== epoch) { cancelPreview(value); return; }
      approval.current = value;
      setPreview(value);
    } catch (error: unknown) {
      if (generation.current === epoch) setFailure(message(error, true));
    } finally {
      if (generation.current === epoch) setPreparing(false);
    }
  }

  function dismiss() {
    if (pending.current) return;
    generation.current += 1;
    cancelPreview(approval.current);
    approval.current = null;
    setPreview(null); setPreparing(false); setConfirmed(false); setFailure(null); setOpen(false);
  }

  async function apply() {
    const selected = approval.current;
    if (!open || busy || pending.current || preparing || !confirmed || !selected || selected.history !== history) return;
    const epoch = generation.current;
    approval.current = null;
    setPreview(null); setConfirmed(false); setFailure(null);
    pending.current = true; ownsBusy.current = true;
    setSaving(true); setBusy(true); onStarted();
    let next: ProfileView | null = null;
    try {
      const value = await invoke('apply_profile_removal', { profileId: selected.profileId, approvalId: selected.approvalId, history: selected.history, confirmed: true });
      if (generation.current === epoch) next = value;
    } catch (error: unknown) {
      if (generation.current === epoch) setFailure(message(error, false));
    } finally {
      if (generation.current === epoch) {
        pending.current = false; setSaving(false);
        if (ownsBusy.current) { ownsBusy.current = false; setBusy(false); }
      }
    }
    if (generation.current !== epoch || !next) return;
    setOpen(false); onRemoved(next, selected.history);
  }

  async function reload() {
    if (busy || pending.current || preparing) return;
    const epoch = generation.current;
    pending.current = true; ownsBusy.current = true;
    setSaving(true); setBusy(true);
    let next: ProfileView | null = null;
    try {
      const value = await invoke('list_profiles');
      if (generation.current === epoch) next = value;
    } catch (error: unknown) {
      if (generation.current === epoch) setFailure(message(error, false));
    } finally {
      if (generation.current === epoch) {
        pending.current = false; setSaving(false);
        if (ownsBusy.current) { ownsBusy.current = false; setBusy(false); }
      }
    }
    if (generation.current !== epoch || !next) return;
    dismiss(); onRechecked(next);
  }

  return <>
    <Button ref={trigger} variant="ghost" className="text-button" type="button" data-profile-action="remove" aria-label="Remove profile" aria-describedby={`profile-name-${profile.id}`} disabled={busy || profile.environment !== 'native'} onClick={() => {
      const choice = profile.archived ? 'delete' : 'archive';
      setHistory(choice); setOpen(true); void prepare(choice);
    }}>{profile.archived ? 'Delete history' : 'Remove'}</Button>
    <Question open={open} title={<>Remove <bdi>{preview?.label ?? profile.label}</bdi>?</>} returnTo={() => trigger.current} onCancel={dismiss} onConfirm={() => { void apply(); }}
      choice={<RadioGroup aria-label="History choice" className="profile-removal-choice" name={`${id}-history`} value={history} disabled={saving || preparing} onValueChange={value => {
        if (value !== 'archive' && value !== 'delete' || value === history) return;
        setHistory(value); void prepare(value);
      }}>
        <label><Radio value="archive" disabled={profile.archived} /><span>Archive History</span></label>
        <label><Radio value="delete" /><span>Delete History</span></label>
      </RadioGroup>}
      goes={history === 'archive' ? { name: 'Stops', items: ['Monitoring', 'Its place among active accounts'] }
        : { name: 'Deleted', items: ['Readings, alerts and preferences', 'Local subscription records', 'Isolated tool home, capture file and keyring entry'] }}
      stays={{ name: 'Kept', items: history === 'archive' ? ['Saved readings and history', 'Tool sign-in']
        : ['Other profiles, earlier backups and provider subscriptions stay unchanged', 'Earlier backups can restore deleted history', 'Exports and backups keep the account identity and repeat-alert records'] }}
      consent={{ label: history === 'archive' ? 'I approve archiving this profile.' : "I approve deleting this profile's saved history.", checked: confirmed, disabled: saving || preparing || !preview, onChange: setConfirmed }}
      confirm={saving ? 'Removing…' : preparing ? 'Preparing…' : history === 'archive' ? 'Archive History' : 'Delete History'}
      busy={saving} blocked={busy || preparing || !preview || !!failure} error={preparing ? null : failure}
      recovery={<><Button variant="outline" disabled={busy || preparing} onClick={() => { void prepare(history); }}>Review again</Button><Button variant="outline" disabled={busy || preparing} onClick={() => { void reload(); }}>Reload profiles</Button></>}
      hooks={{ dialog: { 'data-profile-removal-dialog': profile.id }, cancel: { 'data-profile-removal-cancel': '' }, confirm: { 'data-profile-removal-submit': '' }, consent: { 'data-profile-removal-consent': '' }, error: { 'data-profile-removal-error': '' } }} />
  </>;
}
