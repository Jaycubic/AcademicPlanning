'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveRole } = require('../../runtime/role');

test('default (unset) keeps today\'s single-process behaviour', () => {
  assert.deepEqual(resolveRole({}), { role: 'all', http: true, background: true });
});

test('api serves HTTP + sockets only; worker runs crons/queues without a port', () => {
  assert.deepEqual(resolveRole({ ACP_ROLE: 'api' }), { role: 'api', http: true, background: false });
  assert.deepEqual(resolveRole({ ACP_ROLE: 'worker' }), { role: 'worker', http: false, background: true });
  assert.deepEqual(resolveRole({ ACP_ROLE: ' Worker ' }), { role: 'worker', http: false, background: true });
});

test('unknown values fail closed to the safe default instead of silently disabling crons', () => {
  assert.deepEqual(resolveRole({ ACP_ROLE: 'apii' }), { role: 'all', http: true, background: true });
});
