import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './components/ui/button';
import { Checkbox } from './components/ui/checkbox';
import { invoke, type LocalLogTool, type LocalLogsView } from './contracts';
import './local-logs.css';
import { localLogToolNames, orderedTools } from './local-tools';

export { localLogToolNames, orderedTools } from './local-tools';

/** Loads the local log view. A failure gives null, so no consent list appears. */
export function useLocalLogs(enabled: boolean, revision: string | number = 0) {
  const [view, setView] = useState<LocalLogsView | null>(null);
  const savedRevision = useRef(0);
  const updateView = useCallback((next: LocalLogsView | null) => {
    savedRevision.current += 1;
    setView(next);
  }, []);
  useEffect(() => {
    if (!enabled) { setView(null); return; }
    let current = true;
    const startedAtRevision = savedRevision.current;
    void invoke('load_local_logs')
      .then(value => { if (current && startedAtRevision === savedRevision.current) setView(value); })
      .catch(() => { if (current && startedAtRevision === savedRevision.current) setView(null); });
    return () => { current = false; };
  }, [enabled, revision]);
  return [view, updateView] as const;
}

export function useLogScan(onSaved: (view: LocalLogsView) => void) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState('');
  useEffect(() => {
    if (!running) return;
    let stopped = false;
    let timer = 0;
    const poll = async (start: boolean) => {
      try {
        const next = await invoke(start ? 'scan_local_logs' : 'load_local_logs');
        if (stopped) return;
        onSaved(next);
        if (next.scan.state === 'running') {
          timer = window.setTimeout(() => void poll(false), 750);
          return;
        }
        window.dispatchEvent(new Event('openusage:scanned'));
        setResult(next.scan.state === 'unavailable' ? 'Scanner unavailable'
          : next.scan.state === 'failed' ? 'Some logs failed'
          : next.tools.some(t => t.detected && t.granted) ? 'Scanned' : 'No enabled logs');
      } catch {
        if (stopped) return;
        setResult('Scan failed');
      }
      setRunning(false);
    };
    void poll(true);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [running, onSaved]);
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(''), 4500);
    return () => window.clearTimeout(timer);
  }, [result]);
  return { running, result, start: () => { setResult(''); setRunning(true); } };
}

export function ScanLogsButton({ scan, disabled }: { scan: ReturnType<typeof useLogScan>; disabled: boolean }) {
  return <Button type="button" variant="outline" data-scan-logs aria-label="Scan local logs"
    title="Scan local logs with ccusage" aria-disabled={disabled || scan.running}
    onClick={() => { if (!disabled && !scan.running) scan.start(); }}>
    <span aria-live="polite">{scan.running ? 'Scanning…' : scan.result || 'Scan local logs'}</span>
  </Button>;
}

/** One checkbox for each tool (OU-LOG-001, OU-LOG-002). */
export function LocalLogChoice({ tools, selected, onChange, disabled }: {
  tools: LocalLogTool[]; selected: LocalLogTool[]; onChange: (next: LocalLogTool[]) => void; disabled: boolean;
}) {
  return <fieldset className="local-log-choice" disabled={disabled}>
    <legend>Read token counts from local logs</legend>
    {tools.map(tool => <label key={tool} className="local-log-tool">
      <Checkbox nativeButton render={<button type="button" />} id={`local-log-${tool}`} name={`local-log-${tool}`}
        checked={selected.includes(tool)} disabled={disabled}
        onCheckedChange={checked => onChange(orderedTools(checked === true ? [...selected, tool] : selected.filter(t => t !== tool)))} />
      <span>{localLogToolNames[tool]}</span>
    </label>)}
  </fieldset>;
}

/** The one consent step for a workspace that has no saved choice yet. */
export function LocalLogConsent({ view, busy, onSaved }: { view: LocalLogsView; busy: boolean; onSaved: (view: LocalLogsView) => void }) {
  const detected = orderedTools(view.tools.filter(t => t.detected).map(t => t.tool));
  const [selected, setSelected] = useState<LocalLogTool[]>(detected);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  return <section className="startup-panel local-log-consent" aria-labelledby="local-log-consent-heading">
    <div className="startup-content">
      <h1 id="local-log-consent-heading">Local logs</h1>
      <LocalLogChoice tools={detected} selected={selected} onChange={setSelected} disabled={busy || saving} />
      <Button className="primary-button" disabled={busy || saving} onClick={() => {
        setSaving(true); setFailed(false);
        void invoke('save_local_log_consent', { tools: selected }).then(onSaved).catch(() => setFailed(true)).finally(() => setSaving(false));
      }}>{saving ? 'Saving…' : 'Continue'}</Button>
      {failed && <p className="operation-error" role="alert">OpenUsage could not save this choice. Try again.</p>}
    </div>
  </section>;
}

/** The consent step for an existing workspace with no saved choice. Escape does not skip it. */
export function LocalLogConsentDialog(props: { view: LocalLogsView; busy: boolean; onSaved: (view: LocalLogsView) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const current = dialog.current; if (current && !current.open) current.showModal(); }, []);
  return <dialog ref={dialog} className="local-log-dialog noir-dialog" data-dialog-size="narrow" aria-labelledby="local-log-consent-heading" onCancel={event => event.preventDefault()}>
    <LocalLogConsent {...props} />
  </dialog>;
}

/** The Settings control that changes the choice (OU-LOG-002). */
export function LocalLogSettings({ busy, setBusy, onSaved, scan, view }: { view: LocalLogsView | null; scan: ReturnType<typeof useLogScan>; busy: boolean; setBusy: (busy: boolean) => void; onSaved?: (view: LocalLogsView) => void }) {
  const granted = view ? orderedTools(view.tools.filter(t => t.granted).map(t => t.tool)) : [];
  const [selected, setSelected] = useState<LocalLogTool[] | null>(null);
  const [failed, setFailed] = useState(false);
  if (!view) return <section className="local-log-settings" aria-labelledby="local-log-settings-heading"><h2 id="local-log-settings-heading">Local logs</h2><p>Not available</p></section>;
  const choice = selected ?? granted;
  const changed = choice.join() !== granted.join();
  return <section className="local-log-settings" aria-labelledby="local-log-settings-heading">
    <h2 id="local-log-settings-heading">Local logs</h2>
    <ScanLogsButton scan={scan} disabled={busy || changed} />
    {view.tools.length === 0 ? <p>No tool logs on this device</p> : <>
      <LocalLogChoice tools={view.tools.map(t => t.tool)} selected={choice} onChange={setSelected} disabled={busy} />
      <Button variant="outline" disabled={busy || !changed} onClick={() => {
        setBusy(true); setFailed(false);
        void invoke('save_local_log_consent', { tools: choice }).then(next => { setSelected(null); onSaved?.(next); })
          .catch(() => setFailed(true)).finally(() => setBusy(false));
      }}>Save</Button>
    </>}
    {view.scan.state === 'failed' && <p className="operation-error" role="alert">Some local logs could not be read. Previously saved totals are still available.</p>}
    {failed && <p className="operation-error" role="alert">OpenUsage could not save this choice. Try again.</p>}
  </section>;
}
