// server/service/planning/generation/__tests__/generationLock.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sequelize = require('../../../../config/connection');
const { acquireGenerationLock, releaseGenerationLock } = require('../generationLock');
const { PlanningGenerationError } = require('../generationErrors');

test('generationLock: requires an active transaction', async () => {
  await assert.rejects(
    () => acquireGenerationLock(null, 10),
    /requires an active Sequelize transaction/
  );
});

test('generationLock: requires a valid cycleId', async () => {
  const fakeTx = {};
  await assert.rejects(
    () => acquireGenerationLock(fakeTx, null),
    /requires a valid cycleId/
  );
});

test('generationLock: executes advisory lock SQL inside the provided transaction', async () => {
  const originalQuery = sequelize.query;
  let queryCaptured = null;
  let optionsCaptured = null;

  sequelize.query = async (sql, options) => {
    queryCaptured = sql;
    optionsCaptured = options;
    return [{ acquired: true }];
  };

  const fakeTx = { id: 'mock-tx-123' };

  try {
    const res = await acquireGenerationLock(fakeTx, 42);
    assert.equal(res, true);
    assert.ok(queryCaptured.includes('academic_planning_generate:'));
    assert.ok(queryCaptured.includes('advisory_xact_lock'));
    assert.equal(optionsCaptured.transaction, fakeTx);
    assert.equal(optionsCaptured.replacements.cycleId, '42');
  } finally {
    sequelize.query = originalQuery;
  }
});

test('generationLock: throws PLANNING_ALREADY_GENERATING when lock is already held', async () => {
  const originalQuery = sequelize.query;

  sequelize.query = async () => {
    return [{ acquired: false }];
  };

  const fakeTx = { id: 'mock-tx-123' };

  try {
    await assert.rejects(
      () => acquireGenerationLock(fakeTx, 42),
      (err) => {
        assert.ok(err instanceof PlanningGenerationError);
        assert.equal(err.code, 'PLANNING_ALREADY_GENERATING');
        assert.equal(err.status, 409);
        return true;
      }
    );
  } finally {
    sequelize.query = originalQuery;
  }
});

test('generationLock: releaseGenerationLock resolves without error', async () => {
  const fakeTx = { id: 'mock-tx-123' };
  const res = await releaseGenerationLock(fakeTx, 42);
  assert.equal(res, true);
});
