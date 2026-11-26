// node --test perf/security/classify.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, isSideEffectRoute } from './classify.mjs';

test('a quote that turns a 200 into a 500 with a SQL syntax message is an injection', () => {
  const r = classify({ status: 200, body: '[]' }, { status: 500, body: '{"error":"syntax error at or near \\"x\\""}' });
  assert.equal(r, 'sqli');
});

test('unterminated quoted string and SequelizeDatabaseError are also injection signals', () => {
  assert.equal(classify({ status: 200, body: '' }, { status: 500, body: 'unterminated quoted string at or near' }), 'sqli');
  assert.equal(classify({ status: 200, body: '' }, { status: 500, body: '{"name":"SequelizeDatabaseError"}' }), 'sqli');
});

test('a 500 that leaks an internal message without SQL syntax is an info leak, not injection', () => {
  assert.equal(classify({ status: 200, body: '' }, { status: 500, body: '{"error":"Cannot read properties of undefined"}' }), 'leak');
});

test('identical behaviour with and without the quote is clean', () => {
  assert.equal(classify({ status: 200, body: '[]' }, { status: 200, body: '[]' }), 'clean');
  assert.equal(classify({ status: 500, body: 'x' }, { status: 500, body: 'x' }), 'clean');
});

test('routes whose names imply side effects are skipped', () => {
  assert.equal(isSideEffectRoute('/api/sports-attendance/sync-google-sheet'), true);
  assert.equal(isSideEffectRoute('/api/specialization-repair/run'), true);
  assert.equal(isSideEffectRoute('/api/electives-portal/v1/anything'), true);
  assert.equal(isSideEffectRoute('/api/sports-attendance/unique'), false);
});
