import { useState } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type ProjectSwitch } from '../contracts';
import { localLogToolNames } from '../local-tools';
import { Modal } from './modal';
import { projectsChanged, useProjectSwitches } from './store';

type Ask = { kind: 'on' | 'delete'; choice: ProjectSwitch };

/** One switch for each tool that reports a project and its dates (OU-PROJ-001, OU-PROJ-003). */
export function ProjectSwitches({ busy, setBusy, onStarted }: { busy: boolean; setBusy: (busy: boolean) => void; onStarted: () => void }) {
  const switches = useProjectSwitches(true);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [failed, setFailed] = useState(false);
  const shown = switches?.filter(s => s.available || s.on || s.saved) ?? [];
  if (!shown.length) return null;

  function run(request: () => Promise<ProjectSwitch[]>, hide: boolean, done?: () => void) {
    setBusy(true); setFailed(false);
    void request().then(next => { projectsChanged({ switches: next, hide }); setAsk(null); done?.(); })
      .catch(() => { setFailed(true); setAsk(null); }).finally(() => setBusy(false));
  }
  const turnOn = (saved?: 'keep' | 'delete') => ask && run(() => invoke('save_project_switch', { tool: ask.choice.tool, on: true, ...(saved && { saved }) }), false, onStarted);
  const name = ask ? localLogToolNames[ask.choice.tool] : '';

  return <fieldset className="project-switches plate rack">
    <legend>Projects</legend>
    <ul>{shown.map(choice => { const tool = localLogToolNames[choice.tool]; return <li key={choice.tool}>
      {choice.available || choice.on ? <label className="project-switch toggle-line">
        <input type="checkbox" role="switch" aria-label={`${tool} projects`} aria-checked={choice.on} checked={choice.on} disabled={busy}
          onChange={() => choice.on ? run(() => invoke('save_project_switch', { tool: choice.tool, on: false }), true) : setAsk({ kind: 'on', choice })} />
        <span>{tool} projects</span>
      </label> : <span>{tool}</span>}
      {choice.saved && !choice.on && <Button variant="outline" disabled={busy} onClick={() => setAsk({ kind: 'delete', choice })}>Delete {tool} project names</Button>}
    </li>; })}</ul>
    {failed && <p className="operation-error" role="alert">OpenUsage could not save this choice. Try again.</p>}
    {ask?.kind === 'on' && <Modal title={`Turn on ${name} projects?`} size="compact" busy={busy} onClose={() => setAsk(null)} foot={<>
      <Button variant="outline" disabled={busy} onClick={() => setAsk(null)}>Cancel</Button>
      {ask.choice.saved ? <>
        <Button variant="outline" disabled={busy} onClick={() => turnOn('delete')}>Delete saved names</Button>
        <Button disabled={busy} onClick={() => turnOn('keep')}>Keep saved names</Button>
      </> : <Button disabled={busy} onClick={() => turnOn()}>Turn on</Button>}
    </>}>
      <p>OpenUsage will read these from the {name} logs and save them on this computer:</p>
      <ul className="project-fields"><li>Project names, without the full path</li><li>The sessions and token counts of each project</li></ul>
      <p>They leave this computer only in an export or backup when you choose to include them.</p>
      {ask.choice.saved && <p>Names from earlier use are still saved.</p>}
    </Modal>}
    {ask?.kind === 'delete' && <Modal title={`Delete ${name} project names?`} busy={busy} onClose={() => setAsk(null)} foot={<>
      <Button variant="outline" disabled={busy} onClick={() => setAsk(null)}>Cancel</Button>
      <Button variant="destructive-outline" disabled={busy} onClick={() => run(() => invoke('delete_project_names', { tool: ask.choice.tool }), true)}>Delete</Button>
    </>}>
      <p>This deletes the names, your changes to them and their links. Token totals stay.</p>
      <p>Earlier exports, backups and saved copies keep the names they already hold.</p>
    </Modal>}
  </fieldset>;
}
