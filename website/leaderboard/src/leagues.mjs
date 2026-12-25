// Friends and Leagues (WB-28, SC-041): private invite-only groups beside public Rank.
// A league keeps no copy of usage. Standings read the same rows, flags and hidden accounts as
// public Rank for one UTC week. Members see each other only by a group alias, never by login.
// Every read and write checks the device token, membership, bans and blocks in one snapshot.
import { batchRows, body, changedOne, day, exactKeys, exactNumber, json, limited, newToken, refuse, sha256, tokenHash } from './common.mjs';

export const MAX_MEMBERS = 32;
export const MAX_LEAGUES_PER_USER = 10;
export const INVITES_PER_DAY = 20;
export const INVITE_HOURS = 24;
export const HISTORY_WEEKS = 4;
export const REPORT_DAYS = 30;
const CREATES_PER_HOUR = 5;
const HANDLE = /^[0-9a-f]{24}$/;
const CODE = /^[0-9a-f]{32}$/;
const REASONS = ['implausible', 'alias', 'spam', 'other'];
// Letters, digits, spaces and a little punctuation. No control or formatting characters.
const TEXT = /^[\p{L}\p{N}](?:[\p{L}\p{N} '’._-]*[\p{L}\p{N}.])?$/u;

const DAY_MS = 86_400_000;
const isoDay = text => {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && day(parsed) === text;
};
/** The Monday that starts the UTC week holding this instant. */
export function weekStart(now) {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return day(new Date(midnight - ((now.getUTCDay() + 6) % 7) * DAY_MS));
}
const addDays = (date, days) => day(new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS));

function text(value, max) {
  if (typeof value !== 'string') return null;
  const trimmed = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  return [...trimmed].length >= 1 && [...trimmed].length <= max && TEXT.test(trimmed) ? trimmed : null;
}
const alias = value => text(value, 24) ?? refuse(400, 'invalid_request');

/** The week a reader may see: the current UTC week or one of the three before it. */
function selectedWeek(searchParams, now) {
  const keys = [...searchParams.keys()];
  if (keys.some(key => key !== 'week') || searchParams.getAll('week').length > 1) refuse(400, 'invalid_request');
  const current = weekStart(now);
  const start = searchParams.get('week') ?? current;
  if (!isoDay(start) || new Date(`${start}T00:00:00Z`).getUTCDay() !== 1 || start > current
    || start < addDays(current, -7 * (HISTORY_WEEKS - 1))) refuse(400, 'invalid_request');
  const end = addDays(start, 6);
  return { start, end, through: end < day(now) ? end : day(now) };
}

// The viewer's account, from the device token, in the same snapshot as everything after it.
const VIEWER = '(SELECT user_id FROM devices WHERE token_hash = ?1)';
// A member of this league that the viewer can see. Blocks hide both people from each other.
const visible = (member, league) => `NOT EXISTS (SELECT 1 FROM league_blocks b WHERE b.league_id = ${league}
  AND ((b.blocker = ${VIEWER} AND b.blocked = ${member}) OR (b.blocker = ${member} AND b.blocked = ${VIEWER})))`;

/** After any departure, the earliest member leads a league with no organizer, and an empty league ends. */
function settle(db) {
  return [
    db.prepare(`UPDATE league_members SET organizer = 1 WHERE NOT EXISTS (
        SELECT 1 FROM league_members o WHERE o.league_id = league_members.league_id AND o.organizer = 1)
      AND user_id = (SELECT x.user_id FROM league_members x WHERE x.league_id = league_members.league_id ORDER BY x.joined_at, x.user_id LIMIT 1)`),
    db.prepare('DELETE FROM leagues WHERE NOT EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = leagues.id)'),
  ];
}
export const settleLeagues = settle;

/** The weekly numbers for every member the viewer can see, from the public Rank rows. */
function standingsQuery() {
  return `WITH members AS (
      SELECT m.user_id, m.alias, m.organizer FROM league_members m
      WHERE m.league_id = ?2 AND ${visible('m.user_id', '?2')}
    ), daily AS (
      SELECT d.user_id, d.date, sum(d.total_tokens) AS tokens,
        CASE WHEN count(d.estimated_value_micros) = count(*) THEN sum(d.estimated_value_micros) ELSE NULL END AS value
      FROM days d JOIN members m ON m.user_id = d.user_id JOIN users u ON u.id = d.user_id
      WHERE u.hidden = 0 AND d.date >= ?3 AND d.date <= ?4
        AND NOT EXISTS (SELECT 1 FROM flags f WHERE f.user_id = d.user_id AND f.date = d.date AND f.cleared = 0)
      GROUP BY d.user_id, d.date
    )
    SELECT m.alias, m.organizer, m.user_id = ${VIEWER} AS you,
      CAST(sum(x.tokens) AS TEXT) AS tokens,
      CASE WHEN count(x.date) > 0 AND count(x.value) = count(x.date) THEN CAST(sum(x.value) AS TEXT) ELSE NULL END AS value,
      CAST(count(CASE WHEN x.tokens > 0 THEN 1 END) AS TEXT) AS active_days,
      group_concat(CASE WHEN x.tokens > 0 THEN x.date END) AS tiles
    FROM members m LEFT JOIN daily x ON x.user_id = m.user_id
    GROUP BY m.user_id ORDER BY m.alias`;
}

/** Deterministic standings: tokens, then estimated value with numbers first, then alias. No data, no rank. */
export function rankMembers(rows, start, end) {
  const members = rows.map(row => {
    const tiles = row.tiles === null ? [] : String(row.tiles).split(',').sort();
    if (tiles.some(date => !isoDay(date) || date < start || date > end) || new Set(tiles).size !== tiles.length) refuse(500, 'unavailable');
    return {
      rank: null, alias: row.alias, organizer: row.organizer === 1, you: row.you === 1,
      totalTokens: row.tokens === null ? null : exactNumber(row.tokens),
      estimatedValueMicros: row.value === null ? null : exactNumber(row.value),
      activeDays: exactNumber(row.active_days), tiles,
    };
  });
  const byBinary = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const ranked = members.filter(m => m.totalTokens !== null).sort((a, b) =>
    b.totalTokens - a.totalTokens
    || (a.estimatedValueMicros === null) - (b.estimatedValueMicros === null)
    || (b.estimatedValueMicros ?? 0) - (a.estimatedValueMicros ?? 0)
    || byBinary(a.alias, b.alias));
  ranked.forEach((member, index) => { member.rank = index + 1; });
  const unranked = members.filter(m => m.totalTokens === null).sort((a, b) => byBinary(a.alias, b.alias));
  return [...ranked, ...unranked];
}

async function viewer(request, db) {
  const hash = await tokenHash(request);
  const found = await db.prepare('SELECT d.user_id, u.github_id FROM devices d JOIN users u ON u.id = d.user_id WHERE d.token_hash = ?1').bind(hash).first();
  return found ? { hash, userId: found.user_id, githubId: found.github_id } : refuse(401, 'not_joined');
}

async function list(request, env) {
  const hash = await tokenHash(request);
  const results = await env.DB.batch([
    env.DB.prepare('SELECT user_id FROM devices WHERE token_hash = ?1').bind(hash),
    env.DB.prepare(`SELECT l.handle, l.name, m.alias, m.organizer,
        CAST((SELECT count(*) FROM league_members c WHERE c.league_id = l.id) AS TEXT) AS members
      FROM league_members m JOIN leagues l ON l.id = m.league_id WHERE m.user_id = ${VIEWER} ORDER BY l.name, l.handle`).bind(hash),
  ]);
  if (batchRows(results, 2).length !== 1) refuse(401, 'not_joined');
  return json(200, { leagues: results[1].results.map(row => ({
    id: row.handle, name: row.name, alias: row.alias, organizer: row.organizer === 1, members: exactNumber(row.members),
  })) });
}

async function create(request, env, now) {
  const { hash, githubId } = await viewer(request, env.DB);
  const input = await body(request);
  if (!exactKeys(input, ['name', 'alias'])) refuse(400, 'invalid_request');
  const name = text(input.name, 40) ?? refuse(400, 'invalid_request');
  const own = alias(input.alias);
  if (await limited(env.DB, `league-create:${githubId}`, CREATES_PER_HOUR, now)) refuse(429, 'rate_limited');
  const handle = newToken().slice(0, 24);
  const results = await env.DB.batch([
    env.DB.prepare(`INSERT INTO leagues (handle, name, created_at) SELECT ?2, ?3, ?4
      WHERE ${VIEWER} IS NOT NULL AND (SELECT count(*) FROM league_members WHERE user_id = ${VIEWER}) < ?5`)
      .bind(hash, handle, name, now.toISOString(), MAX_LEAGUES_PER_USER),
    env.DB.prepare(`INSERT INTO league_members (league_id, user_id, alias, organizer, joined_at)
      SELECT l.id, ${VIEWER}, ?3, 1, ?4 FROM leagues l WHERE l.handle = ?2`).bind(hash, handle, own, now.toISOString()),
    env.DB.prepare(`SELECT ${VIEWER} AS user_id`).bind(hash),
  ]);
  const rows = batchRows(results.slice(2), 1);
  if (rows[0]?.user_id === null || rows[0]?.user_id === undefined) refuse(401, 'not_joined');
  if (!changedOne(results[0])) refuse(409, 'too_many_leagues');
  if (!changedOne(results[1])) refuse(500, 'unavailable');
  return json(200, { league: { id: handle, name } });
}

/** Members only. An unknown league and a league the viewer is not in look the same. */
async function standings(request, env, handle, searchParams, now) {
  const hash = await tokenHash(request);
  const week = selectedWeek(searchParams, now);
  const results = await env.DB.batch([
    env.DB.prepare(`SELECT ${VIEWER} AS user_id, l.id AS league_id, l.name FROM leagues l
      JOIN league_members m ON m.league_id = l.id AND m.user_id = ${VIEWER} WHERE l.handle = ?2`).bind(hash, handle),
    env.DB.prepare(`SELECT 1 FROM devices WHERE token_hash = ?1`).bind(hash),
    env.DB.prepare(standingsQuery().replaceAll('?2', '(SELECT id FROM leagues WHERE handle = ?2)')).bind(hash, handle, week.start, week.through),
  ]);
  const found = batchRows(results, 3);
  if (!Array.isArray(results[1].results) || results[1].results.length !== 1) refuse(401, 'not_joined');
  if (found.length !== 1) refuse(404, 'not_found');
  return json(200, {
    title: 'Self-reported', league: { id: handle, name: found[0].name },
    week: { start: week.start, end: week.end }, snapshotAt: now.toISOString(),
    members: rankMembers(results[2].results, week.start, week.through),
  });
}

async function invite(request, env, handle, now) {
  const hash = await tokenHash(request);
  const input = await body(request);
  if (!exactKeys(input, [])) refuse(400, 'invalid_request');
  const code = newToken().slice(0, 32);
  const expires = new Date(now.getTime() + INVITE_HOURS * 3600_000).toISOString();
  const since = new Date(now.getTime() - DAY_MS).toISOString();
  const results = await env.DB.batch([
    env.DB.prepare(`SELECT ${VIEWER} AS user_id, (SELECT m.organizer FROM league_members m JOIN leagues l ON l.id = m.league_id
      WHERE l.handle = ?2 AND m.user_id = ${VIEWER}) AS organizer`).bind(hash, handle),
    env.DB.prepare(`INSERT INTO league_invites (code_hash, league_id, created_by, created_at, expires_at)
      SELECT ?3, l.id, ${VIEWER}, ?4, ?5 FROM leagues l JOIN league_members m ON m.league_id = l.id
      WHERE l.handle = ?2 AND m.user_id = ${VIEWER} AND m.organizer = 1
        AND (SELECT count(*) FROM league_invites i WHERE i.created_by = ${VIEWER} AND i.created_at > ?6) < ?7`)
      .bind(hash, handle, await sha256(code), now.toISOString(), expires, since, INVITES_PER_DAY),
  ]);
  const [state] = batchRows(results, 2);
  if (state.user_id === null) refuse(401, 'not_joined');
  if (state.organizer === null) refuse(404, 'not_found');
  if (state.organizer !== 1) refuse(403, 'organizer_only');
  if (!changedOne(results[1])) refuse(429, 'rate_limited');
  return json(200, { code, expiresAt: expires });
}

// The invitation's league, if the code is unused and unexpired. Any other code is unavailable.
const OPEN_INVITE = `(SELECT league_id FROM league_invites WHERE code_hash = ?2 AND used_at IS NULL AND expires_at > ?3)`;

async function inviteState(env, hash, code, now) {
  const results = await env.DB.batch([
    env.DB.prepare(`SELECT ${VIEWER} AS user_id, l.handle, l.name,
        CAST((SELECT count(*) FROM league_members m WHERE m.league_id = l.id) AS TEXT) AS members,
        EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = l.id AND m.user_id = ${VIEWER}) AS member,
        EXISTS (SELECT 1 FROM league_bans b WHERE b.league_id = l.id AND b.user_id = ${VIEWER}) AS banned,
        (SELECT count(*) FROM league_members m WHERE m.user_id = ${VIEWER}) AS memberships,
        i.expires_at
      FROM (SELECT 1) LEFT JOIN league_invites i ON i.code_hash = ?2 AND i.used_at IS NULL AND i.expires_at > ?3
      LEFT JOIN leagues l ON l.id = i.league_id`).bind(hash, await sha256(code), now.toISOString()),
    env.DB.prepare(`SELECT alias FROM league_members WHERE league_id = ${OPEN_INVITE} ORDER BY alias`).bind(hash, await sha256(code), now.toISOString()),
  ]);
  const [state] = batchRows(results, 2);
  if (state.user_id === null) refuse(401, 'not_joined');
  if (state.handle === null) refuse(404, 'invite_unavailable');
  if (state.member === 1) refuse(409, 'already_member');
  if (state.banned === 1) refuse(404, 'invite_unavailable');
  return { state, roster: results[1].results.map(row => row.alias) };
}

/** Shows the audience and the exact shared fields before anyone shares anything. */
async function preview(request, env, now) {
  const hash = await tokenHash(request);
  const input = await body(request);
  if (!exactKeys(input, ['code']) || typeof input.code !== 'string' || !CODE.test(input.code)) refuse(400, 'invalid_request');
  const { state, roster } = await inviteState(env, hash, input.code, now);
  const start = weekStart(now);
  return json(200, {
    league: { id: state.handle, name: state.name }, members: exactNumber(state.members), roster,
    expiresAt: state.expires_at, week: { start, end: addDays(start, 6) },
    shared: ['totalTokens', 'estimatedValueMicros', 'activeDays', 'tiles'],
    full: exactNumber(state.members) >= MAX_MEMBERS,
  });
}

async function accept(request, env, now) {
  const hash = await tokenHash(request);
  const input = await body(request);
  if (!exactKeys(input, ['code', 'alias']) || typeof input.code !== 'string' || !CODE.test(input.code)) refuse(400, 'invalid_request');
  const own = alias(input.alias);
  const codeHash = await sha256(input.code);
  const stamp = now.toISOString();
  const results = await env.DB.batch([
    env.DB.prepare(`SELECT ${VIEWER} AS user_id, l.handle, l.name,
        (SELECT count(*) FROM league_members m WHERE m.league_id = l.id) AS members,
        EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = l.id AND m.user_id = ${VIEWER}) AS member,
        EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = l.id AND m.alias = ?4) AS taken,
        EXISTS (SELECT 1 FROM league_bans b WHERE b.league_id = l.id AND b.user_id = ${VIEWER}) AS banned,
        (SELECT count(*) FROM league_members m WHERE m.user_id = ${VIEWER}) AS memberships
      FROM (SELECT 1) LEFT JOIN league_invites i ON i.code_hash = ?2 AND i.used_at IS NULL AND i.expires_at > ?3
      LEFT JOIN leagues l ON l.id = i.league_id`).bind(hash, codeHash, stamp, own),
    env.DB.prepare(`INSERT INTO league_members (league_id, user_id, alias, organizer, joined_at)
      SELECT ${OPEN_INVITE}, ${VIEWER}, ?4, 0, ?3
      WHERE ${VIEWER} IS NOT NULL AND ${OPEN_INVITE} IS NOT NULL
        AND (SELECT count(*) FROM league_members WHERE league_id = ${OPEN_INVITE}) < ?5
        AND (SELECT count(*) FROM league_members WHERE user_id = ${VIEWER}) < ?6
        AND NOT EXISTS (SELECT 1 FROM league_bans WHERE league_id = ${OPEN_INVITE} AND user_id = ${VIEWER})
        AND NOT EXISTS (SELECT 1 FROM league_members WHERE league_id = ${OPEN_INVITE} AND (user_id = ${VIEWER} OR alias = ?4))`)
      .bind(hash, codeHash, stamp, own, MAX_MEMBERS, MAX_LEAGUES_PER_USER),
    // The code is spent only by the membership that this request created.
    env.DB.prepare(`UPDATE league_invites SET used_at = ?3 WHERE code_hash = ?2 AND used_at IS NULL AND expires_at > ?3
      AND EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = league_invites.league_id AND m.user_id = ${VIEWER} AND m.joined_at = ?3)`)
      .bind(hash, codeHash, stamp),
  ]);
  const [state] = batchRows(results, 3);
  if (state.user_id === null) refuse(401, 'not_joined');
  if (state.handle === null || state.banned === 1) refuse(404, 'invite_unavailable');
  if (state.member === 1) refuse(409, 'already_member');
  if (state.members >= MAX_MEMBERS) refuse(409, 'league_full');
  if (state.memberships >= MAX_LEAGUES_PER_USER) refuse(409, 'too_many_leagues');
  if (state.taken === 1) refuse(409, 'alias_taken');
  if (!changedOne(results[1]) || !changedOne(results[2])) refuse(500, 'unavailable');
  return json(200, { league: { id: state.handle, name: state.name } });
}

/** Declining spends the code without sharing anything. */
async function decline(request, env, now) {
  const hash = await tokenHash(request);
  const input = await body(request);
  if (!exactKeys(input, ['code']) || typeof input.code !== 'string' || !CODE.test(input.code)) refuse(400, 'invalid_request');
  const results = await env.DB.batch([
    env.DB.prepare(`SELECT ${VIEWER} AS user_id`).bind(hash),
    env.DB.prepare(`UPDATE league_invites SET used_at = ?3 WHERE code_hash = ?2 AND used_at IS NULL AND expires_at > ?3 AND ${VIEWER} IS NOT NULL`)
      .bind(hash, await sha256(input.code), now.toISOString()),
  ]);
  if (batchRows(results, 2)[0].user_id === null) refuse(401, 'not_joined');
  if (!changedOne(results[1])) refuse(404, 'invite_unavailable');
  return json(200, { declined: true });
}

/** Departure ends access at once. The member's numbers leave every view, because no copy exists. */
async function leaveLeague(request, env, handle) {
  const hash = await tokenHash(request);
  const input = await body(request);
  if (!exactKeys(input, [])) refuse(400, 'invalid_request');
  const results = await env.DB.batch([
    env.DB.prepare(`SELECT ${VIEWER} AS user_id`).bind(hash),
    env.DB.prepare(`DELETE FROM league_members WHERE user_id = ${VIEWER} AND league_id = (SELECT id FROM leagues WHERE handle = ?2)`).bind(hash, handle),
    env.DB.prepare(`DELETE FROM league_blocks WHERE (blocker = ${VIEWER} OR blocked = ${VIEWER}) AND league_id = (SELECT id FROM leagues WHERE handle = ?2)`).bind(hash, handle),
    ...settle(env.DB),
  ]);
  if (batchRows(results, results.length)[0].user_id === null) refuse(401, 'not_joined');
  if (!changedOne(results[1])) refuse(404, 'not_found');
  return json(200, { left: true });
}

/** Organizer removal, a block and a report all name a visible member by alias. */
async function memberAction(request, env, handle, action, now) {
  const hash = await tokenHash(request);
  const input = await body(request);
  const keys = action === 'report' ? ['alias', 'reason'] : ['alias'];
  if (!exactKeys(input, keys) || (action === 'report' && !REASONS.includes(input.reason))) refuse(400, 'invalid_request');
  const target = alias(input.alias);
  const league = '(SELECT id FROM leagues WHERE handle = ?2)';
  const member = `(SELECT m.user_id FROM league_members m WHERE m.league_id = ${league} AND m.alias = ?3 AND m.user_id <> ${VIEWER} AND ${visible('m.user_id', league)})`;
  const isMember = `EXISTS (SELECT 1 FROM league_members WHERE league_id = ${league} AND user_id = ${VIEWER})`;
  const state = env.DB.prepare(`SELECT ${VIEWER} AS user_id, ${isMember} AS member,
    (SELECT organizer FROM league_members WHERE league_id = ${league} AND user_id = ${VIEWER}) AS organizer, ${member} AS target`).bind(hash, handle, target);
  let writes;
  if (action === 'remove') {
    writes = [
      env.DB.prepare(`INSERT INTO league_bans (league_id, user_id) SELECT ${league}, ${member}
        WHERE ${member} IS NOT NULL AND (SELECT organizer FROM league_members WHERE league_id = ${league} AND user_id = ${VIEWER}) = 1
        ON CONFLICT DO NOTHING`).bind(hash, handle, target),
      env.DB.prepare(`DELETE FROM league_members WHERE league_id = ${league} AND user_id = ${member}
        AND (SELECT organizer FROM league_members WHERE league_id = ${league} AND user_id = ${VIEWER}) = 1`).bind(hash, handle, target),
    ];
  } else if (action === 'block') {
    writes = [env.DB.prepare(`INSERT INTO league_blocks (league_id, blocker, blocked) SELECT ${league}, ${VIEWER}, ${member}
      WHERE ${isMember} AND ${member} IS NOT NULL ON CONFLICT DO NOTHING`).bind(hash, handle, target)];
  } else {
    writes = [env.DB.prepare(`INSERT INTO league_reports (league_id, reporter, reported, reason, created_at) SELECT ${league}, ${VIEWER}, ${member}, ?4, ?5
      WHERE ${isMember} AND ${member} IS NOT NULL ON CONFLICT (league_id, reporter, reported) DO UPDATE SET reason = excluded.reason, created_at = excluded.created_at`)
      .bind(hash, handle, target, input.reason, now.toISOString())];
  }
  const results = await env.DB.batch([state, ...writes]);
  const [found] = batchRows(results, results.length);
  if (found.user_id === null) refuse(401, 'not_joined');
  if (found.member !== 1) refuse(404, 'not_found');
  if (action === 'remove' && found.organizer !== 1) refuse(403, 'organizer_only');
  if (found.target === null) refuse(404, 'member_not_found');
  return json(200, { [{ remove: 'removed', block: 'blocked', report: 'reported' }[action]]: true });
}

/** Expired invitations and old reports leave on the hourly schedule. */
export async function pruneLeagues(db, now) {
  const results = await db.batch([
    db.prepare('DELETE FROM league_invites WHERE expires_at < ?1').bind(new Date(now.getTime() - DAY_MS).toISOString()),
    db.prepare('DELETE FROM league_reports WHERE created_at < ?1').bind(new Date(now.getTime() - REPORT_DAYS * DAY_MS).toISOString()),
  ]);
  if (!Array.isArray(results) || results.length !== 2 || results.some(result => result?.success !== true)) refuse(500, 'unavailable');
}

/** Returns a response for a league route, or null for any other path. */
export async function leagueRoute(request, env, pathname, searchParams, now) {
  const route = `${request.method} ${pathname}`;
  if (route === 'GET /v1/leagues') { if ([...searchParams.keys()].length) refuse(400, 'invalid_request'); return list(request, env); }
  if (route === 'POST /v1/leagues') return create(request, env, now);
  if (route === 'POST /v1/invites/preview') return preview(request, env, now);
  if (route === 'POST /v1/invites/accept') return accept(request, env, now);
  if (route === 'POST /v1/invites/decline') return decline(request, env, now);
  const match = /^\/v1\/leagues\/([^/]+)(?:\/(invites|leave|remove|block|report))?$/.exec(pathname);
  if (!match) return null;
  const [, handle, action] = match;
  if (!HANDLE.test(handle)) refuse(404, 'not_found');
  if (!action && request.method === 'GET') return standings(request, env, handle, searchParams, now);
  if (request.method !== 'POST' || !action) return null;
  if (action === 'invites') return invite(request, env, handle, now);
  if (action === 'leave') return leaveLeague(request, env, handle);
  return memberAction(request, env, handle, action, now);
}
