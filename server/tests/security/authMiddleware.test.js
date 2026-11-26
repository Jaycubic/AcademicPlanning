// Security regression tests for middleware/auth.js (node:test, no DB / Redis needed).
'use strict';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.TOKEN_ENCRYPTION_KEY = 'test-encryption-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const CryptoJS = require('crypto-js');

// Stub the Redis client BEFORE auth.js is loaded so no connection is attempted.
const redisPath = require.resolve(path.join(__dirname, '../../utils/redisClient'));
const revoked = new Set();
require.cache[redisPath] = {
  id: redisPath, filename: redisPath, loaded: true,
  exports: { exists: async (k) => (revoked.has(k) ? 1 : 0) },
};
const auth = require('../../middleware/auth');

const fp = (deviceId, ua, userId) =>
  CryptoJS.SHA256(`${deviceId}|${ua}|${userId}`).toString();

function makeToken(extra = {}) {
  return jwt.sign({ jti: require('node:crypto').randomUUID(), userId: 7, role: 'staff', fpHash: fp('dev1', 'UA', '7'), ...extra },
    process.env.JWT_SECRET, { expiresIn: '5m' });
}
function run(mw, req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, body: b, nextCalled: false }); },
    };
    mw({ headers: {}, cookies: {}, query: {}, body: {}, path: '/x', ...req }, res,
      () => resolve({ status: 200, nextCalled: true }));
  });
}
function captureConsole(fn) {
  const out = [];
  const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(orig)) console[k] = (...a) => out.push(a.map(String).join(' ') + ' ' + a.map((x) => JSON.stringify(x)).join(' '));
  return fn().finally(() => Object.assign(console, orig)).then((r) => ({ r, out }));
}

test('validateToken: a valid request never prints the decoded token claims', async () => {
  const token = makeToken();
  const { r, out } = await captureConsole(() => run(auth.validateToken, {
    headers: { authorization: `Bearer ${token}`, 'x-device-id': 'dev1', 'user-agent': 'UA' },
  }));
  assert.equal(r.nextCalled, true);
  const blob = out.join('\n');
  assert.ok(!blob.includes('fpHash'), 'fingerprint hash must not be logged');
  assert.ok(!blob.includes('Decoded token'), 'decoded token must not be logged');
});

test('validateToken: wrong device fingerprint is rejected', async () => {
  const r = await run(auth.validateToken, {
    headers: { authorization: `Bearer ${makeToken()}`, 'x-device-id': 'other', 'user-agent': 'UA' },
  });
  assert.equal(r.status, 401);
});

test('validateToken: revoked token is rejected', async () => {
  const token = makeToken();
  revoked.add(token);
  const r = await run(auth.validateToken, {
    headers: { authorization: `Bearer ${token}`, 'x-device-id': 'dev1', 'user-agent': 'UA' },
  });
  assert.equal(r.status, 401);
});

test('validateTokenOnlyJwt: no token -> 401, valid token -> next, tampered -> 401', async () => {
  assert.equal((await run(auth.validateTokenOnlyJwt, {})).status, 401);
  const ok = await run(auth.validateTokenOnlyJwt, { headers: { authorization: `Bearer ${makeToken()}` } });
  assert.equal(ok.nextCalled, true);
  const bad = await run(auth.validateTokenOnlyJwt, { headers: { authorization: `Bearer ${makeToken()}x` } });
  assert.equal(bad.status, 401);
});
