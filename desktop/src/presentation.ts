// Presentation mode (OU-PROJ-003, SC-067). Names are replaced where a reply enters the page, so no view, label or cache can hold one.
import type { ActivityDashboard, LocalUsageView, PrivateSyncView, ProfileActivityAssociationReview, ProfileRemovalPreview, ProfileView, ProjectDetail, ProjectsReport, SavedAlertHistory } from './contracts.ts';
import { accountAlias, privateLabel, type SurfacesState } from './surface-contract.ts';
import type { TrayState } from './tray-contract.ts';

let mode: boolean | null = null, asked: Promise<void> | null = null;
const listeners = new Set<() => void>();
/** Null until the app has said which mode is on. */
export const presentation = () => mode;
export const subscribePresentation = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function learnPresentation(next: boolean) {
  if (next === mode) return;
  mode = next;
  for (const listener of listeners) listener();
}

const names = new Map<string, number>(), folders = new Map<string, number>();
const numbered = (seen: Map<string, number>, word: string, name: string) => { if (!seen.has(name)) seen.set(name, seen.size + 1); return `${word} ${seen.get(name)}`; };
const project = (name: string) => name === 'Unknown project' ? name : numbered(names, 'Project', name);
const account = (id: string, label: string) => privateLabel(label) ? accountAlias(id) : label;
const profiles = (view: ProfileView): ProfileView => ({ ...view, profiles: view.profiles.map(p => ({ ...p, label: account(p.id, p.label) })) });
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

/** The reply as the page may show it. The check of its shape comes first. */
export function present<T>(command: string, reply: T): T {
  if (command === 'load_surfaces' || command === 'set_presentation_mode') learnPresentation((reply as SurfacesState).presentationMode);
  const mask = (masks as Record<string, ((value: never) => unknown) | undefined>)[command];
  return mode && mask ? mask(reply as never) as T : reply;
}
/** A reply with names waits for the mode, so no name shows before it is known. One question serves them all. */
export function modeFor(command: string, ask: () => Promise<unknown>): Promise<void> | null {
  if (mode !== null || !(command in masks) || command === 'load_surfaces' || command === 'set_presentation_mode') return null;
  return asked ??= ask().then(state => learnPresentation((state as SurfacesState | null)?.presentationMode === true), () => learnPresentation(false));
}
