import { useEffect, useRef, useState } from 'react';
import { invoke, type AgentActivity as Activity, type AgentSettingsChange, type AgentState } from './contracts';
import { Button } from './components/ui/button';
import './agent-activity.css';

const states: Record<AgentState, string> = { working: 'Working', awaiting_approval: 'Awaiting approval', idle: 'Idle', finished: 'Finished', unknown: 'Unknown' };
const counted = (count: number, noun: string) => `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`;
const POLL_MS = 2_000;

/** What each session does now, as its own hooks report it. Hidden while every tool is off. */
export function AgentActivity({ active }: { active: boolean }) {
  const [view, setView] = useState<Activity | null>(null);
  useEffect(() => {
    if (!active) return;
    let current = true;
    let timer: number | undefined;
    // Quiet time changes a state without any event, so the list reads again by itself.
    const load = () => void invoke('load_agent_activity').then(next => {
      if (!current) return;
      setView(now => JSON.stringify(now) === JSON.stringify(next) ? now : next);
      if (next.enabled) timer = window.setTimeout(load, POLL_MS);
    }, () => { if (current) setView(null); });
    load();
    return () => { current = false; window.clearTimeout(timer); };
  }, [active]);
  if (!view?.enabled) return null;
  return <section className="agent-activity" aria-labelledby="agent-activity-heading">
    <h2 id="agent-activity-heading">Agent activity</h2>
    {view.sessions.length === 0 ? <p>No sessions</p> : <ul tabIndex={0} aria-labelledby="agent-activity-heading">{view.sessions.map(session => <li key={session.id}>
      <Row name="Claude Code" state={session.state} counts={[counted(session.requests, 'request'), counted(session.toolCalls, 'tool call'), counted(session.failures, 'failure')]} />
      {session.agents.length > 0 && <ul aria-label="Subagents">{session.agents.map(agent => <li key={agent.id}>
        <Row name="Subagent" state={agent.state} counts={[counted(agent.toolCalls, 'tool call'), counted(agent.failures, 'failure')]} />
      </li>)}</ul>}
    </li>)}</ul>}
  </section>;
}

function Row({ name, state, counts }: { name: string; state: AgentState; counts: string[] }) {
  return <div className="agent-activity-row">
    <span>{name}</span>
    <strong data-agent-state={state}>{states[state]}</strong>
    <span className="agent-activity-counts">{counts.join(' · ')}</span>
  </div>;
}

const problems: Record<string, string> = {
  tool_command_missing: 'OpenUsage could not find its openusage command. Install it next to the app or on your PATH, then try again.',
  tool_settings_unreadable: 'OpenUsage cannot safely change the Claude Code settings.json. The file stays as it is. Check that it is valid JSON and not a link.',
  tool_settings_not_saved: 'OpenUsage could not save the Claude Code settings.json. Check the permissions of the file, then try again.',
};
const problem = (error: unknown) => typeof error === 'string' && problems[error] || 'OpenUsage could not change Claude Code activity. Try again.';

/** The switch in Settings. Turning on shows the exact settings change first (OU-SRC-012). */
export function AgentActivitySwitch() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [change, setChange] = useState<AgentSettingsChange | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const control = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    void invoke('load_agent_activity').then(view => { if (alive.current) setEnabled(view.enabled); }, () => {});
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (change && !node.open) { node.showModal(); cancel.current?.focus(); }
    else if (!change && node.open) { node.close(); control.current?.focus({ preventScroll: true }); }
  }, [change]);
  if (enabled === null) return null;

  async function run(step: () => Promise<void>) {
    setSaving(true); setError(null);
    try { await step(); } catch (failure: unknown) { if (alive.current) { setChange(null); setError(problem(failure)); } }
    finally { if (alive.current) setSaving(false); }
  }
  const save = (next: boolean) => run(async () => {
    const view = await invoke('set_agent_activity', { enabled: next, confirmed: true });
    if (alive.current) { setEnabled(view.enabled); setChange(null); }
  });
  const dismiss = () => { if (!saving) setChange(null); };

  return <section className="agent-activity-setting" aria-label="Agent activity">
    <label className="capability-switch">
      <input ref={control} type="checkbox" role="switch" aria-label="Claude Code activity" aria-checked={enabled} checked={enabled} disabled={saving}
        onChange={() => { void (enabled ? save(false) : run(async () => {
          const next = await invoke('preview_agent_activity');
          if (alive.current) setChange(next);
        })); }} />
      <span>Claude Code activity</span>
    </label>
    {error && <p className="operation-error" role="alert">{error}</p>}
    <dialog ref={dialog} className="noir-dialog" data-dialog-size="medium" aria-modal="true" aria-labelledby="agent-activity-title"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); dismiss(); }} onClose={event => { event.stopPropagation(); dismiss(); }}>
      {change && <>
        <div className="noir-dialog-head"><h2 id="agent-activity-title">Turn on Claude Code activity?</h2></div>
        <div className="noir-dialog-section">
          <p>OpenUsage adds these hooks to your settings. They keep session and call IDs, the kind of event and its time.</p>
          <dl className="agent-activity-change">
            <dt>File</dt><dd><code>{change.file}</code></dd>
            <dt>Command</dt><dd><code>{change.command}</code></dd>
            <dt>Events</dt><dd><ul>{change.hooks.map(hook => <li key={hook.event}><code>{hook.event}</code>{hook.matcher && <> matching <code>{hook.matcher}</code></>}</li>)}</ul></dd>
          </dl>
        </div>
        <div className="noir-dialog-foot"><div className="profile-actions" aria-busy={saving}>
          <Button ref={cancel} variant="outline" disabled={saving} onClick={dismiss}>Cancel</Button>
          <Button disabled={saving} onClick={() => { void save(true); }}>Turn on</Button>
        </div></div>
      </>}
    </dialog>
  </section>;
}
