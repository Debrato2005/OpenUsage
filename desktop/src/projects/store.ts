import { useEffect, useSyncExternalStore } from 'react';
import { invoke, type ProjectSwitch } from '../contracts';

// The switches of all tools. Null until the app can read them, so nothing offers project names before that.
let switches: ProjectSwitch[] | null = null;
let revision = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const publish = () => { for (const listener of listeners) listener(); };

/** Saved names changed, so each view reads its data again. With hide, no view keeps a name on screen until then. */
export function projectsChanged({ switches: next, hide = false }: { switches?: ProjectSwitch[]; hide?: boolean } = {}) {
  if (next) switches = next;
  revision += 1;
  publish();
  if (hide) window.dispatchEvent(new Event('openusage:names-hidden'));
  window.dispatchEvent(new Event('openusage:scanned'));
}

export async function readProjectSwitches() {
  const before = revision;
  try {
    const next = await invoke('load_project_switches');
    if (before !== revision || JSON.stringify(next) === JSON.stringify(switches)) return;
    // Names show only while a switch is on, so nothing needs to go unless one went off.
    if (switches?.some(was => was.on && !next.find(now => now.tool === was.tool)?.on)) projectsChanged({ switches: next, hide: true });
    else { switches = next; publish(); }
  } catch { /* Without an answer, the last known switches stay. */ }
}

export const projectsRevision = () => revision;
export const useProjectsRevision = () => useSyncExternalStore(subscribe, projectsRevision);
export function useProjectSwitches(active: boolean) {
  useEffect(() => { if (active) void readProjectSwitches(); }, [active]);
  return useSyncExternalStore(subscribe, () => switches);
}
