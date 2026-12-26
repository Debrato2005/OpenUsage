// Presentation mode (OU-PROJ-003, SC-067). Names are replaced where a reply enters the page, so no view, label or cache can hold one.
import type { ActivityDashboard, LocalUsageView, PrivateSyncView, ProfileActivityAssociationReview, ProfileRemovalPreview, ProfileView, ProjectDetail, ProjectsReport, SavedAlertHistory } from './contracts.ts';
import { accountAlias, privateLabel, type SurfacesState } from './surface-contract.ts';
import type { TrayState } from './tray-contract.ts';

// Known is true when the app has said which mode is on. After failed reads the mode is off but not known, so every next read asks again.
let mode: boolean | null = null, known = false, asked: Promise<void> | null = null;
const listeners = new Set<() => void>();
/** Null until the first question has ended. */
export const presentation = () => mode;
export const presentationKnown = () => known;
export const subscribePresentation = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function setMode(next: boolean) {
  if (next === mode) return;
  mode = next;
  for (const listener of listeners) listener();
}

const names = new Map<string, number>(), folders = new Map<string, number>();
const numbered = (seen: Map<string, number>, word: string, name: string) => { if (!seen.has(name)) seen.set(name, seen.size + 1); return `${word} ${seen.get(name)}`; };
const project = (name: string) => name === 'Unknown project' ? name : numbered(names, 'Project', name);
const account = (id: string, label: string) => privateLabel(label) ? accountAlias(id) : label;
const profiles = (view: ProfileView): ProfileView => ({ ...view, profiles: view.profiles.map(({ returnedEmail: _, ...p }) => ({ ...p, label: account(p.id, p.label) })) });
const row = (r: ProjectsReport['projects'][number]) => r.id === null ? r : { ...r, alias: project(r.alias) };
const linked = <T extends { alias: string }>(list: T[]) => list.map(p => ({ ...p, alias: project(p.alias) }));
const summary = <T extends TrayState | SurfacesState>(state: T): T => state.summary ? { ...state, summary: { ...state.summary, limits: state.summary.limits.map(l => ({ ...l, profileLabel: account(l.profileId, l.profileLabel), limitName: null })) } } : state;
const association = (v: ProfileActivityAssociationReview) => ({ ...v, previous: { ...v.previous, email: 'Hidden' }, current: { ...v.current, email: 'Hidden' } });
const sync = (v: PrivateSyncView): PrivateSyncView => v.sharing ? { ...v, sharing: { ...v.sharing, accounts: v.sharing.accounts.map(a => ({ ...a, label: account(a.id, a.label) })) } } : v;

const masks = {
  list_profiles: profiles, create_profile: profiles, rename_profile: profiles, set_profile_archived: profiles, sign_out_profile: profiles, apply_profile_removal: profiles,
  prepare_profile_removal: (v: ProfileRemovalPreview) => ({ ...v, label: account(v.profileId, v.label) }),
  load_alert_history: (v: SavedAlertHistory) => ({ ...v, events: v.events.map(e => ({ ...e, profileLabel: account(e.profileId, e.profileLabel) })) }),
  load_activity_dashboard: (v: ActivityDashboard) => ({ ...v, members: v.members.map(m => ({ ...m, label: account(m.profileId, m.label) })) }),
  load_local_usage: (v: LocalUsageView) => ({ ...v,
    projects: v.projects.map(p => ({ ...p, project: project(p.project) })), sessions: v.sessions.map(s => s.project === null ? s : { ...s, project: project(s.project) }),
    scopes: v.scopes.map(s => s.folder === null ? s : { ...s, folder: numbered(folders, 'Folder', s.folder) }) }),
  load_projects: (v: ProjectsReport) => ({ ...v, projects: v.projects.map(row) }),
  load_project: (v: ProjectDetail) => ({ ...v, row: row(v.row), linked: linked(v.linked), others: linked(v.others) }),
  review_profile_collection_association: association, review_profile_activity_association: association, review_profile_quota_association: association,
  load_private_sync: sync, begin_private_sync_link: sync, cancel_private_sync_link: sync, sync_private_now: sync, set_private_sync_paused: sync, set_private_sync_sharing: sync, load_private_sync_browsers: sync, revoke_private_sync_browser: sync, unlink_private_sync: sync,
  load_tray: summary, save_tray_preferences: summary, set_start_at_login: summary,
  load_surfaces: summary, save_surface_preferences: summary, remove_surface_instance: summary, reset_surface_preferences: summary, set_presentation_mode: summary,
};

const masked = (command: string): command is keyof typeof masks => Object.hasOwn(masks, command);
/** The reply as the page may show it. The check of its shape comes first. */
export function present<T>(command: string, reply: T): T {
  if (command === 'load_surfaces' || command === 'set_presentation_mode') { known = true; setMode((reply as SurfacesState).presentationMode); }
  return mode && masked(command) ? (masks[command] as (value: never) => unknown)(reply as never) as T : reply;
}
function answer(state: unknown) {
  if (known) return;
  const on = (state as SurfacesState | null)?.presentationMode;
  if (typeof on !== 'boolean') throw new Error('Unknown presentation mode');
  known = true;
  setMode(on);
}
/** A reply with names waits for the mode, so no name shows before it is known. One question serves them all.
 * The first question repeats once, so one failed read shows no name. If the app still gives no answer, names show until it does. */
export function modeFor(command: string, ask: () => Promise<unknown>): Promise<void> | null {
  if (known || !masked(command) || command === 'load_surfaces' || command === 'set_presentation_mode') return null;
  return asked ??= ask().then(answer).catch(error => { if (mode !== null) throw error; return ask().then(answer); })
    .catch(() => { if (mode === null) setMode(false); }).finally(() => { asked = null; });
}
