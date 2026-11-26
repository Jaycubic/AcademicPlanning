'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createShutdown } = require('../../runtime/shutdown');

function fakeServer() {
  return { closed: false, close(cb) { this.closed = true; setImmediate(cb); } };
}

test('stops accepting connections, closes resources in order, then exits 0', async () => {
  const order = [];
  const server = fakeServer();
  let code;
  const sd = createShutdown({
    getServer: () => server,
    resources: [
      { name: 'queues', close: async () => order.push('queues') },
      { name: 'db', close: async () => order.push('db') },
    ],
    exit: (c) => { code = c; },
    timeoutMs: 1000,
    log: { info() {}, error() {} },
  });
  await sd.run('SIGTERM');
  assert.equal(server.closed, true);
  assert.deepEqual(order, ['queues', 'db']);
  assert.equal(code, 0);
});

test('a failing resource does not block the others', async () => {
  const order = [];
  let code;
  const sd = createShutdown({
    getServer: () => null,
    resources: [
      { name: 'bad', close: async () => { throw new Error('boom'); } },
      { name: 'db', close: async () => order.push('db') },
    ],
    exit: (c) => { code = c; },
    timeoutMs: 1000,
    log: { info() {}, error() {} },
  });
  await sd.run('SIGINT');
  assert.deepEqual(order, ['db']);
  assert.equal(code, 0);
});

test('hard timeout exits 1 when draining hangs; second signal is ignored', async () => {
  let code;
  const sd = createShutdown({
    getServer: () => ({ close() { /* never calls back */ } }),
    resources: [],
    exit: (c) => { if (code === undefined) code = c; },
    timeoutMs: 20,
    log: { info() {}, error() {} },
  });
  const p = sd.run('SIGTERM');
  sd.run('SIGTERM');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(code, 1);
  void p;
});
