// The compact surfaces: the tray panel and the floating widgets. The page and the settings read one Rust-built state.
import { isTrayLimit, isTrayTool, nullable, object, strings, text, type TrayLimit, type TrayMark, type TrayTool } from './tray-contract.ts';

export type Surface = {
  id: string; kind: 'panel' | 'widget'; name: string; enabled: boolean;
  scope: { profiles: string[]; providers: string[]; limits: string[] };
  metrics: { showPercent: boolean; showReset: boolean; showTools: boolean; showAge: boolean };
  order: string[]; hidden: string[];
  direction: 'remaining' | 'used'; density: 'compact' | 'comfortable'; view: 'compact' | 'expanded';
  columns: 1 | 2; pageSize: number; cycleEnabled: boolean; cycleSeconds: number;
  paceState: boolean; paceMark: boolean; paceProjection: boolean;
  accent: 'neutral' | 'amber'; monitor: string | null;
  bounds: { x: number; y: number; width: number; height: number } | null;
};
export type SurfaceLimit = TrayLimit & { provider: string; connectionState: string };
export type SurfaceSummary = { monitoring: 'running' | 'paused' | 'stopped'; signInActive: boolean; limits: SurfaceLimit[]; tools: TrayTool[] };
export type SurfacesState = { presentationMode: boolean; surfaces: Surface[]; summary: SurfaceSummary | null };
export type PreviewState = 'low' | 'stale' | 'missing' | 'sign_in_needed';
export type SurfacePreview = SurfaceSummary & { sample: true };

const flags = (v: unknown, keys: string[]) => object(v) && keys.every(key => typeof v[key] === 'boolean');
const whole = (v: unknown, from: number, to: number) => Number.isInteger(v) && (v as number) >= from && (v as number) <= to;
const one = (v: unknown, of: string[]) => of.includes(v as string);
export const cycleRange = { min: 5, max: 300 };

const isSurface = (v: unknown): v is Surface => object(v) && text(v.id) && one(v.kind, ['panel', 'widget']) && text(v.name)
  && object(v.scope) && strings(v.scope.profiles) && strings(v.scope.providers) && strings(v.scope.limits)
  && flags(v.metrics, ['showPercent', 'showReset', 'showTools', 'showAge']) && strings(v.order) && strings(v.hidden)
  && one(v.direction, ['remaining', 'used']) && one(v.density, ['compact', 'comfortable']) && one(v.view, ['compact', 'expanded'])
  && whole(v.columns, 1, 2) && whole(v.pageSize, 1, 16) && whole(v.cycleSeconds, cycleRange.min, cycleRange.max)
  && flags(v, ['enabled', 'cycleEnabled', 'paceState', 'paceMark', 'paceProjection']) && one(v.accent, ['neutral', 'amber']) && nullable(v.monitor, text)
  && nullable(v.bounds, b => object(b) && [b.x, b.y, b.width, b.height].every(Number.isSafeInteger));
const isSummary = (v: unknown): v is SurfaceSummary => object(v) && one(v.monitoring, ['running', 'paused', 'stopped']) && typeof v.signInActive === 'boolean'
  && Array.isArray(v.limits) && v.limits.every(l => isTrayLimit(l) && text((l as SurfaceLimit).provider) && text((l as SurfaceLimit).connectionState) && l.pace !== undefined)
  && Array.isArray(v.tools) && v.tools.every(isTrayTool);
export const isSurfacesState = (v: unknown): v is SurfacesState => object(v) && typeof v.presentationMode === 'boolean'
  && Array.isArray(v.surfaces) && v.surfaces.every(isSurface) && nullable(v.summary, isSummary);
export const isSurfacePreview = (v: unknown): v is SurfacePreview => object(v) && v.sample === true && isSummary(v) && v.limits.length > 0;

/** The limits of one surface: those it can show in its order, with each provider together. */
export function surfaceLimits(summary: SurfaceSummary, surface: Surface): SurfaceLimit[] {
  const { profiles, providers, limits } = surface.scope;
  const within = (list: string[], value: string) => !list.length || list.includes(value);
  const position = (key: string) => { const index = surface.order.indexOf(key); return index < 0 ? Infinity : index; };
  const shown = summary.limits.map((limit, index) => ({ limit, index }))
    .filter(({ limit }) => within(profiles, limit.profileId) && within(providers, limit.provider) && within(limits, limit.key) && !surface.hidden.includes(limit.key))
    .sort((a, b) => position(a.limit.key) - position(b.limit.key) || a.index - b.index).map(({ limit }) => limit);
  return [...new Set(shown.map(limit => limit.provider))].flatMap(provider => shown.filter(limit => limit.provider === provider));
}

/** An email address, a path or a credential in place of a name; the same rule as the Rust notifications. */
export const privateLabel = (label: string) => /[@/\\]/.test(label) || /^\s*(?:sk-|Bearer )/.test(label);
export const accountAlias = (profileId: string) => `Account ${profileId.slice(0, 8)}`;
export const signInNeeded = (limit: { connectionState?: string }) => limit.connectionState === 'authentication_required' || limit.connectionState === 'unauthorized';
/** The colour of a meter follows what is left. A marked reading and an account that must sign in have no live colour. */
export function level(limit: { mark: TrayMark | null; remainingPercent: number | null; connectionState?: string }) {
  const left = limit.remainingPercent;
  return limit.mark || left === null || signInNeeded(limit) ? 'marked' : left >= 50 ? 'plenty' : left >= 20 ? 'low' : 'critical';
}
