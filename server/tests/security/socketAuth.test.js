'use strict';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.TOKEN_ENCRYPTION_KEY = 'test-encryption-key';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const redisPath = require.resolve(path.join(__dirname, '../../utils/redisClient'));
const revoked = new Set();
require.cache[redisPath] = { id: redisPath, filename: redisPath, loaded: true,
  exports: { exists: async (k) => (revoked.has(k) ? 1 : 0) } };
const { socketAuth } = require('../../middleware/socketAuth');

const tok = () => jwt.sign({ jti: crypto.randomUUID(), userId: 1, role: 'staff' }, process.env.JWT_SECRET, { expiresIn: '5m' });
const call = (handshake) => new Promise((resolve) => {
  const socket = { handshake: { headers: {}, auth: {}, ...handshake }, data: {} };
  socketAuth(socket, (err) => resolve({ err, socket }));
});

test('rejects a connection with no credentials', async () => {
  const { err } = await call({});
  assert.ok(err instanceof Error);
});
test('accepts the accessToken cookie sent on the handshake', async () => {
  const { err, socket } = await call({ headers: { cookie: `foo=1; accessToken=${tok()}; bar=2` } });
  assert.equal(err, undefined);
  assert.equal(socket.data.user.userId, 1);
});
test('accepts handshake.auth.token', async () => {
  const { err } = await call({ auth: { token: tok() } });
  assert.equal(err, undefined);
});
test('rejects a tampered token', async () => {
  const { err } = await call({ auth: { token: tok() + 'x' } });
  assert.ok(err instanceof Error);
});
test('rejects a revoked token', async () => {
  const t = tok(); revoked.add(t);
  const { err } = await call({ auth: { token: t } });
  assert.ok(err instanceof Error);
});
test('SOCKET_AUTH=off is an explicit kill switch', async () => {
  process.env.SOCKET_AUTH = 'off';
  try { const { err } = await call({}); assert.equal(err, undefined); }
  finally { delete process.env.SOCKET_AUTH; }
});
