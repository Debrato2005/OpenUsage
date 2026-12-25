import { useEffect, useState } from 'react';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Field, FieldLabel } from '../components/ui/field';
import { invoke } from '../contracts';
import { Lcd, Line } from '../machine/parts';
import { arrange, windowName, type TrayLimit, type TrayPreferences, type TrayState } from '../tray-contract';
import type { TileState } from './board';
import './tray.css';

const refreshLabels = { 30: 'Every 30 seconds', 60: 'Every minute', 300: 'Every 5 minutes', 900: 'Every 15 minutes' } as const;
const name = (limit: TrayLimit) => limit.remainingPercent === null ? `${limit.profileLabel} · Not available` : `${limit.profileLabel} · ${windowName(limit)}`;

/** The tile shows the icon's own ring: the share left of the limit the icon follows. */
export function trayTile(state: TrayState | null): TileState {
  if (!state) return { text: 'Not available', cells: Array(100).fill('off') };
  const visible = state.summary ? arrange(state.summary, state.preferences) : [];
  const shown = state.preferences.icon === 'tightest'
    ? visible.filter(l => l.remainingPercent !== null).sort((a, b) => a.remainingPercent! - b.remainingPercent!)[0]
    : visible.find(l => l.key === state.preferences.icon);
  const left = shown?.remainingPercent ?? null;
  const lit = left === null ? 0 : Math.round(left);
  const text = [state.available ? state.preferences.enabled ? 'In the tray' : 'Tray off' : 'No tray found', state.startAtLogin ? 'starts at login' : null].filter(Boolean).join(', ');
  return { text, search: 'tray panel widget menu bar startup login', cells: Array.from({ length: 100 }, (_, i) => i < lit ? 'on' : 'off') };
}

export function TraySettings({ active, onState }: { active: boolean; onState: (state: TrayState) => void }) {
  const [state, setState] = useState<TrayState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!active) return;
    let current = true;
    invoke('load_tray').then(value => { if (current) { setState(value); onState(value); } }).catch(() => { if (current) setError('Tray settings could not be loaded.'); });
    return () => { current = false; };
  }, [active, onState]);
  if (error && !state) return <p className="operation-error" role="alert">{error}</p>;
  if (!state) return <p role="status">Loading tray settings…</p>;
  const preferences = state.preferences;
  const apply = async (run: () => Promise<TrayState>) => {
    setBusy(true); setError(null);
    try { const next = await run(); setState(next); onState(next); }
    catch { setError('This change could not be saved. Try again.'); }
    finally { setBusy(false); }
  };
  const save = (next: Partial<TrayPreferences>) => apply(() => invoke('save_tray_preferences', { preferences: { ...preferences, ...next } }));
  const limits = state.summary?.limits ?? [];
  const ordered = state.summary ? arrange({ ...state.summary }, { ...preferences, hidden: [] }) : [];
  const move = (key: string, step: -1 | 1) => {
    const keys = ordered.map(l => l.key), from = keys.indexOf(key), to = from + step;
    if (from < 0 || to < 0 || to >= keys.length) return;
    [keys[from], keys[to]] = [keys[to]!, keys[from]!];
    void save({ order: keys });
  };
  return <div className="tray-settings" data-tray-settings aria-busy={busy}>
    <section className="plate rack"><h3>Background</h3>
    {!state.available && <p className="tray-host">No tray found: closing the window quits OpenUsage<small>GNOME needs the AppIndicator extension</small></p>}
    <Field disabled={busy}><FieldLabel className="tray-check toggle-line"><Checkbox nativeButton render={<button type="button" />} id="tray-enabled" checked={preferences.enabled} disabled={busy}
      onCheckedChange={checked => void save({ enabled: checked === true })} />Keep running in the tray when the window closes</FieldLabel></Field>
    <Field disabled={busy || state.startAtLogin === null}><FieldLabel className="tray-check toggle-line"><Checkbox nativeButton render={<button type="button" />} id="tray-start-at-login" checked={state.startAtLogin === true} disabled={busy || state.startAtLogin === null}
      onCheckedChange={checked => void apply(() => invoke('set_start_at_login', { enabled: checked === true }))} />Start at login, in the tray</FieldLabel></Field>
    </section>
    <section className="plate rack"><h3>Tray icon</h3>
    <Line name={<label htmlFor="tray-icon">Icon shows</label>}>
      <select id="tray-icon" value={preferences.icon} disabled={busy} onChange={event => void save({ icon: event.target.value })}>
        <option value="tightest">Lowest remaining limit</option>
        {limits.filter(l => l.remainingPercent !== null || l.key === preferences.icon).map(l => <option key={l.key} value={l.key}>{name(l)}</option>)}
      </select>
    </Line>
    <Field disabled={busy}><FieldLabel className="tray-check toggle-line"><Checkbox nativeButton render={<button type="button" />} id="tray-label" checked={preferences.label} disabled={busy}
      onCheckedChange={checked => void save({ label: checked === true })} />Show the percentage beside the icon</FieldLabel></Field>
    <Line name={<label htmlFor="tray-refresh">Update the tray</label>}>
      <select id="tray-refresh" value={preferences.refreshSeconds} disabled={busy} onChange={event => void save({ refreshSeconds: Number(event.target.value) as TrayPreferences['refreshSeconds'] })}>
        {Object.entries(refreshLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </Line>
    </section>
    <section className="plate rack"><h3>Panel</h3>
    <Field disabled={busy}><FieldLabel className="tray-check toggle-line"><Checkbox nativeButton render={<button type="button" />} id="tray-tools" checked={preferences.tools} disabled={busy}
      onCheckedChange={checked => void save({ tools: checked === true })} />Show today's tokens for each tool in the panel</FieldLabel></Field>
    <h4 className="tray-heading">Limits in the panel</h4>
    {ordered.length === 0 ? <p className="tray-empty">No accounts</p> : <ol className="tray-limits" aria-label="Limits in the panel">
      {ordered.map((limit, index) => <li key={limit.key} data-tray-limit={limit.key}>
        <Field disabled={busy}><FieldLabel className="tray-check toggle-line"><Checkbox nativeButton render={<button type="button" />} checked={!preferences.hidden.includes(limit.key)} disabled={busy}
          aria-label={`Show ${name(limit)}`}
          onCheckedChange={checked => void save({ hidden: checked === true ? preferences.hidden.filter(k => k !== limit.key) : [...preferences.hidden, limit.key] })} />{name(limit)}</FieldLabel></Field>
        <span className="tray-move">
          <Button variant="ghost" size="sm" disabled={busy || index === 0} aria-label={`Move ${name(limit)} up`} data-move="up" onClick={() => move(limit.key, -1)}>↑</Button>
          <Button variant="ghost" size="sm" disabled={busy || index === ordered.length - 1} aria-label={`Move ${name(limit)} down`} data-move="down" onClick={() => move(limit.key, 1)}>↓</Button>
        </span>
      </li>)}
    </ol>}
    <div className="plate-keys">
      <Button variant="outline" className="secondary-button" disabled={busy} data-open-panel onClick={() => void invoke('tray_action', { action: 'panel' })}>Open panel</Button>
    </div>
    </section>
    <section className="plate rack"><h3>Commands</h3>
      <Line name="Panel shortcut"><Lcd><code>openusage-desktop --panel</code></Lcd></Line>
      <Line name="Bar widgets"><Lcd><code>openusage widget --help</code></Lcd></Line>
    </section>
    {error && <p className="operation-error" role="alert">{error}</p>}
  </div>;
}
