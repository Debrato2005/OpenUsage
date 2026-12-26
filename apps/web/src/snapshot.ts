import { allTools, type LocalLogTool } from '../../../desktop/src/local-tools';

const MAX_U64 = 18_446_744_073_709_551_615n;
const MAX_PACKET = 1024 * 1024;
// The desktop refuses to seal more than this (OU-SCALE-002).
const MAX_JSON = 16 * 1024 * 1024;
const HEADER = 22;
const PART_HEADER = 58;

export const desktopId = (value: unknown): value is string => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
export const decimal = (value: unknown): value is string => typeof value === 'string'
  && /^(0|[1-9][0-9]{0,38})$/.test(value);
export const counter = (value: unknown): value is string => decimal(value)
  && value !== '0' && value.length <= 20 && BigInt(value) <= MAX_U64;
const utc = (value: unknown): value is string => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(value) && Number.isFinite(Date.parse(value));
export const date = (value: unknown): value is string => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().slice(0, 10) === value;
const label = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9._:+-]{1,128}$/.test(value);
const alias = (value: unknown): value is string => typeof value === 'string'
  && /^[A-Za-z0-9 ._-]{1,48}$/.test(value) && value.trim() === value;
export const providers = ['codex', 'claude', 'gemini', 'antigravity', 'github-copilot', 'kiro',
  'openrouter', 'glm', 'deepseek', 'kimi', 'minimax', 'cline'] as const;
export type ProfileProvider = (typeof providers)[number];
const isProvider = (value: unknown): value is ProfileProvider => providers.some(item => item === value);
const sourceMethod = (value: unknown): value is string => typeof value === 'string'
  && /^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,127}$/.test(value) && !value.includes('..');
const tool = (value: unknown): value is LocalLogTool => allTools.some(item => item === value);
const int = (value: unknown, max: number): value is number => typeof value === 'number'
  && Number.isSafeInteger(value) && value >= 0 && value <= max;
const zone = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 100) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; }
};
export const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function invalid(): never { throw new Error('Invalid snapshot'); }
function check<T>(value: unknown, valid: (value: unknown) => value is T): T {
  if (!valid(value)) invalid();
  return value;
}
function optional<T>(value: unknown, read: (value: unknown) => T): T | null {
  return value === null ? null : read(value);
}
function list<T>(value: unknown, read: (value: unknown) => T, max = 131_072): T[] {
  if (!Array.isArray(value) || value.length > max) invalid();
  return value.map(read);
}

function amount(value: unknown) { return check(value, decimal); }
function instant(value: unknown) { return check(value, utc); }
function day(value: unknown) { return check(value, date); }
function text(value: unknown) { return check(value, label); }
const paceState = (value: unknown): value is 'idle' | 'on_pace' | 'fast_burn' | 'not_available' =>
  value === 'idle' || value === 'on_pace' || value === 'fast_burn' || value === 'not_available';
const whole = (value: unknown): value is number => Number.isSafeInteger(value);

function pace(value: unknown) {
  const row = check(value, record);
  return {
    state: check(row.state, paceState),
    even: optional(row.evenPaceBp, value => check(value, whole)),
    projected: optional(row.projectedUsedBp, value => check(value, whole)),
  };
}

function windowReading(value: unknown) {
  const row = check(value, record);
  if (!int(row.usedPercent, 100)) invalid();
  return {
    used: row.usedPercent, minutes: optional(row.windowDurationMins, amount),
    reset: optional(row.resetsAtUtc, instant),
    // A reset that no reading has confirmed yet. It stays while the provider already names a later one.
    pendingReset: optional(row.pendingResetAtUtc ?? row.resetsAtUtc, instant), resetState: optional(row.resetState, text),
    pace: optional(row.pace ?? null, pace),
  };
}

function profile(value: unknown) {
  const row = check(value, record);
  if (typeof row.archived !== 'boolean') invalid();
  const provider = check(row.provider, isProvider);
  return {
    id: check(row.accountId, desktopId), alias: optional(row.alias, value => check(value, alias)),
    provider,
    state: text(row.connectionState), archived: row.archived,
    quota: optional(row.quota, value => {
      const data = check(value, record);
      return {
        observed: instant(data.observedAtUtc), method: check(data.sourceMethod, sourceMethod), scope: text(data.scope),
        windows: list(data.limits, value => {
          const limit = check(value, record);
          return [optional(limit.primary, windowReading), optional(limit.secondary, windowReading)];
        }).flatMap(pair => pair.filter(item => item !== null)),
      };
    }),
    subscriptions: list(row.subscriptions, value => {
      const plan = check(value, record);
      if (typeof plan.currency !== 'string' || !/^[A-Z]{3}$/.test(plan.currency)
        || !int(plan.currencyScale, 6) || typeof plan.archived !== 'boolean') invalid();
      return {
        currency: plan.currency, scale: plan.currencyScale, amount: optional(plan.amountMinor, amount),
        cadence: optional(plan.intervalUnit, text), interval: optional(plan.intervalCount, amount),
        renewal: optional(plan.renewalDate, day), observed: instant(plan.observedAtUtc), archived: plan.archived,
      };
    }),
  };
}

function totals(row: Record<string, unknown>) {
  return { tokens: amount(row.totalTokens), micros: optional(row.estimatedValueMicros, amount) };
}

function source(value: unknown) {
  const row = check(value, record);
  return {
    tool: check(row.tool, tool), zone: check(row.timeZone, zone),
    observed: optional(row.observedAtUtc, instant),
  };
}

function grouped(value: unknown) {
  const seen = new Set<string>();
  const row = check(value, record);
  return {
    ...source(row),
    dated: list(row.dated, value => {
      const period = check(value, record);
      if (typeof period.retained !== 'boolean') invalid();
      const date = day(period.date);
      if (seen.has(date)) invalid();
      seen.add(date);
      return { date, retained: period.retained, observed: instant(period.observedAtUtc), ...totals(period) };
    }),
    total: optional(row.datedTotal, value => totals(check(value, record))),
    unplaced: optional(row.unplacedTotal, value => totals(check(value, record))),
  };
}

function legacy(value: unknown) {
  const row = check(value, record);
  return {
    ...source(row), id: check(row.sourceId, desktopId),
    days: list(row.days, value => {
      const item = check(value, record);
      if (item.coverage !== 'complete' && item.coverage !== 'logs_gone') invalid();
      return { date: day(item.date), model: optional(item.model, text), retained: item.coverage === 'logs_gone', ...totals(item) };
    }),
  };
}

const leagueText = (max: number) => (value: unknown): value is string => typeof value === 'string'
  && value.length >= 1 && Array.from(value).length <= max
  && value.trim() === value
  && /^[\p{L}\p{N}]/u.test(value)
  && /^[\p{L}\p{N} '’._-]+$/u.test(value);

function parseLeague(value: unknown) {
  const row = check(value, record);
  const name = check(row.name, leagueText(40));
  const weekStart = day(row.weekStart);
  const weekEnd = day(row.weekEnd);
  const startMs = Date.parse(`${weekStart}T00:00:00Z`);
  if (new Date(startMs).getUTCDay() !== 1 || new Date(startMs + 6 * 86_400_000).toISOString().slice(0, 10) !== weekEnd) invalid();
  const aliases = new Set<string>();
  const members = list(row.members, item => {
    const member = check(item, record);
    if (typeof member.organizer !== 'boolean' || typeof member.you !== 'boolean') invalid();
    const memberAlias = check(member.alias, leagueText(24));
    if (aliases.has(memberAlias)) invalid();
    aliases.add(memberAlias);
    const rank = optional(member.rank, value => {
      const text = amount(value);
      const n = BigInt(text);
      if (n < 1n || n > 32n) invalid();
      return text;
    });
    const activeDays = amount(member.activeDays);
    if (BigInt(activeDays) > 7n) invalid();
    const seenDays = new Set<string>();
    const tiles = list(member.tiles, tile => {
      const d = day(tile);
      if (d < weekStart || d > weekEnd || seenDays.has(d)) invalid();
      seenDays.add(d);
      return d;
    }, 7);
    return {
      rank, alias: memberAlias, organizer: member.organizer, you: member.you,
      totalTokens: optional(member.totalTokens, amount),
      estimatedValueMicros: optional(member.estimatedValueMicros, amount),
      activeDays, tiles,
    };
  }, 32);
  if (members.length < 1 || members.filter(m => m.you).length !== 1) invalid();
  return { name, weekStart, weekEnd, members };
}

function projection(input: unknown, id: string, revision: string) {
  const row = check(input, record);
  if (row.schemaVersion !== 1 || row.deviceId !== id || row.revision !== revision) invalid();
  const leagues = row.leagues === undefined ? undefined
    : row.leagues === null ? null
      : list(row.leagues, parseLeague, 10);
  return {
    captured: instant(row.capturedAtUtc), zone: check(row.timeZone, zone),
    profiles: list(row.profiles, profile),
    usage: optional(row.localUsage, value => {
      const usage = check(value, record);
      const from = day(usage.fromDate), to = day(usage.toDate);
      if (from > to) invalid();
      return { from, to, grouped: list(usage.grouped, grouped, allTools.length), legacy: list(usage.legacy, legacy) };
    }),
    ...(leagues !== undefined ? { leagues } : {}),
  };
}

export type Snapshot = ReturnType<typeof projection>;
export type QuotaWindow = ReturnType<typeof windowReading>;

export async function readLimited(stream: ReadableStream<Uint8Array> | null, cap: number) {
  if (!stream) invalid();
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > cap - size) invalid();
      chunks.push(value);
      size += value.byteLength;
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function idBytes(id: string) {
  const hex = id.replaceAll('-', '');
  return Uint8Array.from({ length: 16 }, (_, index) => parseInt(hex.slice(index * 2, index * 2 + 2), 16));
}

type Envelope = { epoch: string; revision: string; part?: { index: number; count: number; id: string } };

async function unseal(packet: Uint8Array<ArrayBuffer>, key: CryptoKey, id: string, expected: Envelope | { epoch: string }) {
  const part = 'part' in expected ? expected.part : undefined;
  const size = part ? PART_HEADER : HEADER;
  const padded = packet.length - size - 28;
  if (padded < 4096 || padded % 4096 !== 0 || !desktopId(id)) invalid();
  const view = new DataView(packet.buffer);
  const epoch = view.getBigUint64(5).toString(), revision = view.getBigUint64(13).toString();
  if (view.getUint32(0) !== 0x4f55534e || packet[4] !== (part ? 2 : 1) || packet[21] !== 1
    || epoch !== expected.epoch || !counter(revision) || 'revision' in expected && revision !== expected.revision) invalid();
  if (part && (view.getUint16(22) !== part.index || view.getUint16(24) !== part.count
    || Array.from(packet.subarray(26, PART_HEADER), byte => byte.toString(16).padStart(2, '0')).join('') !== part.id)) invalid();

  const aad = new Uint8Array(size + 16);
  aad.set(packet.subarray(0, size));
  aad.set(idBytes(id), size);
  const body = new Uint8Array(await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: packet.subarray(size, size + 12), additionalData: aad, tagLength: 128,
  }, key, packet.subarray(size + 12)));
  return { body, revision };
}

/** Seals the time of a website Refresh for one desktop and key epoch, as base64url (SC-070). */
export async function sealRefresh(key: CryptoKey, id: string, epoch: string, atMs: number) {
  const nonce = crypto.getRandomValues(new Uint8Array(12)), time = new DataView(new ArrayBuffer(8)), aad = new Uint8Array(29);
  time.setBigUint64(0, BigInt(atMs));
  aad.set([0x4f, 0x55, 0x52, 0x52, 1]);
  new DataView(aad.buffer).setBigUint64(5, BigInt(epoch));
  aad.set(idBytes(id), 13);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad, tagLength: 128 }, key, time));
  return btoa(String.fromCharCode(...nonce, ...sealed)).replaceAll('+', '-').replaceAll('/', '_');
}

async function read(body: Uint8Array<ArrayBuffer>, id: string, revision: string) {
  const end = 4 + new DataView(body.buffer).getUint32(0);
  if (end === 4 || end > body.length || body.length - end >= 4096 || body.subarray(end).some(byte => byte !== 0)) invalid();
  const decoded = await readLimited(
    new Blob([body.subarray(4, end)]).stream().pipeThrough(new DecompressionStream('gzip')), MAX_JSON,
  );
  return projection(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded)), id, revision);
}

export async function openPacket(stream: ReadableStream<Uint8Array> | null, key: CryptoKey, id: string, epoch: string) {
  const { body, revision } = await unseal(await readLimited(stream, MAX_PACKET), key, id, { epoch });
  return { revision, snapshot: await read(body, id, revision) };
}

/** A snapshot that is too large for one packet arrives as a list of its parts (OU-SCALE-002). */
export function manifest(value: unknown, epoch: string, revision: string) {
  const row = check(value, record);
  if (row.format !== 2 || row.revision !== revision || row.keyEpoch !== epoch || !int(row.partCount, 16) || row.partCount < 2
    || typeof row.snapshotId !== 'string' || !/^(?!0{64})[0-9a-f]{64}$/.test(row.snapshotId)) invalid();
  return { id: row.snapshotId, count: row.partCount, epoch, revision };
}

/** Opens every part before it reads any of them, so a mixed or incomplete set shows nothing. */
export async function openParts(
  part: (index: number) => Promise<ReadableStream<Uint8Array> | null>, key: CryptoKey, id: string,
  { id: snapshotId, count, epoch, revision }: ReturnType<typeof manifest>,
) {
  const bodies = await Promise.all(Array.from({ length: count }, async (_, index) => (await unseal(
    await readLimited(await part(index), MAX_PACKET), key, id, { epoch, revision, part: { index, count, id: snapshotId } },
  )).body));
  const body = new Uint8Array(bodies.reduce((size, own) => size + own.length, 0));
  let offset = 0;
  for (const own of bodies) { body.set(own, offset); offset += own.length; }
  return { revision, snapshot: await read(body, id, revision) };
}
