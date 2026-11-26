'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Y = require('yjs');
const { AuditManager } = require('../../utils/AuditManager');
const { auditManagerRouter } = require('../../realtime/auditManagerRoutes');

// Minimal request helper on a real listening server (no extra test dependency).
function request(a) {
  return {
    post: (path) => {
      const headers = { 'content-type': 'application/json' };
      const chain = {
        set: (k, v) => { headers[k] = v; return chain; },
        send: async (body) => {
          const srv = a.listen(0);
          await new Promise((r) => srv.once('listening', r));
          try {
            const res = await fetch(`http://127.0.0.1:${srv.address().port}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
            const text = await res.text();
            return { status: res.status, body: text ? JSON.parse(text) : undefined };
          } finally { srv.close(); }
        },
      };
      return chain;
    },
  };
}

function app(key = 'k-123') {
  const manager = new AuditManager(new Y.Doc());
  const a = express();
  a.use(auditManagerRouter({ getManager: () => manager, key }));
  return { a, manager };
}

test('applies an operation to the local manager and returns its result', async () => {
  const { a, manager } = app();
  const r = await request(a).post('/internal/audit-manager').set('x-internal-key', 'k-123')
    .send({ op: 'acquireLock', args: ['CGPA', 'UG2024'] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { result: true });
  assert.equal(manager.isLocked('CGPA', 'UG2024'), true);
});

test('a single-argument lock (acquireLock(lockKey)) gets the same key as in-process: "<key>:undefined"', async () => {
  const { a, manager } = app();
  // JSON turns the missing batch into null; the doc must still say ':undefined' like the native call did.
  await request(a).post('/internal/audit-manager').set('x-internal-key', 'k-123')
    .send({ op: 'acquireLock', args: ['PG_CAPSTONE|UG2022', undefined] });
  assert.deepEqual([...manager.locks.keys()], ['PG_CAPSTONE|UG2022:undefined']);
});

test('wrong or missing key is refused', async () => {
  const { a } = app();
  assert.equal((await request(a).post('/internal/audit-manager').send({ op: 'isLocked', args: ['a', 'b'] })).status, 401);
  assert.equal((await request(a).post('/internal/audit-manager').set('x-internal-key', 'nope')
    .send({ op: 'isLocked', args: ['a', 'b'] })).status, 401);
});

test('only the four AuditManager operations, with plain arguments, are accepted', async () => {
  const { a } = app();
  const send = (body) => request(a).post('/internal/audit-manager').set('x-internal-key', 'k-123').send(body);
  assert.equal((await send({ op: 'constructor', args: [] })).status, 400);
  assert.equal((await send({ op: 'acquireLock', args: [{ $gt: 1 }, 'b'] })).status, 400);
  assert.equal((await send({ op: 'updateProgress', args: ['a', 'b', 1, 2, 3] })).status, 400);
});

test('refuses to start without a key rather than running an open endpoint', () => {
  assert.throws(() => auditManagerRouter({ getManager: () => null, key: '' }), /key/);
});
