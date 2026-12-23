import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './components/ui/button';
import { Checkbox } from './components/ui/checkbox';
import { invoke, type LocalLogTool, type LocalLogToolStatus, type LocalLogsView } from './contracts';
import './local-logs.css';
import { DisplayTime } from './time-display';
import { ProjectSwitches } from './projects/switches';
import { compactCount } from './usage-format';
import { localLogToolNames, localLogToolTints, orderedTools } from './local-tools';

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
  // 'start' asks Rust for a scan. 'follow' polls a scan that a Save already queued.
  const [mode, setMode] = useState<false | 'start' | 'follow'>(false);
  const running = mode !== false;
  const [result, setResult] = useState('');
  useEffect(() => {
    if (!mode) return;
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
      setMode(false);
    };
    void poll(mode === 'start');
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [mode, onSaved]);
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(''), 4500);
    return () => window.clearTimeout(timer);
  }, [result]);
  return {
    running, result,
    start: () => { setResult(''); setMode('start'); },
    follow: () => { setResult(''); setMode(current => current || 'follow'); },
  };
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
  // Track explicit unticks relative to live detected tools so hidden or newly found tools stay untouched.
  const [unticked, setUnticked] = useState<LocalLogTool[]>([]);
  const selected = detected.filter(t => !unticked.includes(t));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  return <section className="startup-panel local-log-consent" aria-labelledby="local-log-consent-heading">
    <div className="startup-content">
      <h1 id="local-log-consent-heading">Local logs</h1>
      <LocalLogChoice tools={detected} selected={selected} onChange={next => setUnticked(prev => orderedTools([
        ...prev.filter(t => !next.includes(t)),
        ...selected.filter(t => !next.includes(t)),
      ]))} disabled={busy || saving} />
      <Button className="primary-button" disabled={busy || saving} onClick={() => {
        setSaving(true); setFailed(false);
        const withdrawn = orderedTools(detected.filter(t => unticked.includes(t)));
        void invoke('save_local_log_consent', withdrawn.length ? { tools: selected, withdrawn } : { tools: selected })
          .then(onSaved).catch(() => setFailed(true)).finally(() => setSaving(false));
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

type ToolUsage = Map<LocalLogTool, bigint> | 'loading' | 'unavailable';

// Read saved counts only. Folder detection and permission are not evidence of use.
export function useToolUsage(logs: LocalLogsView | null): ToolUsage {
  const [usage, setUsage] = useState<ToolUsage>('unavailable');
  const enabled = !!logs?.tools.some(t => t.granted && t.detected);
  const lastScan = logs?.scan.lastScanAtUtc;
  useEffect(() => {
    if (!enabled) { setUsage('unavailable'); return; }
    let current = true;
    setUsage('loading');
    void invoke('load_local_usage', { days: 30, period: 'day' }).then(view => {
      if (!current) return;
      setUsage(view.scope === 'combined' && view.available && view.dated
        ? new Map(view.tools.filter(t => !t.logsGone).map(t => [t.tool, BigInt(t.totalTokens)]))
        : 'unavailable');
    }).catch(() => { if (current) setUsage('unavailable'); });
    return () => { current = false; };
  }, [enabled, lastScan]);
  return enabled ? usage : 'unavailable';
}

export function usedTools(logs: LocalLogsView | null, usage: ToolUsage) {
  if (!logs || typeof usage === 'string') return null;
  return orderedTools(logs.tools.filter(t => {
    const count = usage.get(t.tool);
    return t.detected && t.granted && !t.replacement && count !== undefined && count > 0n;
  }).map(t => t.tool));
}

// The open pane shows recorded token volume; the closed tile identifies tools.
function ToolActivity({ tools, usage, active, onPoint }: {
  tools: LocalLogTool[];
  usage: Map<LocalLogTool, bigint>;
  active: LocalLogTool | null;
  onPoint: (tool: LocalLogTool | null) => void;
}) {
  const total = tools.reduce((sum, tool) => sum + usage.get(tool)!, 0n);
  // Round cumulative boundaries, so the picture always fills exactly 100 squares.
  let running = 0n, boundary = 0;
  const bands = tools.map(tool => {
    const tokens = usage.get(tool)!;
    const start = boundary;
    running += tokens;
    boundary = Number((running * 100n + total / 2n) / total);
    return { tool, tokens, start, end: boundary };
  });
  const highlight = bands.some(b => b.tool === active && b.end > b.start);
  return <figure className="tool-activity" aria-labelledby="tool-activity-title" onPointerLeave={() => onPoint(null)}>
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {bands.map(({ tool, start, end }) => <g key={tool} data-tint={localLogToolTints[tool]} data-dim={highlight && active !== tool || undefined}
        onPointerEnter={() => onPoint(tool)}>
        {Array.from({ length: end - start }, (_, i) => <rect key={i} x={1 + ((start + i) % 10) * 10} y={1 + Math.floor((start + i) / 10) * 10} width="8" height="8" />)}
      </g>)}
    </svg>
    <figcaption>
      <span id="tool-activity-title">Tokens · Last 30 days</span>
      <dl>{bands.map(({ tool, tokens }) => <div key={tool} data-tint={localLogToolTints[tool]} data-active={tool === active || undefined}
        onPointerEnter={() => onPoint(tool)}>
        <dt>{localLogToolNames[tool]}</dt><dd>{compactCount(tokens)}</dd>
      </div>)}</dl>
    </figcaption>
  </figure>;
}

/** The Settings control that changes the choice (OU-LOG-002). */
export function LocalLogSettings({ busy, setBusy, onSaved, scan, view, usage }: { view: LocalLogsView | null; usage: ToolUsage; scan: ReturnType<typeof useLogScan>; busy: boolean; setBusy: (busy: boolean) => void; onSaved?: (view: LocalLogsView) => void }) {
  const granted = view ? orderedTools(view.tools.filter(t => t.granted).map(t => t.tool)) : [];
  // Track per-tool edits relative to live consent so a background discovery keeps its new default (OU-LOG-022, OU-UI-031).
  const [edits, setEdits] = useState<Partial<Record<LocalLogTool, boolean>>>({});
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pointed, setPointed] = useState<LocalLogTool | null>(null);
  const [focused, setFocused] = useState<LocalLogTool | null>(null);
  const [toolStatus, setToolStatus] = useState<LocalLogToolStatus | null>(null);
  useEffect(() => {
    if (!view) { setToolStatus(null); return; }
    let activeReq = true;
    void invoke('load_local_log_tool_status')
      .then(next => { if (activeReq) setToolStatus(next); })
      .catch(() => { if (activeReq) setToolStatus(null); });
    return () => { activeReq = false; };
  }, [view?.scan.state, view?.scan.lastScanAtUtc]);
  const active = pointed ?? focused;
  if (!view) return <section className="local-log-settings" aria-label="Local logs"><p>Local logs unavailable</p></section>;
  const choice = orderedTools(view.tools.filter(t => edits[t.tool] ?? t.granted).map(t => t.tool));
  const changed = choice.join() !== granted.join();
  const recent = usedTools(view, usage);
  return <section className="local-log-settings" aria-label="Local logs">
    <div className="tool-access">
      {view.tools.length === 0 ? <p>No tool logs on this device</p> : <>
        <fieldset className="tool-sources" disabled={busy}>
          <legend>Read token counts from local logs</legend>
          <div className="tool-list">
            {view.tools.map(({ tool, detected, granted: allowed, replacement }) => {
              const status = toolStatus?.tools.find(entry => entry.tool === tool);
              const scanFailed = status?.scanFailed ?? false;
              const incomplete = status?.incomplete ?? false;
              const lastScanAtUtc = status?.lastScanAtUtc ?? null;
              const enabled = detected || allowed;
              const count = usage instanceof Map ? usage.get(tool) : undefined;
              const value = replacement || !detected || !allowed ? null : count !== undefined ? compactCount(count)
                : usage === 'loading' ? 'Loading…' : usage === 'unavailable' ? 'Unavailable' : 'No saved count';
              return <div key={tool}><label className="tool-source" data-missing={!enabled || undefined} data-active={tool === active || undefined}
                onPointerEnter={() => setPointed(tool)} onPointerLeave={() => setPointed(null)}
                onFocus={() => setFocused(tool)} onBlur={() => setFocused(null)}>
                <span>
                  <b>{localLogToolNames[tool]}</b>
                  <span id={`source-${tool}`}>{replacement ? 'Folder changed' : scanFailed ? 'Scan failed' : detected ? 'Logs found' : 'Logs not found'}{incomplete ? ' · Incomplete' : ''}{!replacement && lastScanAtUtc ? <> · <DisplayTime value={lastScanAtUtc} /></> : null}</span>
                  {value !== null && <span id={`usage-${tool}`} className={recent?.includes(tool) ? 'sr-only' : undefined}>
                    <span aria-hidden="true"> · </span><span className="sr-only">Tokens in 30 days: </span>{value}{count === 0n && <span aria-hidden="true"> tokens</span>}
                  </span>}
                </span>
                <Checkbox nativeButton render={<button type="button" />} id={`local-log-${tool}`} name={`local-log-${tool}`}
                  aria-label={localLogToolNames[tool]} aria-describedby={value === null ? `source-${tool}` : `source-${tool} usage-${tool}`}
                  checked={choice.includes(tool)} disabled={busy || !enabled}
                  onCheckedChange={checked => {
                    setFailed(false);
                    const nextChecked = checked === true;
                    setEdits(prev => {
                      const next = { ...prev };
                      if (nextChecked === allowed) delete next[tool];
                      else next[tool] = nextChecked;
                      return next;
                    });
                  }} />
              </label>
                {replacement && <Button aria-label={`Use new folder for ${localLogToolNames[tool]}`} disabled={busy || changed} onClick={() => {
                  setBusy(true); setFailed(false);
                  void invoke('save_local_log_consent', { tools: [tool], replacement })
                    .then(next => { onSaved?.(next); if (next.scan.state === 'running') scan.follow(); })
                    .catch(() => setFailed(true)).finally(() => setBusy(false));
                }}>Use new folder</Button>}
              </div>;
            })}
          </div>
        </fieldset>
        <div className="tool-actions">
          <span role="status">{choice.length} selected{changed && !saving ? ' · Unsaved changes' : ''}</span>
          <Button className="primary-button" disabled={busy || !changed} onClick={() => {
            setBusy(true); setSaving(true); setFailed(false);
            const withdrawn = granted.filter(t => edits[t] === false);
            void invoke('save_local_log_consent', withdrawn.length ? { tools: choice, withdrawn } : { tools: choice }).then(next => { setEdits({}); onSaved?.(next); if (next.scan.state === 'running') scan.follow(); })
              .catch(() => setFailed(true)).finally(() => { setSaving(false); setBusy(false); });
          }}>{saving ? 'Saving…' : 'Save'}</Button>
        </div>
        {failed && <p className="operation-error" role="alert">OpenUsage could not save this choice. Try again.</p>}
      </>}
      <ProjectSwitches busy={busy} setBusy={setBusy} onStarted={scan.follow} />
      <div className="tool-actions tool-scan">
        <span>{view.scan.state === 'unavailable' ? 'Scanner unavailable' : view.scan.lastScanAtUtc
          ? <>Last scan<DisplayTime value={view.scan.lastScanAtUtc} /></> : 'No saved scan'}</span>
        <ScanLogsButton scan={scan} disabled={busy || changed} />
      </div>
      {view.scan.state === 'failed' && <p className="operation-error" role="alert">{toolStatus?.failedTools.length
        ? `Could not read logs for ${toolStatus.failedTools.map(t => localLogToolNames[t]).join(', ')}. Previously saved totals are still available.`
        : 'Some local logs could not be read. Previously saved totals are still available.'}</p>}
    </div>
    {recent && recent.length > 0 && usage instanceof Map && <ToolActivity tools={recent} usage={usage} active={active} onPoint={setPointed} />}
  </section>;
}
