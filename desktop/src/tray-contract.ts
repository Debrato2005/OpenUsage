// The tray, its compact panel and the Tray settings read one Rust-built state.
export type TrayMark = 'stale' | 'unknown' | 'not_available' | 'reset_passed' | 'no_evidence';
export type TrayLimit = {
  key: string; profileId: string; profileLabel: string; limitName: string | null; durationMins: number | null;
  remainingPercent: number | null; resetsAtUtc: string | null; observedAtUtc: string | null; mark: TrayMark | null; pace?: LimitPace;
};
// Exact basis points of the used quota. A number that is not known stays null.
export type LimitPace = { state: 'fast_burn' | 'on_pace' | 'idle' | 'not_available'; evenPaceBp: number | null; rateBpPerHour: number | null; projectedUsedBp: number | null };
export type TrayTool = { tool: string; date: string; timeZone: string; tokens: string };
export type TraySummary = { monitoring: 'running' | 'paused' | 'stopped'; limits: TrayLimit[]; tools: TrayTool[] };
export type TrayPreferences = { enabled: boolean; order: string[]; hidden: string[]; icon: string; label: boolean; tools: boolean; refreshSeconds: 30 | 60 | 300 | 900 };
export type TrayState = { available: boolean; preferences: TrayPreferences; startAtLogin: boolean | null; summary: TraySummary | null };

const marks = ['stale', 'unknown', 'not_available', 'reset_passed', 'no_evidence'];
export const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const text = (v: unknown) => typeof v === 'string' && v.length < 512;
export const nullable = (v: unknown, check: (v: unknown) => boolean) => v === null || check(v);
const percent = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100;
export const strings = (v: unknown) => Array.isArray(v) && v.length <= 64 && v.every(text);

const basisPoints = (v: unknown) => Number.isSafeInteger(v);
const isPace = (v: unknown): v is LimitPace => object(v) && ['fast_burn', 'on_pace', 'idle', 'not_available'].includes(v.state as string)
  && nullable(v.evenPaceBp, basisPoints) && nullable(v.rateBpPerHour, basisPoints) && nullable(v.projectedUsedBp, basisPoints);
export function isTrayLimit(v: unknown): v is TrayLimit {
  return object(v) && text(v.key) && text(v.profileId) && text(v.profileLabel) && nullable(v.limitName, text)
    && nullable(v.durationMins, n => Number.isSafeInteger(n) && (n as number) > 0) && nullable(v.remainingPercent, percent)
    && nullable(v.resetsAtUtc, text) && nullable(v.observedAtUtc, text) && nullable(v.mark, m => marks.includes(m as string)) && (v.pace === undefined || isPace(v.pace));
}
export const isTrayTool = (v: unknown): v is TrayTool => object(v) && text(v.tool) && text(v.date) && text(v.timeZone) && typeof v.tokens === 'string' && /^\d{1,40}$/.test(v.tokens);
export const isTrayPreferences = (v: unknown): v is TrayPreferences => object(v) && typeof v.enabled === 'boolean' && strings(v.order) && strings(v.hidden)
  && text(v.icon) && typeof v.label === 'boolean' && typeof v.tools === 'boolean' && [30, 60, 300, 900].includes(v.refreshSeconds as number);
export function isTrayState(v: unknown): v is TrayState {
  return object(v) && typeof v.available === 'boolean' && isTrayPreferences(v.preferences) && nullable(v.startAtLogin, b => typeof b === 'boolean')
    && nullable(v.summary, s => object(s) && ['running', 'paused', 'stopped'].includes(s.monitoring as string)
      && Array.isArray(s.limits) && s.limits.every(isTrayLimit) && Array.isArray(s.tools) && s.tools.every(isTrayTool));
}

/** Visible limits in the chosen order; the same rule as the Rust tray. */
export function arrange(summary: TraySummary, preferences: TrayPreferences): TrayLimit[] {
  const position = (key: string) => { const index = preferences.order.indexOf(key); return index < 0 ? Infinity : index; };
  return summary.limits.map((limit, index) => ({ limit, index })).filter(({ limit }) => !preferences.hidden.includes(limit.key))
    .sort((a, b) => position(a.limit.key) - position(b.limit.key) || a.index - b.index).map(({ limit }) => limit);
}
export function windowName(limit: TrayLimit) {
  const m = limit.durationMins;
  if (m === null) return limit.limitName ?? 'Quota';
  return m % 1440 === 0 ? `${m / 1440}d` : m % 60 === 0 ? `${m / 60}h` : `${m}m`;
}
export const markText: Record<TrayMark, string> = { stale: 'Stale', unknown: 'Freshness unknown', not_available: 'Not available', reset_passed: 'Reset time passed', no_evidence: 'No reading record' };
export function resetText(at: string | null, now: number) {
  if (at === null) return 'Reset time Not available';
  const seconds = Math.floor((Date.parse(at) - now) / 1000);
  if (!(seconds > 0)) return 'Reset time passed';
  const d = Math.floor(seconds / 86400), h = Math.floor(seconds % 86400 / 3600), m = Math.floor(seconds % 3600 / 60);
  return d > 0 ? `Resets in ${d}d ${h}h` : `Resets in ${h}h ${m}m`;
}
