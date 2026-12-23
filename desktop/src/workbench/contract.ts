export type Scope = { limitId: string; role: 'primary' | 'secondary'; minutes: number };
export type Sample = {
  run: string; at: number; remaining: number; reset: number | null; generation: string | null;
  eligible: boolean; confirmedReset: boolean;
};
export type WindowReport = {
  window: Scope; current: Sample | null; available: boolean; reserve: number | null; alerts: boolean; margin: number | null; watched: boolean;
  ghost: { usualTwice: number | null; differenceTwice: number | null; matches: Sample[]; unstable: number; noSample: number; unusual: 'below' | 'above' | null } | null;
  weekly: { samples: number; reached: number; gaps: number; crossings: number; recoveries: number };
  history: { above: number | null; eligible: number; excluded: number };
  changes: Sample[]; movement: { start: number; end: number; points: number; minimum: number } | null;
  prediction: Prediction | null;
};
/** Derived on the device (SC-041). Never a provider reading. */
export type Prediction =
  | { kind: 'pace'; at: number; windows: number }
  | { kind: 'range'; low: number; high: number | null; windows: number }
  | { kind: 'lasts'; windows: number };
export type Report = {
  profileId: string; bindingId: string | null; runId: string | null; windows: WindowReport[];
  blocks: { id: string; start: number; end: number | null }[];
  events: { id: string; kind: 'reserve' | 'recovered' | 'renewal'; observedAt: string; state: string;
    limitId: string | null; role: string | null; reserve: number | null; deadline: string | null }[];
  visitedAt: number | null; ghost: boolean; renewal: boolean; weather: boolean; truncated: boolean;
};
export type Change =
  | { kind: 'reserve'; runId: string; window: Scope; reserve: number | null; alerts: boolean }
  | { kind: 'watch'; runId: string; windows: Scope[] }
  | { kind: 'cancel_watch' | 'visit' }
  | { kind: 'start'; bindingId: string }
  | { kind: 'end' | 'delete' | 'dismiss'; id: string }
  | { kind: 'ghost' | 'renewal' | 'weather'; enabled: boolean };
export type Coverage = {
  both: number; onlyA: number; onlyB: number; neither: number; unknown: number;
  checks: [number, 'both' | 'a' | 'b' | 'neither' | 'unknown'][];
};

type Row = Record<string, unknown>;
function shape(row: unknown, list: string): row is Row {
  const keys = list.split(' ');
  return !!row && typeof row === 'object' && !Array.isArray(row) && Object.keys(row).length === keys.length && keys.every(k => Object.hasOwn(row, k));
}
const boolean = (v: unknown) => typeof v === 'boolean';
const id = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const integer = (v: unknown, low = 0, high = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= low && v <= high;
const date = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v));
const pct = (v: unknown) => integer(v, 0, 100);
const key = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 1024;
const role = (v: unknown) => v === 'primary' || v === 'secondary';
const sample = (s: unknown) => shape(s, 'at run remaining reset generation eligible confirmedReset')
  && integer(s.at) && id(s.run) && pct(s.remaining) && (s.reset === null || integer(s.reset, -62135596800000))
  && (s.generation === null || id(s.generation)) && boolean(s.eligible) && boolean(s.confirmedReset);
const counts = (v: unknown, list: string) => shape(v, list) && Object.values(v).every(n => integer(n));
function prediction(p: unknown) {
  if (!p || typeof p !== 'object') return false;
  const v = p as Row;
  return v.kind === 'pace' ? shape(v, 'kind at windows') && integer(v.at) && integer(v.windows, 0, 30)
    : v.kind === 'range' ? shape(v, 'kind low high windows') && integer(v.low) && (v.high === null || integer(v.high, v.low as number)) && integer(v.windows, 10, 30)
    : v.kind === 'lasts' && shape(v, 'kind windows') && integer(v.windows, 0, 30);
}
function windowReport(w: unknown) {
  if (!shape(w, 'window current available reserve alerts margin watched ghost weekly history changes movement prediction')) return false;
  const { window: k, ghost: g, history: h, movement: m, prediction: p } = w;
  return shape(k, 'limitId role minutes') && key(k.limitId) && role(k.role) && integer(k.minutes, 1)
    && (w.current === null || sample(w.current)) && boolean(w.available) && boolean(w.alerts) && boolean(w.watched)
    && (w.reserve === null || integer(w.reserve, 0, 99)) && (w.margin === null || integer(w.margin, -99, 100))
    && (g === null || shape(g, 'usualTwice differenceTwice matches unstable noSample unusual') && integer(g.unstable) && integer(g.noSample)
      && (g.unusual === null || g.unusual === 'below' || g.unusual === 'above') && (g.unusual === null || g.usualTwice !== null)
      && Array.isArray(g.matches) && g.matches.length <= 30 && g.matches.every(sample)
      && (g.usualTwice === null ? g.differenceTwice === null : g.matches.length >= 5 && integer(g.usualTwice, 0, 200) && integer(g.differenceTwice, -200, 200)))
    && counts(w.weekly, 'samples reached gaps crossings recoveries')
    && shape(h, 'above eligible excluded') && integer(h.eligible) && integer(h.excluded) && (h.above === null || integer(h.above, 0, h.eligible))
    && Array.isArray(w.changes) && w.changes.length <= 2048 && w.changes.every(sample)
    && (m === null || shape(m, 'start end points minimum') && integer(m.start) && integer(m.end, m.start + 1) && pct(m.points) && pct(m.minimum))
    && (p === null || prediction(p));
}
export function isReport(r: unknown): r is Report {
  return shape(r, 'profileId bindingId runId windows blocks events visitedAt ghost renewal weather truncated') && id(r.profileId)
    && (r.bindingId === null || id(r.bindingId)) && (r.runId === null || id(r.runId))
    && Array.isArray(r.windows) && r.windows.length <= 128 && r.windows.every(windowReport) && r.windows.every(w => w.current === null || w.current.run === r.runId)
    && Array.isArray(r.blocks) && r.blocks.length <= 100 && r.blocks.every(b => shape(b, 'id start end') && id(b.id)
      && integer(b.start) && (b.end === null || integer(b.end, b.start)))
    && Array.isArray(r.events) && r.events.length <= 100 && r.events.every(e =>
      shape(e, 'id kind observedAt state limitId role reserve deadline') && id(e.id) && date(e.observedAt)
      && typeof e.kind === 'string' && typeof e.state === 'string' && ['renewal', 'reserve', 'recovered'].includes(e.kind) && ['queued', 'combined', 'dismissed', 'uncertain', 'submitted', 'failed', 'suppressed'].includes(e.state)
      && (e.role === null || role(e.role)) && (e.reserve === null || pct(e.reserve)) && (e.limitId === null || key(e.limitId))
      && (e.deadline === null || date(e.deadline)))
    && (r.visitedAt === null || integer(r.visitedAt)) && boolean(r.ghost) && boolean(r.renewal) && boolean(r.weather) && boolean(r.truncated);
}
export function isCoverage(r: unknown): r is Coverage {
  if (!shape(r, 'both onlyA onlyB neither unknown checks') || !Array.isArray(r.checks) || r.checks.length > 8928) return false;
  const seen = { both: 0, a: 0, b: 0, neither: 0, unknown: 0 };
  let previous: number | undefined;
  for (const item of r.checks) {
    if (!Array.isArray(item) || item.length !== 2 || !integer(item[0]) || typeof item[1] !== 'string' || !Object.hasOwn(seen, item[1])) return false;
    if (previous !== undefined && item[0] - previous !== 300000) return false;
    previous = item[0];
    seen[item[1] as keyof typeof seen]++;
  }
  return r.both === seen.both && r.onlyA === seen.a && r.onlyB === seen.b && r.neither === seen.neither && r.unknown === seen.unknown;
}

/** Community Weather (SC-041). A report is null when the service could not be reached. */
export type WeatherReport = { status: 'not_enough' } | { status: 'reported'; blockStart: string; sharePercent: number; unusual: boolean | null };
export type WeatherGroupView = { provider: string; plan: string; minutes: number; profileIds: string[]; report: WeatherReport | null };
export type WeatherView = { groups: WeatherGroupView[]; voted: boolean };
function weatherReport(r: unknown) {
  if (!r || typeof r !== 'object') return false;
  const v = r as Row;
  return v.status === 'not_enough' ? shape(v, 'status')
    : v.status === 'reported' && shape(v, 'status blockStart sharePercent unusual') && date(v.blockStart) && integer(v.sharePercent, 0, 100)
      && (v.sharePercent as number) % 5 === 0 && (v.unusual === null || boolean(v.unusual));
}
export function isWeatherView(r: unknown): r is WeatherView {
  return shape(r, 'groups voted') && boolean(r.voted) && Array.isArray(r.groups) && r.groups.length <= 64 && r.groups.every(g =>
    shape(g, 'provider plan minutes profileIds report') && key(g.provider) && key(g.plan) && integer(g.minutes, 1, 44640)
    && Array.isArray(g.profileIds) && g.profileIds.length >= 1 && g.profileIds.every(id) && (g.report === null || weatherReport(g.report)));
}
