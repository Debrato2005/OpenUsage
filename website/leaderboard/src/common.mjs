// Request, response and database helpers shared by public Rank and private Leagues.
export const MAX_BODY = 64 * 1024;
export const MAX_SYNC_BODY = 320 * 1024;

export class Refused extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

export const json = (status, body, cacheControl = 'no-store') => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': cacheControl },
});
export const refuse = (status, code) => { throw new Refused(status, code); };

export function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
export async function body(request, maxBytes = MAX_BODY) {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > maxBytes) refuse(413, 'too_large');
  const reader = request.body?.getReader();
  if (!reader) refuse(400, 'invalid_json');
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) refuse(500, 'unavailable');
      if (value.byteLength > maxBytes - length) refuse(413, 'too_large');
      bytes.set(value, length);
      length += value.byteLength;
    }
  } catch (error) {
    // Do not wait for the source to finish cancellation.
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length))); } catch { return refuse(400, 'invalid_json'); }
}

export async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

export const day = date => date.toISOString().slice(0, 10);
export const hour = date => date.toISOString().slice(0, 13);
// Check the statement result before accepting a conditional write.
export function changedOne(result) {
  if (result?.success !== true || ![0, 1].includes(result.meta?.changes)) refuse(500, 'unavailable');
  return result.meta.changes === 1;
}

export function batchRows(results, length) {
  if (!Array.isArray(results) || results.length !== length
    || results.some(result => result?.success !== true || !Array.isArray(result.results))) refuse(500, 'unavailable');
  return results[0].results;
}

export async function limited(db, key, limit, now) {
  const window = hour(now);
  const result = await db.prepare(
    `INSERT INTO limits (key, hour, count) VALUES (?1, ?2, 1)
     ON CONFLICT (key, hour) DO UPDATE SET count = count + 1 WHERE count < ?3`,
  ).bind(key, window, limit).run();
  return !changedOne(result);
}

export async function pruneLimits(db, now) {
  const result = await db.prepare('DELETE FROM limits WHERE hour < ?1').bind(hour(new Date(now.getTime() - 2 * 3600_000))).run();
  if (result?.success !== true || !Number.isSafeInteger(result.meta?.changes) || result.meta.changes < 0) refuse(500, 'unavailable');
}

export async function tokenHash(request) {
  const header = request.headers.get('authorization') ?? '';
  const token = /^Bearer ([0-9a-f]{64})$/.exec(header)?.[1];
  if (!token) refuse(401, 'not_joined');
  return sha256(token);
}

export async function device(hash, db) {
  const found = await db.prepare('SELECT d.device_id, u.github_id FROM devices d JOIN users u ON u.id = d.user_id WHERE d.token_hash = ?1').bind(hash).first();
  return found ?? refuse(401, 'not_joined');
}

// SQLite keeps integer sums exact. Read text before conversion so D1 cannot round an unsafe sum.
export function exactNumber(text) {
  if (typeof text !== 'string' || !/^\d+$/.test(text)) refuse(500, 'unavailable');
  const value = Number(text);
  if (!Number.isSafeInteger(value)) refuse(500, 'unavailable');
  return value;
}
