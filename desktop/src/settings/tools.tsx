import { useEffect, useState } from 'react';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { invoke, type LocalLogTool, type LocalLogToolStatus, type LocalLogsView } from '../contracts';
import { ScanLogsButton, type useLogScan } from '../local-logs';
import { localLogToolNames, localLogToolTints, orderedTools } from '../local-tools';
import { ProjectSwitches } from '../projects/switches';
import { DisplayTime } from '../time-display';
import { compactCount } from '../usage-format';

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
  return <figure className="tool-activity plate rack" aria-labelledby="tool-activity-title" onPointerLeave={() => onPoint(null)}>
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
  if (!view) return <section className="local-log-settings" aria-label="Local logs"><p className="plate rack">Local logs unavailable</p></section>;
  const choice = orderedTools(view.tools.filter(t => edits[t.tool] ?? t.granted).map(t => t.tool));
  const changed = choice.join() !== granted.join();
  const recent = usedTools(view, usage);
  return <section className="local-log-settings" aria-label="Local logs">
    <div className="tool-access plate rack">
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
              return <div key={tool}><label className="tool-source toggle-line" data-missing={!enabled || undefined} data-active={tool === active || undefined}
                onPointerEnter={() => setPointed(tool)} onPointerLeave={() => setPointed(null)}
                onFocus={() => setFocused(tool)} onBlur={() => setFocused(null)}>
                <span className="tool-name">
                  <b><i className="lamp" data-tint={localLogToolTints[tool]} data-off={!choice.includes(tool) || undefined} aria-hidden="true" />{localLogToolNames[tool]}</b>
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
    <ProjectSwitches busy={busy} setBusy={setBusy} onStarted={scan.follow} />
  </section>;
}
