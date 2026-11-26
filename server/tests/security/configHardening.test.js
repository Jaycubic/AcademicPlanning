'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCorsOptions } = require('../../middleware/corsConfig');
const { safeEqual } = require('../../utils/safeEqual');

const ask = (opts, origin) => new Promise((res, rej) => opts.origin(origin, (e, ok) => (e ? rej(e) : res(ok))));

test('CORS: unset allowlist keeps legacy reflect-origin behaviour', () => {
  const o = buildCorsOptions({});
  assert.equal(o.origin, true);
  assert.equal(o.credentials, true);
});
test('CORS: allowlist admits listed origins and same-origin (no Origin header)', async () => {
  const o = buildCorsOptions({ CORS_ALLOWED_ORIGINS: 'https://a.example, https://b.example' });
  assert.equal(await ask(o, 'https://a.example'), true);
  assert.equal(await ask(o, 'https://b.example'), true);
  assert.equal(await ask(o, undefined), true);
});
test('CORS: allowlist rejects unlisted origins', async () => {
  const o = buildCorsOptions({ CORS_ALLOWED_ORIGINS: 'https://a.example' });
  assert.equal(await ask(o, 'https://evil.example'), false);
});
test('safeEqual: equal, unequal, different length, non-string', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
  assert.equal(safeEqual(undefined, 'abc'), false);
  assert.equal(safeEqual('abc', undefined), false);
  assert.equal(safeEqual(undefined, undefined), false);
});
