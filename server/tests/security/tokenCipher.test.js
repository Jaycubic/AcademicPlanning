'use strict';
// Memoised access-token decryption: same result as the inline CryptoJS code in middleware/auth.js,
// computed once per (key, ciphertext) instead of on every request.
const test = require('node:test');
const assert = require('node:assert/strict');
const CryptoJS = require('crypto-js');
const { createTokenCipher } = require('../../security/tokenCipher');

// Oracle: the original inline logic.
function legacy(encrypted, key) {
  let token = encrypted;
  try {
    const d = CryptoJS.AES.decrypt(encrypted, key).toString(CryptoJS.enc.Utf8);
    if (d) token = d;
  } catch (_) { /* raw */ }
  return token;
}

const KEY = 'k'.repeat(64);
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOjF9.sig';
const ENC = CryptoJS.AES.encrypt(JWT, KEY).toString();

test('same output as the inline decrypt for encrypted, raw and garbage input', () => {
  const c = createTokenCipher();
  for (const input of [ENC, JWT, 'not-a-token', 'U2FsdGVkX1+garbage==', '']) {
    assert.equal(c.decryptAccessToken(input, KEY), legacy(input, KEY), JSON.stringify(input));
  }
});

test('decrypts each (key, ciphertext) once', () => {
  let calls = 0;
  const c = createTokenCipher({ decrypt: (e, k) => { calls++; return legacy(e, k); } });
  for (let i = 0; i < 50; i++) c.decryptAccessToken(ENC, KEY);
  assert.equal(calls, 1);
  assert.equal(c.decryptAccessToken(ENC, KEY), JWT);
});

test('a different key is a different cache entry (key rotation takes effect)', () => {
  const c = createTokenCipher();
  assert.equal(c.decryptAccessToken(ENC, KEY), JWT);
  assert.equal(c.decryptAccessToken(ENC, 'other-key'), legacy(ENC, 'other-key'));
});

test('cache is bounded and entries expire', () => {
  let now = 0;
  let calls = 0;
  const c = createTokenCipher({ max: 3, ttlMs: 1000, now: () => now, decrypt: (e) => { calls++; return e.toUpperCase(); } });
  ['a', 'b', 'c', 'd'].forEach((x) => c.decryptAccessToken(x, KEY));
  assert.ok(c.size() <= 3);
  now = 5000;
  c.decryptAccessToken('d', KEY);
  assert.equal(calls, 5); // expired entry recomputed
});
