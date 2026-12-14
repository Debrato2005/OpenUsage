import { useEffect, useId, useRef, useState } from 'react';
import { Button } from './components/ui/button';
import { Checkbox } from './components/ui/checkbox';
import { Field, FieldLabel } from './components/ui/field';
import { invoke, type Bootstrap } from './contracts';

type Props = { busy: boolean; setBusy: (busy: boolean) => void; onChanged: (result: Bootstrap) => void; pending?: boolean };

function failureMessage(error: unknown) {
  if (error === 'local_deletion_unsupported') return 'Local deletion is not available on this operating system yet. OpenUsage did not remove your local data.';
  if (error === 'workspace_locked') return 'Unlock your workspace, then try deleting local data again.';
  if (error === 'local_deletion_coordination_unavailable') return 'The private Linux runtime directory is unavailable. Start a desktop login session, then try local deletion again.';
  if (error === 'local_deletion_busy') return 'Another leaderboard operation is active. Wait for it to finish, then delete local data again.';
  if (error === 'key_store_unavailable') return 'Your system credential store is unavailable. Restore access, then try deleting local data again.';
  if (error === 'local_deletion_unsafe') return 'An unexpected file or path prevents deletion. Check OpenUsage diagnostics or contact support before trying again.';
  if (error === 'local_deletion_failed') return 'OpenUsage could not finish deleting local data. Try again, or reopen OpenUsage to finish deletion.';
  return 'Deletion could not be confirmed. Reopen OpenUsage to check its local data before you try again.';
}

export function LocalDataDeletion({ busy, setBusy, onChanged, pending = false }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const failure = useRef<HTMLParagraphElement>(null);
  const generation = useRef(0);
  const submitting = useRef(false);
  const ownsBusy = useRef(false);
  const title = pending ? 'Finish deleting local data' : 'Delete all local data';

  useEffect(() => {
    generation.current += 1;
    return () => {
      generation.current += 1;
      if (ownsBusy.current) { ownsBusy.current = false; setBusy(false); }
    };
  }, [setBusy]);
  useEffect(() => { setConfirmed(false); }, [pending]);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) { node.showModal(); cancel.current?.focus(); }
    else if (!open && node.open) { node.close(); trigger.current?.focus({ preventScroll: true }); }
  }, [open]);
  useEffect(() => { if (error && !saving) failure.current?.focus(); }, [error, saving]);

  function dismiss() {
    if (submitting.current) return;
    setOpen(false); setConfirmed(false); setError(null);
  }
  async function remove() {
    if (!open || busy || submitting.current || !confirmed) return;
    const epoch = generation.current;
    submitting.current = true; ownsBusy.current = true;
    setBusy(true); setSaving(true); setConfirmed(false); setError(null);
    let updated: Bootstrap | null = null;
    let succeeded = false;
    let message: string | null = null;
    try {
      updated = await invoke('delete_all_local_data', { confirmed: true });
      if (updated.storage !== 'setup_required') { updated = null; throw 'local_deletion_failed'; }
      succeeded = true;
    } catch (error: unknown) {
      if (generation.current !== epoch) return;
      message = failureMessage(error);
      try { updated = await invoke('bootstrap'); }
      catch { message += ' Reopen OpenUsage to check its local state.'; }
    } finally {
      if (generation.current === epoch) {
        submitting.current = false; setSaving(false);
        if (ownsBusy.current) { ownsBusy.current = false; setBusy(false); }
      }
    }
    if (generation.current !== epoch) return;
    if (succeeded) setOpen(false);
    if (updated) onChanged(updated);
    if (message && generation.current === epoch) setError(message);
  }

  return <section className="backup-panel" data-local-data-deletion aria-label="Local data">
    {pending && <p role="alert">Deletion is incomplete. Some local data may remain. Finish deleting it before creating another workspace.</p>}
    {!pending && <div className="privacy-delete-summary">
      <h3>Permanent deletion</h3>
      <p>Removing this workspace and its account sessions cannot be undone. Exported files and external backups remain.</p>
    </div>}
    <Button ref={trigger} variant="destructive-outline" disabled={busy} data-local-data-deletion-open onClick={() => { setConfirmed(false); setError(null); setOpen(true); }}>{title}</Button>
    <dialog ref={dialog} className="noir-dialog" role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-scope ${id}-retained`} data-local-data-deletion-dialog onCancel={event => { event.preventDefault(); dismiss(); }} onClose={dismiss}>
      <div className="noir-dialog-head"><h2 id={`${id}-title`}>{title}</h2></div>
      <form className="unlock-form noir-dialog-form" aria-label="Delete local data confirmation" aria-busy={saving} onSubmit={event => { event.preventDefault(); void remove(); }}>
        <div className="noir-dialog-section">
          {pending && <p>Some local data may remain from the previous deletion. Confirm again to finish removing it.</p>}
          <p id={`${id}-scope`}>{!pending && <strong>This cannot be undone</strong>}This removes OpenUsage account sessions, leaderboard credentials, saved readings, alerts, account settings and managed recovery data from this device.</p>
          <p id={`${id}-retained`}>{!pending && <strong>What stays</strong>}Display size, exported files and external backups remain. This does not delete your OpenAI records or data in other Codex installations. Public leaderboard data remains.{!pending && ' Other tools keep their own logs.'}</p>
        </div>
        <div className="noir-dialog-section">
          <Field disabled={busy}><FieldLabel className="backup-selection"><Checkbox nativeButton render={<button type="button" />} checked={confirmed} disabled={busy} data-local-data-deletion-confirm onCheckedChange={checked => setConfirmed(checked === true)} />Delete my local OpenUsage data and account sessions.</FieldLabel></Field>
        </div>
        <div className="noir-dialog-foot">
          <div className="profile-actions"><Button ref={cancel} variant="outline" type="button" disabled={saving} onClick={dismiss}>Cancel</Button><Button variant="destructive" type="submit" disabled={busy || !confirmed} data-local-data-deletion-submit>{saving ? 'Deleting local data…' : title}</Button></div>
          {error && <p ref={failure} className="operation-error" role="alert" tabIndex={-1} data-local-data-deletion-error>{error}</p>}
        </div>
      </form>
    </dialog>
  </section>;
}
