// security/sessionRegistry.js
//
// Single active session per user, tracked in Redis.
//
//   sess:user:<userId>   JSON { sid, createdAt, lastSeen, browser, os, device, ipPrefix, deviceHash }
//   sess:events:<userId> capped list (newest first) of { type, at, ... } audit events
//
// Rules
//   * Every successful login calls beginSession(): it becomes THE session; the previous one (if any)
//     is replaced, so its access token (claim `sid`) and refresh token are rejected from then on.
//   * Tokens without a `sid` claim (issued before this feature) are accepted until they expire.
//   * Kill switch SINGLE_SESSION=off; roles in SINGLE_SESSION_EXEMPT_ROLES (shared kiosk logins)
//     may hold concurrent sessions.
//   * FINGERPRINT_BIND_IP=on also rejects a session whose client IP prefix changed.
//   * Raw device ids / full user agents are never exposed by current()/recentEvents().
'use strict';
const crypto = require('node:crypto');
const { parseUserAgent, ipPrefix } = require('./deviceFingerprint');

const SESSION_TTL_S = 8 * 24 * 3600;      // outlives the 7-day refresh token
const EVENTS_TTL_S = 30 * 24 * 3600;
const EVENTS_MAX = 50;
const TOUCH_EVERY_MS = 60_000;

function createSessionRegistry({ redis, env = process.env, now = Date.now, logger = null } = {}) {
  const log = (lvl, o, m) => { if (logger && logger[lvl]) logger[lvl](o, m); };
  const enabled = () => env.SINGLE_SESSION !== 'off';
  const exempt = (role) => String(env.SINGLE_SESSION_EXEMPT_ROLES || '')
    .split(',').map((s) => s.trim()).filter(Boolean).includes(role);
  const enforced = (role) => enabled() && !exempt(role);
  const key = (id) => `sess:user:${id}`;
  const evKey = (id) => `sess:events:${id}`;

  async function pushEvent(userId, evt) {
    try {
      await redis.lPush(evKey(userId), JSON.stringify({ at: new Date(now()).toISOString(), ...evt }));
      await redis.lTrim(evKey(userId), 0, EVENTS_MAX - 1);
      await redis.expire(evKey(userId), EVENTS_TTL_S);
    } catch (e) { log('warn', { err: e.message }, 'session event write failed'); }
  }

  async function read(userId) {
    const raw = await redis.get(key(userId));
    return raw ? JSON.parse(raw) : null;
  }

  async function beginSession(userId, roleName, ctx = {}) {
    const sid = crypto.randomBytes(16).toString('hex');
    const ua = parseUserAgent(ctx.userAgent);
    const rec = {
      sid, createdAt: now(), lastSeen: now(), ...ua,
      ipPrefix: ipPrefix(ctx.ip),
      deviceHash: crypto.createHash('sha256').update(String(ctx.deviceId || 'unknown')).digest('hex').slice(0, 16),
    };
    let replaced = null;
    if (!enforced(roleName)) return { sid, replaced };
    try {
      const prev = await read(userId);
      replaced = prev && !prev.endedAt ? prev : null;   // a logged-out tombstone is not "replaced"
      await redis.set(key(userId), JSON.stringify(rec), { EX: SESSION_TTL_S });
      await pushEvent(userId, { type: 'session.started', sid, browser: rec.browser, os: rec.os, device: rec.device, ipPrefix: rec.ipPrefix });
      if (replaced) {
        await pushEvent(userId, { type: 'session.replaced_previous', oldSid: replaced.sid, oldBrowser: replaced.browser, oldOs: replaced.os, oldIpPrefix: replaced.ipPrefix, newSid: sid });
        log('info', { userId, oldSid: replaced.sid, newSid: sid }, 'session replaced by a new login');
      }
    } catch (e) {
      log('warn', { err: e.message }, 'beginSession could not persist session (continuing)');
    }
    return { sid, replaced };
  }

  // -> { active, code?, ipChanged? }
  async function check(userId, sid, roleName, reqCtx = {}) {
    if (!enforced(roleName) || !sid) return { active: true };
    let rec;
    try { rec = await read(userId); } catch (e) { return { active: true }; }
    if (!rec) return { active: true };                         // expired / flushed: tokens expire on their own
    if (rec.sid !== sid) return { active: false, code: 'SESSION_REPLACED' };
    if (rec.endedAt) return { active: false, code: 'SESSION_ENDED' };

    let ipChanged = false;
    if (reqCtx.ip) {
      const p = ipPrefix(reqCtx.ip);
      if (p !== 'unknown' && rec.ipPrefix !== 'unknown' && p !== rec.ipPrefix) {
        ipChanged = true;
        if (env.FINGERPRINT_BIND_IP === 'on') {
          await pushEvent(userId, { type: 'session.ip_blocked', sid, from: rec.ipPrefix, to: p });
          return { active: false, code: 'SESSION_IP_CHANGED', ipChanged };
        }
      }
    }
    if (now() - rec.lastSeen >= TOUCH_EVERY_MS) {
      try {
        const next = { ...rec, lastSeen: now() };
        if (ipChanged) { next.ipPrefix = ipPrefix(reqCtx.ip); await pushEvent(userId, { type: 'session.ip_changed', sid, from: rec.ipPrefix, to: next.ipPrefix }); }
        await redis.set(key(userId), JSON.stringify(next), { EX: SESSION_TTL_S });
      } catch (_) { /* best effort */ }
    }
    return { active: true, ipChanged };
  }

  async function endSession(userId, sid) {
    try {
      const rec = await read(userId);
      if (rec && rec.sid === sid && !rec.endedAt) {
        // Tombstone (not delete) so every other token still carrying this sid is rejected too.
        await redis.set(key(userId), JSON.stringify({ ...rec, endedAt: now() }), { EX: SESSION_TTL_S });
        await pushEvent(userId, { type: 'session.ended', sid });
        return true;
      }
    } catch (e) { log('warn', { err: e.message }, 'endSession failed'); }
    return false;
  }

  async function current(userId) {
    const rec = await read(userId);
    if (!rec || rec.endedAt) return null;
    return {
      sid: rec.sid, createdAt: new Date(rec.createdAt).toISOString(), lastSeen: new Date(rec.lastSeen).toISOString(),
      browser: rec.browser, os: rec.os, device: rec.device, ipPrefix: rec.ipPrefix,
    };
  }

  async function recentEvents(userId, n = 20) {
    const items = await redis.lRange(evKey(userId), 0, n - 1);
    return items.map((s) => JSON.parse(s));
  }

  return { beginSession, check, endSession, current, recentEvents, enforced };
}

let _default = null;
function defaultRegistry() {
  if (!_default) {
    _default = createSessionRegistry({ redis: require('../utils/redisClient'), logger: require('../utils/logger') });
  }
  return _default;
}

module.exports = { createSessionRegistry, defaultRegistry };
