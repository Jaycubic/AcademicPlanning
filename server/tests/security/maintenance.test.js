'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMaintenance } = require('../../middleware/maintenance');

function run(mw, { path = '/api/users', method = 'GET', headers = {}, cookies = {}, query = {} } = {}) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, headers: {}, cookies: {},
      status(c) { this.statusCode = c; return this; },
      set(k, v) { this.headers[k] = v; return this; },
      cookie(k, v, o) { this.cookies[k] = { v, o }; return this; },
      json(b) { resolve({ status: this.statusCode, body: b, headers: this.headers, res: this }); },
    };
    mw({ path, method, headers, cookies, query, originalUrl: path }, res, () => resolve({ nextCalled: true, res }));
  });
}
const noFile = () => false;

test('inactive: everything passes through', async () => {
  const m = createMaintenance({ env: {}, fileExists: noFile });
  assert.equal((await run(m.middleware)).nextCalled, true);
});

test('MAINTENANCE_MODE=on: API requests get 503 MAINTENANCE with Retry-After', async () => {
  const m = createMaintenance({ env: { MAINTENANCE_MODE: 'on', MAINTENANCE_RETRY_AFTER: '900' }, fileExists: noFile });
  const r = await run(m.middleware, { path: '/api/auth/login', method: 'POST' });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'MAINTENANCE');
  assert.equal(r.headers['Retry-After'], '900');
  assert.equal(r.headers['Cache-Control'], 'no-store');
});

test('flag file switches it on without a restart (and off again)', async () => {
  let present = false; let t = 0;
  const m = createMaintenance({ env: {}, fileExists: () => present, now: () => t });
  assert.equal((await run(m.middleware)).nextCalled, true);
  present = true; t += 6000;
  assert.equal((await run(m.middleware)).status, 503);
  present = false; t += 6000;
  assert.equal((await run(m.middleware)).nextCalled, true);
});

test('status endpoint stays reachable and reports state/message/eta', async () => {
  const m = createMaintenance({ env: { MAINTENANCE_MODE: 'on', MAINTENANCE_MESSAGE: 'Hardening', MAINTENANCE_ETA: '2026-12-01T10:00:00Z' }, fileExists: noFile });
  const r = await run(m.middleware, { path: '/api/maintenance/status' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.active, r.body.message, r.body.eta], [true, 'Hardening', '2026-12-01T10:00:00Z']);
});

test('status endpoint reports inactive when off', async () => {
  const m = createMaintenance({ env: {}, fileExists: noFile });
  const r = await run(m.middleware, { path: '/api/maintenance/status' });
  assert.equal(r.body.active, false);
});

test('bypass header with the right token lets the owner through; wrong token does not', async () => {
  const m = createMaintenance({ env: { MAINTENANCE_MODE: 'on', MAINTENANCE_BYPASS_TOKEN: 'owner-secret-123' }, fileExists: noFile });
  assert.equal((await run(m.middleware, { headers: { 'x-maintenance-bypass': 'owner-secret-123' } })).nextCalled, true);
  assert.equal((await run(m.middleware, { headers: { 'x-maintenance-bypass': 'nope' } })).status, 503);
});

test('bypass endpoint sets an httpOnly cookie for a correct token, and the cookie then bypasses', async () => {
  const m = createMaintenance({ env: { MAINTENANCE_MODE: 'on', MAINTENANCE_BYPASS_TOKEN: 'owner-secret-123' }, fileExists: noFile });
  const bad = await run(m.middleware, { path: '/api/maintenance/bypass', query: { token: 'wrong' } });
  assert.equal(bad.status, 403);
  const ok = await run(m.middleware, { path: '/api/maintenance/bypass', query: { token: 'owner-secret-123' } });
  assert.equal(ok.status, 200);
  const c = ok.res.cookies.maint_bypass;
  assert.equal(c.o.httpOnly, true); assert.equal(c.o.sameSite, 'strict');
  assert.equal((await run(m.middleware, { cookies: { maint_bypass: c.v } })).nextCalled, true);
});

test('no bypass token configured => bypass impossible (fail closed)', async () => {
  const m = createMaintenance({ env: { MAINTENANCE_MODE: 'on' }, fileExists: noFile });
  assert.equal((await run(m.middleware, { headers: { 'x-maintenance-bypass': '' } })).status, 503);
  assert.equal((await run(m.middleware, { path: '/api/maintenance/bypass', query: { token: '' } })).status, 403);
});

test('non-API paths (static assets, SPA) are not blocked by the API gate', async () => {
  const m = createMaintenance({ env: { MAINTENANCE_MODE: 'on' }, fileExists: noFile });
  assert.equal((await run(m.middleware, { path: '/assets/app.js' })).nextCalled, true);
});
