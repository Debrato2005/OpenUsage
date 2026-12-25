import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Field, FieldLabel } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { invoke } from '../contracts';
import { providerNames } from '../local-tools';
import { Lcd, Line, Plate } from '../machine/parts';
import { limitRow } from '../panel/row';
import { subscribePresentation } from '../presentation';
import { cycleRange, surfaceLimits, type PreviewState, type Surface, type SurfaceLimit, type SurfacesState } from '../surface-contract';
import { arrange, windowName, type TrayLimit, type TrayPreferences, type TrayState } from '../tray-contract';
import type { TileState } from './board';
import './tray.css';

const refreshLabels = { 30: 'Every 30 seconds', 60: 'Every minute', 300: 'Every 5 minutes', 900: 'Every 15 minutes' } as const;
const name = (limit: TrayLimit) => limit.remainingPercent === null ? `${limit.profileLabel} · Not available` : `${limit.profileLabel} · ${windowName(limit)}`;
const provider = (id: string) => (providerNames as Record<string, string>)[id] ?? id;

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
  return { text, search: 'tray panel widget menu bar startup login pace presentation hide names', cells: Array.from({ length: 100 }, (_, i) => i < lit ? 'on' : 'off') };
}

function Check({ id, label, on, disabled = false, onChange, ...rest }: { id?: string; label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void } & Record<`data-${string}`, string | undefined>) {
  return <Field disabled={disabled}><FieldLabel className="tray-check toggle-line"><Checkbox nativeButton render={<button type="button" />} id={id} checked={on} disabled={disabled} onCheckedChange={checked => onChange(checked === true)} {...rest} />{label}</FieldLabel></Field>;
}
function Choice<T extends string | number>({ id, label, value, options, onChange }: { id: string; label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return <Line name={<label htmlFor={id}>{label}</label>}><select id={id} value={value} onChange={event => { const next = options.find(([option]) => String(option) === event.target.value); if (next) onChange(next[0]); }}>
    {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}</select></Line>;
}

/** A draft that is saved while it is valid. Leaving the field drops a draft that is not. */
function Draft({ id, label, value, valid, onSave, ...rest }: { id: string; label: string; value: string; valid: (text: string) => boolean; onSave: (text: string) => void } & Pick<React.ComponentProps<'input'>, 'type' | 'min' | 'max' | 'maxLength' | 'inputMode'>) {
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);
  return <Line name={<label htmlFor={id}>{label}</label>}><Input nativeInput className="tray-input" id={id} {...rest} value={text} aria-invalid={!valid(text)}
    onChange={event => { const next = event.target.value; setText(next); if (valid(next) && next !== value) onSave(next); }} onBlur={() => { if (!valid(text)) setText(value); }} /></Line>;
}

const samples: readonly (readonly [PreviewState, string])[] = [['low', 'Low'], ['stale', 'Stale'], ['missing', 'Missing'], ['sign_in_needed', 'Sign-in needed']];
function Preview({ surface, presentation }: { surface: Surface; presentation: boolean }) {
  const [state, setState] = useState<PreviewState>('low'), [limit, setLimit] = useState<SurfaceLimit | null>(null), [failed, setFailed] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let current = true;
    invoke('load_surface_preview', { state }).then(value => { if (current) { setLimit(value.limits[0]!); setFailed(false); } }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [state]);
  useEffect(() => { if (limit) row.current?.replaceChildren(limitRow(limit, surface, Date.now(), presentation)); }, [limit, surface, presentation]);
  return <Plate title="Sample preview" data-surface-preview="">
    <div className="viz-segmented tray-samples" role="group" aria-label="Sample">{samples.map(([id, label]) => <Button key={id} variant="ghost" aria-pressed={state === id} data-preview-state={id} onClick={() => setState(id)}>{label}</Button>)}</div>
    {failed ? <p className="operation-error" role="alert">The sample could not be loaded.</p> : <div className="tray-sample" ref={row} data-preview-row />}
  </Plate>;
}

const loadFailed = 'Tray settings could not be loaded.', saveFailed = 'This change could not be saved. Try again.';

export function TraySettings({ active, onState }: { active: boolean; onState: (state: TrayState) => void }) {
  const [tray, setTray] = useState<TrayState | null>(null);
  const [view, setView] = useState<SurfacesState | null>(null);
  const [chosen, setChosen] = useState('panel');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // An edit shows at once and builds on the last one. The saves follow in the same order, so a quick second change never drops the first.
  const draft = useRef<SurfacesState | null>(null), queue = useRef<Promise<unknown>>(Promise.resolve()), waiting = useRef(0);
  const put = useCallback((next: SurfacesState) => { draft.current = next; setView(next); }, []);
  const load = useCallback(async () => {
    const [nextTray, next] = await Promise.allSettled([invoke('load_tray'), invoke('load_surfaces')]);
    if (nextTray.status === 'fulfilled') setTray(nextTray.value); else setError(loadFailed);
    if (next.status === 'fulfilled' && waiting.current === 0) put(next.value);
  }, [put]);
  useEffect(() => {
    if (!active) return;
    void load();
    const again = () => { if (waiting.current === 0) void load(); };
    // A widget can move, open or close while another window has the focus.
    window.addEventListener('focus', again);
    // The switch below saves while its own reply changes the mode, so this load never waits.
    const stop = subscribePresentation(() => { void load(); });
    return () => { window.removeEventListener('focus', again); stop(); };
  }, [active, load]);

  const panel = view?.surfaces.find(s => s.id === 'panel') ?? null;
  // The panel's own order, hidden limits and tools are also those of the tray menu.
  const preferences: TrayPreferences | null = tray && (panel ? { ...tray.preferences, order: panel.order, hidden: panel.hidden, tools: panel.metrics.showTools } : tray.preferences);
  const shape = JSON.stringify(preferences);
  useEffect(() => { if (tray && preferences) onState({ ...tray, preferences }); }, [tray, shape, onState]);
  if (error === loadFailed && !tray) return <p className="operation-error" role="alert">{error}</p>;
  if (!tray || !preferences) return <p role="status">Loading tray settings…</p>;

  const send = (ask: () => Promise<SurfacesState>) => {
    waiting.current += 1; setError(null);
    queue.current = queue.current.then(ask).then(next => { waiting.current -= 1; if (waiting.current === 0) put(next); }, async () => {
      waiting.current -= 1; setError(saveFailed);
      if (waiting.current === 0) await load();
    });
  };
  const surface = view?.surfaces.find(s => s.id === chosen) ?? panel, isPanel = surface?.kind === 'panel';
  const edit = (change: (now: Surface) => Partial<Surface>) => {
    const now = draft.current?.surfaces.find(s => s.id === surface?.id);
    if (!now || !draft.current) return;
    const next = { ...now, ...change(now) };
    put({ ...draft.current, surfaces: draft.current.surfaces.map(s => s.id === next.id ? next : s) });
    send(() => invoke('save_surface_preferences', { surface: next }));
  };
  const set = (change: Partial<Surface>) => edit(() => change);
  const metric = (change: Partial<Surface['metrics']>) => edit(now => ({ metrics: { ...now.metrics, ...change } }));
  const present = (enabled: boolean) => { if (draft.current) put({ ...draft.current, presentationMode: enabled }); send(() => invoke('set_presentation_mode', { enabled })); };
  const apply = async (run: () => Promise<TrayState>) => {
    setBusy(true); setError(null);
    try { setTray(await run()); }
    catch { setError(saveFailed); }
    finally { setBusy(false); }
  };
  const save = (next: Partial<TrayPreferences>) => apply(async () => { await queue.current; return invoke('save_tray_preferences', { preferences: { ...preferences, ...next } }); });
  const openWidget = async (instance: string) => {
    setError(null);
    try {
      await queue.current;
      await invoke('tray_action', { action: 'widget', instance });
      put(await invoke('load_surfaces')); setChosen(instance);
    } catch { setError('The widget could not be opened.'); }
  };
  const addWidget = () => {
    const taken = new Set(view?.surfaces.map(s => s.id));
    let number = 2; while (taken.has(`widget-${number}`)) number += 1;
    void openWidget(taken.has('default') ? `widget-${number}` : 'default');
  };

  const limits = tray.summary?.limits ?? [], all = view?.summary?.limits ?? [];
  // The same order as the surface: the limits of one provider stay together.
  const ordered = view?.summary && surface ? surfaceLimits(view.summary, { ...surface, hidden: [] }) : [];
  const move = (key: string, step: -1 | 1) => {
    const from = ordered.findIndex(l => l.key === key), other = ordered[from + step], limit = ordered[from];
    if (!limit || !other) return;
    const keys = ordered.map(l => l.key);
    if (other.provider === limit.provider) [keys[from], keys[from + step]] = [other.key, key];
    else {
      const names = [...new Set(ordered.map(l => l.provider))], at = names.indexOf(limit.provider);
      [names[at], names[at + step]] = [names[at + step]!, names[at]!];
      keys.splice(0, keys.length, ...names.flatMap(id => ordered.filter(l => l.provider === id).map(l => l.key)));
    }
    edit(now => ({ order: [...keys, ...now.order.filter(k => !keys.includes(k))] }));
  };
  const accounts = [...new Map(all.map(l => [l.profileId, l.profileLabel]))], providers = [...new Set(all.map(l => l.provider))];
  const scope = !surface ? '' : ((s): string => s.limits.length || s.profiles.length + s.providers.length > 1 ? 'chosen' : s.profiles.length ? `account:${s.profiles[0]}` : s.providers.length ? `provider:${s.providers[0]}` : 'all')(surface.scope);
  const scopes: (readonly [string, string])[] = [['all', 'All accounts'], ...providers.map(id => [`provider:${id}`, provider(id)] as const), ...accounts.map(([id, label]) => [`account:${id}`, label] as const)];
  if (!scopes.some(([id]) => id === scope)) scopes.push([scope, 'Chosen accounts']);
  const sizes = [...new Set([4, 6, 8, 12, 16, surface?.pageSize ?? 8])].sort((a, b) => a - b).map(n => [n, String(n)] as const);
  const monitors: (readonly [string, string])[] = [['', 'Where it was last'], ['primary', 'Primary monitor']];
  if (surface?.monitor && surface.monitor !== 'primary') monitors.push([surface.monitor, surface.monitor]);

  return <div className="tray-settings" data-tray-settings data-tray-available={String(tray.available)} aria-busy={busy}>
    <Plate title="Background">
      {!tray.available && <p className="tray-host">No tray found: closing the window quits OpenUsage<small>GNOME needs the AppIndicator extension</small></p>}
      <Check id="tray-enabled" label="Keep running in the tray when the window closes" on={preferences.enabled} disabled={busy} onChange={enabled => void save({ enabled })} />
      <Check id="tray-start-at-login" label="Start at login, in the tray" on={tray.startAtLogin === true} disabled={busy || tray.startAtLogin === null} onChange={enabled => void apply(() => invoke('set_start_at_login', { enabled }))} />
    </Plate>
    <Plate title="Tray icon">
      <Line name={<label htmlFor="tray-icon">Icon shows</label>}>
        <select id="tray-icon" value={preferences.icon} disabled={busy} onChange={event => void save({ icon: event.target.value })}>
          <option value="tightest">Lowest remaining limit</option>
          {limits.filter(l => l.remainingPercent !== null || l.key === preferences.icon).map(l => <option key={l.key} value={l.key}>{name(l)}</option>)}
        </select>
      </Line>
      <Check id="tray-label" label="Show the percentage beside the icon" on={preferences.label} disabled={busy} onChange={label => void save({ label })} />
      <Line name={<label htmlFor="tray-refresh">Update the tray</label>}>
        <select id="tray-refresh" value={preferences.refreshSeconds} disabled={busy} onChange={event => void save({ refreshSeconds: Number(event.target.value) as TrayPreferences['refreshSeconds'] })}>
          {Object.entries(refreshLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Line>
    </Plate>
    {view && surface && <>
      <Plate title="Panel and widgets">
        <Line name={<label htmlFor="surface-select">Settings for</label>}><select id="surface-select" data-surface-select value={surface.id} onChange={event => setChosen(event.target.value)}>
          {view.surfaces.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></Line>
        {!isPanel && <Draft key={surface.id} id="surface-name" label="Name" value={surface.name} maxLength={64} valid={text => text.trim() === text && text !== ''} onSave={value => set({ name: value })} />}
        {!isPanel && <Check id="surface-enabled" label="Open at login" on={surface.enabled} onChange={enabled => set({ enabled })} />}
        <Choice id="surface-scope" label="Accounts" value={scope} options={scopes} onChange={value => {
          const [kind, ...rest] = value.split(':'), id = rest.join(':');
          if (value !== 'chosen') set({ scope: { limits: [], profiles: kind === 'account' ? [id] : [], providers: kind === 'provider' ? [id] : [] } });
        }} />
        {!isPanel && <Choice id="surface-monitor" label="Monitor" value={surface.monitor ?? ''} options={monitors} onChange={value => set({ monitor: value || null })} />}
        <div className="plate-keys">
          {isPanel ? <Button variant="outline" data-open-panel onClick={() => void invoke('tray_action', { action: 'panel' }).catch(() => setError('The panel could not be opened.'))}>Open panel</Button>
            : <Button variant="outline" data-open-widget onClick={() => void openWidget(surface.id)}>Open widget</Button>}
          <Button variant="outline" data-add-widget onClick={addWidget}>Add widget</Button>
          <Button variant="outline" data-reset-surface onClick={() => { const { id } = surface; send(() => invoke('reset_surface_preferences', { id })); }}>Reset</Button>
          {!isPanel && <Button variant="outline" data-remove-widget onClick={() => { const { id } = surface; setChosen('panel'); send(() => invoke('remove_surface_instance', { id })); }}>Remove widget</Button>}
        </div>
      </Plate>
      <Plate title="Shown">
        <Choice id="surface-direction" label="Percentages" value={surface.direction} options={[['remaining', 'Left'], ['used', 'Used']]} onChange={direction => set({ direction })} />
        <Check id="surface-metric-percent" label="Percentage" on={surface.metrics.showPercent} onChange={showPercent => metric({ showPercent })} />
        <Check id="surface-metric-reset" label="Time to the reset" on={surface.metrics.showReset} onChange={showReset => metric({ showReset })} />
        <Check id="surface-metric-age" label="Age of the reading" on={surface.metrics.showAge} onChange={showAge => metric({ showAge })} />
        <Check id="surface-metric-tools" label="Today's tokens for each tool" on={surface.metrics.showTools} onChange={showTools => metric({ showTools })} />
        <Check id="surface-pace-state" label="Pace" on={surface.paceState} onChange={paceState => set({ paceState })} />
        <Check id="surface-pace-mark" label="Even pace mark" on={surface.paceMark} onChange={paceMark => set({ paceMark })} />
        <Check id="surface-pace-projection" label="Projected use at the reset" on={surface.paceProjection} onChange={paceProjection => set({ paceProjection })} />
      </Plate>
      <Plate title="Layout">
        <Choice id="surface-view" label="Rows" value={surface.view} options={[['expanded', 'Expanded'], ['compact', 'Compact']]} onChange={value => set({ view: value })} />
        <Choice id="surface-density" label="Spacing" value={surface.density} options={[['comfortable', 'Comfortable'], ['compact', 'Compact']]} onChange={density => set({ density })} />
        <Choice id="surface-columns" label="Columns" value={surface.columns} options={[[1, '1'], [2, '2']]} onChange={columns => set({ columns })} />
        <Choice id="surface-page-size" label="Limits on a page" value={surface.pageSize} options={sizes} onChange={pageSize => set({ pageSize })} />
        <Choice id="surface-accent" label="Color" value={surface.accent} options={[['neutral', 'Neutral'], ['amber', 'Amber']]} onChange={accent => set({ accent })} />
        <Check id="surface-cycle-enabled" label="Turn the pages" on={surface.cycleEnabled} onChange={cycleEnabled => set({ cycleEnabled })} />
        <Draft key={surface.id} id="surface-cycle-seconds" label="Seconds on a page" type="number" inputMode="numeric" min={cycleRange.min} max={cycleRange.max} value={String(surface.cycleSeconds)}
          valid={text => /^\d{1,3}$/.test(text) && Number(text) >= cycleRange.min && Number(text) <= cycleRange.max} onSave={value => set({ cycleSeconds: Number(value) })} />
      </Plate>
      <Plate title={isPanel ? 'Limits in the tray and panel' : 'Limits in the widget'}>
        {ordered.length === 0 ? <p className="tray-empty">{all.length ? 'No limits' : 'No accounts'}</p> : <ol className="tray-limits" aria-label="Limits">
          {ordered.map((limit, index) => <li key={limit.key} data-tray-limit={limit.key}>
            <Check label={name(limit)} on={!surface.hidden.includes(limit.key)} onChange={on => edit(now => ({ hidden: on ? now.hidden.filter(k => k !== limit.key) : [...now.hidden, limit.key] }))} />
            <span className="tray-move">
              <Button variant="ghost" size="sm" disabled={index === 0} aria-label={`Move ${name(limit)} up`} data-move="up" onClick={() => move(limit.key, -1)}>↑</Button>
              <Button variant="ghost" size="sm" disabled={index === ordered.length - 1} aria-label={`Move ${name(limit)} down`} data-move="down" onClick={() => move(limit.key, 1)}>↓</Button>
            </span>
          </li>)}
        </ol>}
      </Plate>
      <Preview surface={surface} presentation={view.presentationMode} />
      <Plate title="Presentation">
        <Check data-presentation-mode="" id="presentation-mode" label="Hide names, and amounts in the panel and widgets" on={view.presentationMode} onChange={present} />
      </Plate>
    </>}
    <Plate title="Commands">
      <Line name="Panel shortcut"><Lcd><code>openusage-desktop --panel</code></Lcd></Line>
      <Line name="Widget shortcut"><Lcd><code>openusage-desktop --widget</code></Lcd></Line>
      <Line name="Bar widgets"><Lcd><code>openusage widget --help</code></Lcd></Line>
    </Plate>
    {error && <p className="operation-error" role="alert">{error}</p>}
  </div>;
}
