'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveRole } = require('../../runtime/role');

// http        : mounts the REST API and listens on PORT
// background  : crons + BullMQ workers + startup audit
// socketServer: owns Socket.IO + Yjs + AuditManager (exactly one process may)
// emitter     : emits to sockets through Redis instead of a local Socket.IO server
// sync        : runs sequelize.sync() at boot (one process, not N cluster instances racing)
// proxySocket : forwards /socket.io (HTTP + WebSocket upgrade) to the realtime process

test('default (unset) keeps today\'s single-process behaviour', () => {
  assert.deepEqual(resolveRole({}), {
    role: 'all', http: true, background: true, socketServer: true, emitter: false, sync: true, proxySocket: false,
  });
});

test('api: HTTP only, emits via Redis, proxies sockets, never syncs (safe to run N copies)', () => {
  assert.deepEqual(resolveRole({ ACP_ROLE: 'api' }), {
    role: 'api', http: true, background: false, socketServer: false, emitter: true, sync: false, proxySocket: true,
  });
});

test('worker: crons/queues and the schema sync, no port, emits via Redis', () => {
  assert.deepEqual(resolveRole({ ACP_ROLE: ' Worker ' }), {
    role: 'worker', http: false, background: true, socketServer: false, emitter: true, sync: true, proxySocket: false,
  });
});

test('realtime: the single owner of Socket.IO, Yjs and the audit locks', () => {
  assert.deepEqual(resolveRole({ ACP_ROLE: 'realtime' }), {
    role: 'realtime', http: false, background: false, socketServer: true, emitter: false, sync: false, proxySocket: false,
  });
});

test('unknown values fail closed to the safe default instead of silently disabling crons', () => {
  assert.equal(resolveRole({ ACP_ROLE: 'apii' }).role, 'all');
});

test('every role combination keeps exactly one owner of each singleton when deployed as documented', () => {
  const split = ['api', 'api', 'api', 'realtime', 'worker'].map((r) => resolveRole({ ACP_ROLE: r }));
  assert.equal(split.filter((r) => r.socketServer).length, 1);
  assert.equal(split.filter((r) => r.background).length, 1);
  assert.equal(split.filter((r) => r.sync).length, 1);
});
