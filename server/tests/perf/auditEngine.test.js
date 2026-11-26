'use strict';
// One audit-engine API, three back ends (AUDIT_ENGINE): native (napi, in-process) | service (rust-audit-service)
// | shadow (both; the NATIVE result is returned, differences are logged) - used to prove the service identical.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuditEngine, ENGINE_NAMES } = require('../../service/audit/auditEngine');

const fakeNative = (out = 'N') => {
  const calls = [];
  const api = {};
  for (const fn of Object.keys(ENGINE_NAMES)) api[fn] = (...a) => { calls.push([fn, a]); return typeof out === 'function' ? out(fn, a) : out; };
  return { api, calls };
};

test('exposes exactly the ten functions the napi addon exports', () => {
  assert.deepEqual(Object.keys(ENGINE_NAMES).sort(), [
    'runCgpaAudit', 'runCreditsAudit', 'runExperientialLearningAudit', 'runFoundationCoreAudit', 'runOthersShortfallAudit',
    'runPgCgpaAudit', 'runPgGlobalMandateAudit', 'runSpecializationAudit', 'runSportsAudit', 'runUokAudit',
  ]);
});

test('native mode returns the addon result unchanged (as a promise)', async () => {
  const n = fakeNative('[{"student_id":1}]');
  const e = createAuditEngine({ mode: 'native', loadNative: () => n.api });
  assert.equal(await e.runCgpaAudit('[]', '{}'), '[{"student_id":1}]');
  assert.deepEqual(n.calls, [['runCgpaAudit', ['[]', '{}']]]);
});

test('native mode propagates the addon error like the synchronous call threw', async () => {
  const e = createAuditEngine({ mode: 'native', loadNative: () => ({ runUokAudit: () => { throw new Error('bad json'); } }) });
  await assert.rejects(() => e.runUokAudit('x', '{}'), /bad json/);
});

test('service mode sends the engine name and the same string arguments', async () => {
  const sent = [];
  const e = createAuditEngine({ mode: 'service', callService: async (name, args) => { sent.push([name, args]); return 'S'; } });
  assert.equal(await e.runExperientialLearningAudit('a', 'b', 'c', 'd'), 'S');
  assert.equal(await e.runPgGlobalMandateAudit('r', 's', 'p'), 'S');
  assert.deepEqual(sent, [['experiential_learning', ['a', 'b', 'c', 'd']], ['pg_global_mandate', ['r', 's', 'p']]]);
});

test('shadow mode returns the native result and reports a mismatch', async () => {
  const logged = [];
  const e = createAuditEngine({
    mode: 'shadow', loadNative: () => fakeNative('[1]').api, callService: async () => '[2]',
    log: (level, obj) => logged.push([level, obj]),
  });
  assert.equal(await e.runSportsAudit('a', 'b', 'c'), '[1]');
  await e.idle();
  assert.equal(logged.length, 1);
  assert.equal(logged[0][1].engine, 'sports');
  assert.equal(logged[0][1].equal, false);
});

test('shadow mode keeps serving the native result when the service is down', async () => {
  const logged = [];
  const e = createAuditEngine({
    mode: 'shadow', loadNative: () => fakeNative('[1]').api, callService: async () => { throw new Error('ECONNREFUSED'); },
    log: (level, obj) => logged.push([level, obj]),
  });
  assert.equal(await e.runCreditsAudit('a', 'b'), '[1]');
  await e.idle();
  assert.match(logged[0][1].err, /ECONNREFUSED/);
});

test('shadow mode records agreement too, so "0 mismatches in N runs" is provable', async () => {
  const logged = [];
  const e = createAuditEngine({
    mode: 'shadow', loadNative: () => fakeNative('[7]').api, callService: async () => '[7]',
    log: (level, obj) => logged.push([level, obj]),
  });
  await e.runPgCgpaAudit('a', 'b');
  await e.idle();
  assert.deepEqual([logged[0][0], logged[0][1].equal], ['info', true]);
});

test('shadow separates "same content, different order" from a real difference', async () => {
  const logged = [];
  const native = '[{"id":1,"c":["x","y"]},{"id":2,"c":[]}]';
  const reordered = '[{"id":2,"c":[]},{"c":["y","x"],"id":1}]';
  const e = createAuditEngine({
    mode: 'shadow', loadNative: () => fakeNative(native).api, callService: async () => reordered,
    log: (level, obj) => logged.push([level, obj]),
  });
  await e.runUokAudit('a', 'b');
  await e.idle();
  assert.deepEqual([logged[0][0], logged[0][1].equal, logged[0][1].sameContent], ['info', false, true]);

  const e2 = createAuditEngine({
    mode: 'shadow', loadNative: () => fakeNative(native).api, callService: async () => '[{"id":1,"c":["x"]},{"id":2,"c":[]}]',
    log: (level, obj) => logged.push([level, obj]),
  });
  await e2.runUokAudit('a', 'b');
  await e2.idle();
  assert.deepEqual([logged[1][0], logged[1][1].sameContent], ['error', false]);
});

test('an unknown mode is refused at start-up instead of silently picking one', () => {
  assert.throws(() => createAuditEngine({ mode: 'rust' }), /AUDIT_ENGINE/);
});
