import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Field, FieldLabel } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { invoke, mcpFields, type McpField, type McpSettings, type ProfileRecord } from '../contracts';
import { Lcd, Line, Plate, Toggle } from '../machine/parts';
import './mcp.css';

const fieldNames: Record<McpField, string> = { status: 'Status', quota_windows: 'Limits and balances', observation_times: 'Reading times', source_states: 'Source states', budget_thresholds: 'Budget warnings' };
type Draft = { accounts: Record<string, { handle: string; warn: string }>; fields: McpField[] };
const none: Draft = { accounts: {}, fields: [] };
const draftOf = ({ accounts, fields }: McpSettings): Draft => ({ accounts: Object.fromEntries(accounts.map(a => [a.profileId, { handle: a.handle, warn: a.budgetWarnPercent === null ? '' : String(a.budgetWarnPercent) }])), fields: mcpFields.filter(field => fields.includes(field)) });
const longest = 32;
const percent = (warn: string) => warn === '' || /^\d{1,3}$/.test(warn) && Number(warn) >= 1 && Number(warn) <= 100;

/** What another program on this computer may read. Nothing is chosen until the person chooses it. */
export function McpAccess({ profiles, active }: { profiles: ProfileRecord[]; active: boolean }) {
  const id = useId(), form = useRef<HTMLFormElement>(null);
  const [saved, setSaved] = useState<McpSettings | null>(null), [draft, setDraft] = useState<Draft>(none);
  const [failed, setFailed] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState<string | null>(null), [checked, setChecked] = useState(false), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active || saved) return;
    let current = true;
    setFailed(false);
    invoke('load_mcp_settings').then(value => { if (current) { setSaved(value); setDraft(draftOf(value)); } }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [active, saved, attempt]);
  if (!saved) return <Plate title="MCP access" region>{failed ? <><p className="operation-error" role="alert">MCP access could not be read.</p><div className="plate-keys"><Button variant="outline" onClick={() => setAttempt(n => n + 1)}>Try again</Button></div></> : <p role="status">Loading…</p>}</Plate>;

  const shown = profiles.filter(p => !p.archived || draft.accounts[p.id]), chosen = shown.filter(p => draft.accounts[p.id]);
  const budget = draft.fields.includes('budget_thresholds'), handles = chosen.map(p => draft.accounts[p.id]!.handle);
  const wrong = (handle: string) => handle.length > longest ? `Use up to ${longest} characters` : !/^[a-z0-9][a-z0-9_-]*$/.test(handle) ? 'Use a to z, 0 to 9, - and _' : handles.filter(other => other === handle).length > 1 ? 'Another account has this handle' : null;
  const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(saved));
  const edit = (next: Partial<Draft>) => { setDraft({ ...draft, ...next }); setError(null); };
  const setAccount = (profileId: string, value: { handle: string; warn: string } | null) => {
    const { [profileId]: _, ...rest } = draft.accounts;
    edit({ accounts: value ? { ...draft.accounts, [profileId]: value } : rest });
  };

  async function save(next: McpSettings, failure: string) {
    setSaving(true); setError(null);
    try { const value = await invoke('save_mcp_settings', { ...next, confirmed: true }); setSaved(value); setDraft(draftOf(value)); setChecked(false); }
    catch (cause) { setError(cause === 'invalid_arguments' ? 'Check the handles and warnings, then try again.' : failure); }
    finally { setSaving(false); }
  }
  function allow() {
    setChecked(true);
    if (chosen.some(p => wrong(draft.accounts[p.id]!.handle) || budget && !percent(draft.accounts[p.id]!.warn))) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    void save({ enabled: true, fields: draft.fields, accounts: chosen.map(p => { const { handle, warn } = draft.accounts[p.id]!; return { profileId: p.id, handle, budgetWarnPercent: budget && warn ? Number(warn) : null }; }) }, 'Access could not be saved. Try again.');
  }

  return <Plate title="MCP access" region>
    <form ref={form} className="mcp-access" noValidate aria-busy={saving} onSubmit={event => { event.preventDefault(); allow(); }}>
      <Line name="Programs on this computer"><strong className="mcp-state" data-on={saved.enabled || undefined}>{saved.enabled ? 'On' : 'Off'}</strong></Line>
      {saved.enabled && <Line name="Command"><Lcd><code>openusage mcp</code></Lcd></Line>}
      <h4>Accounts</h4>
      {shown.length === 0 && <p>No accounts</p>}
      {shown.map(({ id: profileId, label }) => {
        const own = draft.accounts[profileId], key = `${id}-${profileId}`;
        const fault = own && (checked || own.handle) ? wrong(own.handle) : null, over = !!own && !percent(own.warn);
        return <div key={profileId} className="mcp-account">
          <Line name={<bdi>{label}</bdi>}><Toggle label={label} on={!!own} disabled={saving} onChange={on => setAccount(profileId, on ? { handle: '', warn: '' } : null)} /></Line>
          {own && <div className="mcp-account-fields">
            <Field><FieldLabel htmlFor={`${key}-handle`}>Handle</FieldLabel><Input nativeInput id={`${key}-handle`} aria-label={`${label} handle`} value={own.handle} autoCapitalize="none" autoComplete="off" spellCheck={false} disabled={saving} aria-invalid={!!fault} aria-describedby={fault ? `${key}-fault` : undefined} onChange={event => setAccount(profileId, { ...own, handle: event.target.value })} /></Field>
            {budget && <Field><FieldLabel htmlFor={`${key}-warn`}>Warn at % used</FieldLabel><Input nativeInput id={`${key}-warn`} aria-label={`${label} budget warning`} type="number" min={1} max={100} step={1} value={own.warn} disabled={saving} aria-invalid={over} aria-describedby={over ? `${key}-over` : undefined} onChange={event => setAccount(profileId, { ...own, warn: event.target.value })} /></Field>}
            {fault && <p id={`${key}-fault`} className="operation-error">{fault}</p>}
            {budget && over && <p id={`${key}-over`} className="operation-error">Use 1 to 100</p>}
          </div>}
        </div>;
      })}
      <h4>Shared fields</h4>
      <div className="mcp-fields">{mcpFields.map(field => <Field key={field} disabled={saving}><FieldLabel className="toggle-line"><Checkbox nativeButton render={<button type="button" />} checked={draft.fields.includes(field)} disabled={saving} onCheckedChange={on => edit({ fields: mcpFields.filter(other => other === field ? on === true : draft.fields.includes(other)) })} />{fieldNames[field]}</FieldLabel></Field>)}</div>
      {error && <p className="operation-error" role="alert">{error}</p>}
      <div className="plate-keys">
        {(!saved.enabled || changed) && <Button type="submit" disabled={saving || !chosen.length || !draft.fields.length}>{saved.enabled ? 'Save access' : 'Allow access'}</Button>}
        {saved.enabled && <Button variant="destructive" disabled={saving} onClick={() => void save({ enabled: false, accounts: [], fields: [] }, 'Access is still on. Try to stop it again.')}>Stop access</Button>}
      </div>
    </form>
  </Plate>;
}
