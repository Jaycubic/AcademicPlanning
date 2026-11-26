'use strict';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.TOKEN_ENCRYPTION_KEY = 'test-encryption-key';
const test = require('node:test');
const assert = require('node:assert/strict');
const fp = require('../../security/deviceFingerprint');

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const CHROME_WIN_NEWER = CHROME_WIN.replace('130.0.0.0', '131.0.6778.86');
const FIREFOX_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0';
const SAFARI_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const EDGE = CHROME_WIN + ' Edg/130.0.2849.80';

test('parseUserAgent: browser family, OS and device class without version numbers', () => {
  assert.deepEqual(fp.parseUserAgent(CHROME_WIN), { browser: 'chrome', os: 'windows', device: 'desktop' });
  assert.deepEqual(fp.parseUserAgent(FIREFOX_WIN), { browser: 'firefox', os: 'windows', device: 'desktop' });
  assert.deepEqual(fp.parseUserAgent(SAFARI_IOS), { browser: 'safari', os: 'ios', device: 'mobile' });
  assert.equal(fp.parseUserAgent(EDGE).browser, 'edge');
  assert.deepEqual(fp.parseUserAgent(''), { browser: 'other', os: 'other', device: 'desktop' });
});

test('computeFingerprint is stable across browser version updates (no surprise logouts)', () => {
  const a = fp.computeFingerprint({ deviceId: 'abcdef123456', userAgent: CHROME_WIN, userId: 5 });
  const b = fp.computeFingerprint({ deviceId: 'abcdef123456', userAgent: CHROME_WIN_NEWER, userId: 5 });
  assert.equal(a, b);
});

test('computeFingerprint changes with device, browser family, OS and user', () => {
  const base = { deviceId: 'abcdef123456', userAgent: CHROME_WIN, userId: 5 };
  const h = fp.computeFingerprint(base);
  assert.notEqual(h, fp.computeFingerprint({ ...base, deviceId: 'zzzzzz123456' }));
  assert.notEqual(h, fp.computeFingerprint({ ...base, userAgent: FIREFOX_WIN }));
  assert.notEqual(h, fp.computeFingerprint({ ...base, userAgent: SAFARI_IOS }));
  assert.notEqual(h, fp.computeFingerprint({ ...base, userId: 6 }));
});

test('computeFingerprint is keyed (HMAC) - different pepper gives a different value', () => {
  const ctx = { deviceId: 'abcdef123456', userAgent: CHROME_WIN, userId: 5 };
  const a = fp.computeFingerprint(ctx);
  process.env.FINGERPRINT_PEPPER = 'another-pepper';
  try { assert.notEqual(a, fp.computeFingerprint(ctx)); } finally { delete process.env.FINGERPRINT_PEPPER; }
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('matchesFingerprint: v2 token matches, tampered does not', () => {
  const ctx = { deviceId: 'abcdef123456', userAgent: CHROME_WIN, userId: 5 };
  const payload = { fpv: 2, fpHash: fp.computeFingerprint(ctx) };
  assert.equal(fp.matchesFingerprint(payload, ctx), true);
  assert.equal(fp.matchesFingerprint({ ...payload, fpHash: 'x'.repeat(64) }, ctx), false);
  assert.equal(fp.matchesFingerprint(payload, { ...ctx, deviceId: 'other-device-1' }), false);
});

test('matchesFingerprint: legacy v1 (full-UA SHA256) tokens still verify during rollout, and can be switched off', () => {
  const ctx = { deviceId: 'abcdef123456', userAgent: CHROME_WIN, userId: 5 };
  const legacy = { fpHash: fp.legacyFingerprint(ctx.deviceId, ctx.userAgent, String(ctx.userId)) };
  assert.equal(fp.matchesFingerprint(legacy, ctx), true);
  process.env.FINGERPRINT_LEGACY = 'off';
  try { assert.equal(fp.matchesFingerprint(legacy, ctx), false); } finally { delete process.env.FINGERPRINT_LEGACY; }
});

test('isWellFormedDeviceId rejects empty, unknown and absurd values', () => {
  assert.equal(fp.isWellFormedDeviceId('3f2a9b7c1d4e5f60'), true);
  assert.equal(fp.isWellFormedDeviceId('unknown'), false);
  assert.equal(fp.isWellFormedDeviceId(''), false);
  assert.equal(fp.isWellFormedDeviceId(undefined), false);
  assert.equal(fp.isWellFormedDeviceId('a'.repeat(300)), false);
  assert.equal(fp.isWellFormedDeviceId('<script>alert(1)</script>'), false);
});

test('ipPrefix groups IPv4 by /24 and IPv6 by /48 and tolerates junk', () => {
  assert.equal(fp.ipPrefix('203.0.113.77'), '203.0.113.0/24');
  assert.equal(fp.ipPrefix('::ffff:203.0.113.77'), '203.0.113.0/24');
  assert.equal(fp.ipPrefix('2001:db8:abcd:12::1'), '2001:db8:abcd::/48');
  assert.equal(fp.ipPrefix(undefined), 'unknown');
  assert.equal(fp.ipPrefix('not-an-ip'), 'unknown');
});
