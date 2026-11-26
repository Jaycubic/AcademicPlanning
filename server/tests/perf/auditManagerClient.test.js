'use strict';
// AuditManager over the wire: api/worker processes talk to the single realtime owner of the Yjs doc.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuditManagerClient } = require('../../realtime/auditManagerClient');
const { AuditManager } = require('../../utils/AuditManager');
const Y = require('yjs');

// A fake transport that applies ops to a REAL AuditManager, optionally slowly, recording the order.
function realBackend({ delays = {} } = {}) {
  const manager = new AuditManager(new Y.Doc());
  const seen = [];
  const send = async (op) => {
    seen.push(`${op.op}:${op.args.join('|')}`);
    await new Promise((r) => setTimeout(r, delays[op.op] || 0));
    return { result: manager[op.op](...op.args) };
  };
  return { manager, seen, send };
}

test('acquireLock resolves to the same booleans the in-process manager returns', async () => {
  const b = realBackend();
  const c = createAuditManagerClient({ send: b.send });
  assert.equal(await c.acquireLock('CGPA', 'UG2024'), true);
  assert.equal(await c.acquireLock('CGPA', 'UG2024'), false);   // one audit per type+batch, cluster-wide
  assert.equal(await c.isLocked('CGPA', 'UG2024'), true);
});

test('progress and release keep their order per audit even when the transport is slow', async () => {
  const b = realBackend({ delays: { updateProgress: 15 } });
  const c = createAuditManagerClient({ send: b.send });
  await c.acquireLock('UOK', 'B1');
  c.updateProgress('UOK', 'B1', 40);   // not awaited, exactly like the controllers
  c.releaseLock('UOK', 'B1');
  await c.flush();
  assert.equal(b.manager.isLocked('UOK', 'B1'), false);
  assert.equal(b.manager.progress.has('UOK:B1'), false);       // a late progress must not resurrect the entry
  assert.deepEqual(b.seen.filter((s) => s.includes('UOK')).slice(-1), ['releaseLock:UOK|B1']);
});

test('a burst of progress updates only sends the newest one still queued', async () => {
  const b = realBackend({ delays: { updateProgress: 10 } });
  const c = createAuditManagerClient({ send: b.send });
  for (let p = 1; p <= 50; p += 1) c.updateProgress('SPORTS', 'B2', p);
  await c.flush();
  const sent = b.seen.filter((s) => s.startsWith('updateProgress'));
  assert.ok(sent.length < 10, `sent ${sent.length} of 50`);
  assert.equal(b.manager.progress.get('SPORTS:B2'), 50);
});

test('fire-and-forget calls never reject into the caller; release is retried', async () => {
  let failures = 2;
  const calls = [];
  const send = async (op) => {
    calls.push(op.op);
    if (op.op === 'releaseLock' && failures-- > 0) throw new Error('realtime restarting');
    return { result: undefined };
  };
  const c = createAuditManagerClient({ send, retryDelayMs: 1, log: () => {} });
  c.updateProgress('X', 'Y', 10);
  c.releaseLock('X', 'Y');
  await c.flush();
  assert.equal(calls.filter((o) => o === 'releaseLock').length, 3);
});

test('acquireLock surfaces a transport failure so the request fails instead of running unlocked', async () => {
  const c = createAuditManagerClient({ send: async () => { throw new Error('ECONNREFUSED'); }, log: () => {} });
  await assert.rejects(() => c.acquireLock('CGPA', 'B'), /ECONNREFUSED/);
});
