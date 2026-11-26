// security/tokenIssuer.js
//
// Issues / validates / rotates the access + refresh token pair, binding both to
//   * a device fingerprint (v2, see deviceFingerprint.js) and
//   * a server-side session id (`sid`, see sessionRegistry.js) so that a newer login terminates the older one.
//
// Token formats are unchanged for clients: the access token is still an AES-encrypted JWT in the
// `accessToken` cookie and the refresh token is still an opaque hex string in `refreshToken`.
// New claims are additive (`sid`, `fpv`), so tokens issued before this module keep working.
'use strict';
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const CryptoJS = require('crypto-js');
const fp = require('./deviceFingerprint');

const ACCESS_TTL = '45m';
const REFRESH_TTL_S = 604800; // 7 days

function createTokenIssuer({ redis, registry, env = process.env, logger = null } = {}) {
  const warn = (o, m) => { if (logger && logger.warn) logger.warn(o, m); };

  function signAccess(user, roleName, ctx, sid) {
    if (!env.TOKEN_ENCRYPTION_KEY) throw new Error('TOKEN_ENCRYPTION_KEY is not set');
    const fpHash = fp.computeFingerprint(ctx);
    const payload = { userId: user.id, username: user.username, role: roleName, fpHash, fpv: 2, sid };
    const token = jwt.sign(payload, env.JWT_SECRET, { expiresIn: ACCESS_TTL });
    const exp = jwt.decode(token).exp;
    const encryptedToken = CryptoJS.AES.encrypt(token, env.TOKEN_ENCRYPTION_KEY).toString();
    return { encryptedToken, exp, fpHash };
  }

  async function storeRefresh(refreshToken, record) {
    await redis.set(`refresh:${refreshToken}`, JSON.stringify(record), { EX: REFRESH_TTL_S });
  }

  function assertDeviceIdPolicy(ctx) {
    if (fp.isWellFormedDeviceId(ctx.deviceId)) return;
    if (env.FINGERPRINT_REQUIRE_DEVICE_ID === 'on') throw new Error('A valid device id is required to sign in');
    warn({ userId: ctx.userId }, 'login without a well-formed device id (set FINGERPRINT_REQUIRE_DEVICE_ID=on to enforce)');
  }

  // Called on every successful authentication (password+code, 2FA, Google, reset).
  async function issueLoginSession(user, roleName, req, deviceIdOverride = null) {
    const ctx = fp.contextFromRequest(req, user.id, deviceIdOverride);
    assertDeviceIdPolicy(ctx);
    const { sid } = await registry.beginSession(user.id, roleName, { ...ctx, ip: req.ip });
    const access = signAccess(user, roleName, ctx, sid);
    const refreshToken = crypto.randomBytes(64).toString('hex');
    await storeRefresh(refreshToken, { userId: user.id, fpHash: access.fpHash, fpv: 2, sid, role: roleName });
    return { ...access, refreshToken, sid };
  }

  // Step 1 of /refresh: is the refresh token known, bound to THIS device, and is its session still current?
  async function validateRefresh(refreshToken, req) {
    const raw = await redis.get(`refresh:${refreshToken}`);
    if (!raw) return { ok: false, status: 401, code: 'INVALID_REFRESH', message: 'Invalid refresh token' };
    const stored = JSON.parse(raw);
    const ctx = fp.contextFromRequest(req, stored.userId);
    if (!fp.matchesFingerprint({ fpHash: stored.fpHash, fpv: stored.fpv }, ctx)) {
      return { ok: false, status: 401, code: 'DEVICE_MISMATCH', message: 'Device mismatch' };
    }
    if (stored.sid) {
      const s = await registry.check(stored.userId, stored.sid, stored.role, { ip: req.ip });
      if (!s.active) {
        await redis.del(`refresh:${refreshToken}`);
        return { ok: false, status: 401, code: s.code, message: 'Signed in on another device' };
      }
    }
    return { ok: true, stored };
  }

  // Step 2 of /refresh (after the controller loaded user + role): new pair, SAME session id.
  async function rotateSession(user, roleName, req, stored, oldRefreshToken) {
    const ctx = fp.contextFromRequest(req, user.id);
    let sid = stored && stored.sid;
    if (!sid) {
      // legacy refresh record from before session tracking: adopt it as a (new) tracked session
      ({ sid } = await registry.beginSession(user.id, roleName, { ...ctx, ip: req.ip }));
    }
    const access = signAccess(user, roleName, ctx, sid);
    const refreshToken = crypto.randomBytes(64).toString('hex');
    await redis.del(`refresh:${oldRefreshToken}`);
    await storeRefresh(refreshToken, { userId: user.id, fpHash: access.fpHash, fpv: 2, sid, role: roleName });
    return { ...access, refreshToken, sid };
  }

  return { issueLoginSession, validateRefresh, rotateSession };
}

let _default = null;
function defaultIssuer() {
  if (!_default) {
    const redis = require('../utils/redisClient');
    const logger = require('../utils/logger');
    const { defaultRegistry } = require('./sessionRegistry');
    _default = createTokenIssuer({ redis, registry: defaultRegistry(), logger });
  }
  return _default;
}

module.exports = { createTokenIssuer, defaultIssuer };
