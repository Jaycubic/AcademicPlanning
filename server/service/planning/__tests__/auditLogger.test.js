// server/service/planning/__tests__/auditLogger.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { diff, logGeneration, logChangeSet } = require('../auditLogger');

test('auditLogger.diff: returns only modified keys', () => {
  const before = { a: 1, b: 'old', c: [1, 2], d: 'keep' };
  const after = { a: 2, b: 'new', c: [1, 2], d: 'keep', e: 'added' };

  const result = diff(before, after);
  assert.deepEqual(result.before, { a: 1, b: 'old' });
  assert.deepEqual(result.after, { a: 2, b: 'new', e: 'added' });
});

test('auditLogger.diff: handles null or empty objects', () => {
  const result = diff(null, { a: 1 });
  assert.deepEqual(result.before, {});
  assert.deepEqual(result.after, { a: 1 });
});

test('auditLogger.logGeneration: exists and is callable', () => {
  assert.strictEqual(typeof logGeneration, 'function');
});

test('auditLogger.logChangeSet: exists and is callable', () => {
  assert.strictEqual(typeof logChangeSet, 'function');
});
