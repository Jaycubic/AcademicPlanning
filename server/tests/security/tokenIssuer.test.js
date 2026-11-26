'use strict';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.TOKEN_ENCRYPTION_KEY = 'test-encryption-key';
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const CryptoJS = require('crypto-js');
const { createSessionRegistry } = require('../../security/sessionRegistry');
const { createTokenIssuer } = require('../../security/tokenIssuer');
const fp = require('../../security/deviceFingerprint');

function fakeRedis() {
  const kv = new Map(); const lists = new Map();
  return { kv,
    async get(k) { return kv.has(k) ? kv.get(k) : null; },
    async set(k, v) { kv.set(k, v); return 'OK'; },
    async del(k) { return kv.delete(k) ? 1 : 0; },
    async expire() { return 1; },
    async lPush(k, v) { const l = lists.get(k) || []; l.unshift(v); lists.set(k, l); },
    async lTrim() {}, async lRange(k) { return lists.get(k) || []; } };
}
const quiet = { info() {}, warn() {}, debug() {} };
const UA1 = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';
const UA2 = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15';
const reqOf = (deviceId, ua, ip) => ({ body: { deviceId }, headers: { 'user-agent': ua }, ip });
const user = { id: 7, username: 'pat' };
const decode = (enc) => jwt.verify(CryptoJS.AES.decrypt(enc, process.env.TOKEN_ENCRYPTION_KEY).toString(CryptoJS.enc.Utf8), process.env.JWT_SECRET);

function setup(extra = {}) {
  const env = { JWT_SECRET: process.env.JWT_SECRET, TOKEN_ENCRYPTION_KEY: process.env.TOKEN_ENCRYPTION_KEY, ...extra };
  const redis = fakeRedis();
  const registry = createSessionRegistry({ redis, env, logger: quiet });
  const issuer = createTokenIssuer({ redis, registry, env, logger: quiet });
  return { redis, registry, issuer };
}

test('login issues a v2-fingerprinted JWT carrying a session id, plus a refresh token bound to the session', async () => {
  const { issuer, redis } = setup();
  const out = await issuer.issueLoginSession(user, 'staff', reqOf('laptop-device-0001', UA1, '203.0.113.5'));
  const claims = decode(out.encryptedToken);
  assert.equal(claims.userId, 7); assert.equal(claims.role, 'staff'); assert.equal(claims.fpv, 2);
  assert.match(claims.sid, /^[0-9a-f]{32}$/);
  assert.ok(fp.matchesFingerprint(claims, { deviceId: 'laptop-device-0001', userAgent: UA1, userId: 7 }));
  const stored = JSON.parse(redis.kv.get(`refresh:${out.refreshToken}`));
  assert.equal(stored.sid, claims.sid); assert.equal(stored.role, 'staff'); assert.equal(stored.fpv, 2); assert.equal(stored.userId, 7);
});

test('a second login terminates the first session: its refresh token is refused', async () => {
  const { issuer } = setup();
  const first = await issuer.issueLoginSession(user, 'staff', reqOf('laptop-device-0001', UA1, '203.0.113.5'));
  await issuer.issueLoginSession(user, 'staff', reqOf('desktop-device-0002', UA2, '198.51.100.9'));
  const res = await issuer.validateRefresh(first.refreshToken, reqOf('laptop-device-0001', UA1, '203.0.113.5'));
  assert.equal(res.ok, false); assert.equal(res.code, 'SESSION_REPLACED'); assert.equal(res.status, 401);
});

test('refresh rotation keeps the same sid, deletes the old refresh token and issues a new pair', async () => {
  const { issuer, redis } = setup();
  const login = await issuer.issueLoginSession(user, 'staff', reqOf('laptop-device-0001', UA1, '203.0.113.5'));
  const sid = decode(login.encryptedToken).sid;
  const check = await issuer.validateRefresh(login.refreshToken, reqOf('laptop-device-0001', UA1, '203.0.113.5'));
  assert.equal(check.ok, true);
  const rotated = await issuer.rotateSession(user, 'staff', reqOf('laptop-device-0001', UA1, '203.0.113.5'), check.stored, login.refreshToken);
  assert.equal(decode(rotated.encryptedToken).sid, sid);
  assert.equal(redis.kv.has(`refresh:${login.refreshToken}`), false);
  assert.equal(JSON.parse(redis.kv.get(`refresh:${rotated.refreshToken}`)).sid, sid);
});

test('refresh from a different device/browser is refused (device mismatch)', async () => {
  const { issuer } = setup();
  const login = await issuer.issueLoginSession(user, 'staff', reqOf('laptop-device-0001', UA1, '203.0.113.5'));
  const res = await issuer.validateRefresh(login.refreshToken, reqOf('laptop-device-0001', UA2, '203.0.113.5'));
  assert.equal(res.ok, false); assert.equal(res.code, 'DEVICE_MISMATCH');
  const res2 = await issuer.validateRefresh(login.refreshToken, reqOf('stolen-device-9999', UA1, '203.0.113.5'));
  assert.equal(res2.ok, false);
});

test('legacy refresh records (no sid / no fpv) still validate and are upgraded on rotation', async () => {
  const { issuer, redis } = setup();
  const legacyHash = fp.legacyFingerprint('laptop-device-0001', UA1, '7');
  redis.kv.set('refresh:legacytoken', JSON.stringify({ userId: 7, fpHash: legacyHash }));
  const v = await issuer.validateRefresh('legacytoken', reqOf('laptop-device-0001', UA1, '203.0.113.5'));
  assert.equal(v.ok, true);
  const rotated = await issuer.rotateSession(user, 'staff', reqOf('laptop-device-0001', UA1, '203.0.113.5'), v.stored, 'legacytoken');
  const claims = decode(rotated.encryptedToken);
  assert.equal(claims.fpv, 2); assert.match(claims.sid, /^[0-9a-f]{32}$/);
});

test('unknown refresh token -> 401 INVALID_REFRESH', async () => {
  const { issuer } = setup();
  const r = await issuer.validateRefresh('nope', reqOf('x'.repeat(10), UA1, '1.1.1.1'));
  assert.deepEqual([r.ok, r.status, r.code], [false, 401, 'INVALID_REFRESH']);
});

test('FINGERPRINT_REQUIRE_DEVICE_ID=on refuses to issue a session for an unknown device id', async () => {
  const { issuer } = setup({ FINGERPRINT_REQUIRE_DEVICE_ID: 'on' });
  await assert.rejects(() => issuer.issueLoginSession(user, 'staff', reqOf(undefined, UA1, '1.1.1.1')), /device/i);
});

test('without the flag a missing device id is tolerated (warn only) so existing clients keep working', async () => {
  const { issuer } = setup();
  const out = await issuer.issueLoginSession(user, 'staff', reqOf(undefined, UA1, '1.1.1.1'));
  assert.ok(out.encryptedToken);
});
