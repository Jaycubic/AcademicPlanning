// security/deviceFingerprint.js
//
// Device binding for access/refresh tokens.
//
//  v1 (legacy): SHA256(deviceId|fullUserAgent|userId)  - unkeyed, breaks on every browser update.
//  v2 (current): HMAC-SHA256(pepper, "v2|deviceId|browserFamily|os|deviceClass|userId")
//     * keyed with a server secret so the value cannot be precomputed offline,
//     * uses the browser FAMILY / OS / device class instead of the full User-Agent so a routine
//       browser update does not log the user out, while still rejecting a token replayed from a
//       different browser, OS or device,
//     * the client-supplied deviceId (FingerprintJS visitorId) is validated for shape.
//
// Legacy tokens keep verifying until FINGERPRINT_LEGACY=off (set it once old tokens have expired).
'use strict';
const crypto = require('node:crypto');

function pepper() {
  const p = process.env.FINGERPRINT_PEPPER || process.env.TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!p) throw new Error('FINGERPRINT_PEPPER / TOKEN_ENCRYPTION_KEY / JWT_SECRET must be set');
  return p;
}

function parseUserAgent(ua) {
  const s = String(ua || '');
  let browser = 'other';
  if (/Edg(e|A|iOS)?\//.test(s)) browser = 'edge';
  else if (/OPR\/|Opera/.test(s)) browser = 'opera';
  else if (/SamsungBrowser\//.test(s)) browser = 'samsung';
  else if (/Firefox\/|FxiOS\//.test(s)) browser = 'firefox';
  else if (/Chrome\/|CriOS\//.test(s)) browser = 'chrome';
  else if (/Safari\//.test(s)) browser = 'safari';

  let os = 'other';
  if (/iPhone|iPad|iPod/.test(s)) os = 'ios';
  else if (/Android/.test(s)) os = 'android';
  else if (/Windows NT/.test(s)) os = 'windows';
  else if (/CrOS/.test(s)) os = 'chromeos';
  else if (/Mac OS X|Macintosh/.test(s)) os = 'macos';
  else if (/Linux|X11/.test(s)) os = 'linux';

  let device = 'desktop';
  if (/iPad|Tablet/.test(s) || (/Android/.test(s) && !/Mobile/.test(s))) device = 'tablet';
  else if (/Mobi|iPhone|iPod|Android/.test(s)) device = 'mobile';
  return { browser, os, device };
}

function isWellFormedDeviceId(id) {
  return typeof id === 'string' && id !== 'unknown' && /^[A-Za-z0-9_-]{8,128}$/.test(id);
}

function computeFingerprint({ deviceId, userAgent, userId }) {
  const { browser, os, device } = parseUserAgent(userAgent);
  const data = ['v2', String(deviceId || 'unknown'), browser, os, device, String(userId)].join('|');
  return crypto.createHmac('sha256', pepper()).update(data).digest('hex');
}

// v1 hash, byte-for-byte what auth used before (CryptoJS.SHA256 hex == sha256 hex of the utf8 string).
function legacyFingerprint(deviceId, userAgent, salt) {
  return crypto.createHash('sha256').update(`${deviceId}|${userAgent}|${salt}`).digest('hex');
}

function timingEq(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// payload: { fpHash, fpv? }  ctx: { deviceId, userAgent, userId }
function matchesFingerprint(payload, ctx) {
  if (!payload || !payload.fpHash) return false;
  if (payload.fpv === 2) return timingEq(payload.fpHash, computeFingerprint(ctx));
  if (process.env.FINGERPRINT_LEGACY === 'off') return false;
  return timingEq(payload.fpHash, legacyFingerprint(ctx.deviceId, ctx.userAgent, String(ctx.userId)));
}

function ipPrefix(ip) {
  if (!ip || typeof ip !== 'string') return 'unknown';
  let a = ip.trim();
  if (a.startsWith('::ffff:')) a = a.slice(7);
  const v4 = a.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;
  if (a.includes(':')) {
    const left = a.split('::')[0].split(':').filter(Boolean).slice(0, 3);
    if (left.length === 0 || !left.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g))) return 'unknown';
    return `${left.join(':').toLowerCase()}::/48`;
  }
  return 'unknown';
}

// Pulls the device context out of an Express request exactly as login/refresh/validate must.
function contextFromRequest(req, userId, deviceIdOverride = null) {
  return {
    deviceId: deviceIdOverride || (req.body && req.body.deviceId) || (req.headers && req.headers['x-device-id']) || 'unknown',
    userAgent: (req.headers && req.headers['user-agent']) || '',
    userId,
  };
}

module.exports = {
  parseUserAgent, isWellFormedDeviceId, computeFingerprint, legacyFingerprint,
  matchesFingerprint, ipPrefix, contextFromRequest,
};
