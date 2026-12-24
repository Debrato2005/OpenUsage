import { useEffect, useRef, useState } from 'react';
import { Button } from './components/ui/button';
import { Question } from './components/question';
import { invoke, type ProfileRecord, type ProfileView, type ProviderExecutableApproval } from './contracts';
import { providerFailure } from './provider-errors';

type Props = {
  profile: ProfileRecord; approval: ProviderExecutableApproval | null; busy: boolean;
  setBusy: (value: boolean) => void; onStarted: () => void; onSignedOut: (value: ProfileView) => void; onRechecked: (value: ProfileView) => void;
};

function failureMessage(error: unknown) {
  if (error === 'provider_sign_out_save_failed') return 'Signed out, but OpenUsage could not save the account status. Reopen account details before signing in again.';
  return providerFailure(error);
}

export function AccountSignout({ profile, approval, busy, setBusy, onStarted, onSignedOut, onRechecked }: Props) {
  const action = approval ? 'Sign out' : 'Disconnect';
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const generation = useRef(0);
  const pending = useRef(false);
  const ownsBusy = useRef(false);

  useEffect(() => {
    generation.current += 1;
    return () => { generation.current += 1; if (ownsBusy.current) { ownsBusy.current = false; setBusy(false); } };
  }, [profile.id, approval?.approvalId, setBusy]);

  function dismiss() {
    if (pending.current) return;
    setOpen(false); setError(null);
  }
  async function signOut() {
    if (!open || busy || pending.current || profile.connectionState !== 'connected') return;
    const epoch = generation.current;
    pending.current = true; ownsBusy.current = true;
    setBusy(true); setSaving(true); setError(null); onStarted();
    let next: ProfileView | null = null;
    try {
      const value = await invoke('sign_out_profile', { profileId: profile.id, ...(approval ? { approvalId: approval.approvalId } : { provider: profile.provider ?? 'codex' }), confirmed: true });
      if (generation.current !== epoch) return;
      const signedOut = value.profiles.find(item => item.id === profile.id);
      if (!signedOut || signedOut.connectionState !== 'authentication_required' || signedOut.archived !== profile.archived) throw new Error('Invalid sign-out result');
      next = value;
    } catch (error: unknown) {
      if (generation.current !== epoch) return;
      if (error === 'provider_sign_out_save_failed') {
        try {
          const latest = await invoke('list_profiles');
          if (generation.current === epoch) onRechecked(latest);
        } catch { /* The explicit save error remains the recovery instruction. */ }
      }
      if (generation.current === epoch) setError(failureMessage(error));
    } finally {
      if (generation.current === epoch) {
        pending.current = false; setSaving(false);
        if (ownsBusy.current) { ownsBusy.current = false; setBusy(false); }
      }
    }
    if (generation.current !== epoch || !next) return;
    setOpen(false); onSignedOut(next);
  }

  return <>
    <Button ref={trigger} variant="ghost" className="text-button" disabled={busy} data-account-signout-open={profile.id} onClick={() => { setError(null); setOpen(true); }}>{action}</Button>
    <Question open={open} title={`${approval ? 'Sign out of' : action} ${profile.label}?`} returnTo={() => trigger.current} onCancel={dismiss} onConfirm={() => { void signOut(); }}
      lead={approval && 'OpenAI may revoke this app session. Saved readings and history will remain on this device.'}
      goes={{ name: 'Stops', items: ['Monitoring and new readings', 'Alerts for this account'] }}
      stays={{ name: 'Kept', items: ['Saved readings and history', approval ? 'Other Codex sign-ins on this computer' : 'The CLI session with the provider'] }}
      confirm={saving ? 'Disconnecting…' : action} busy={saving} blocked={busy} error={error}
      hooks={{ dialog: { 'data-account-signout-dialog': profile.id }, cancel: { 'data-account-signout-cancel': '' }, confirm: { 'data-account-signout-submit': '' }, error: { 'data-account-signout-error': '' } }} />
  </>;
}
