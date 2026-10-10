// server/service/planning/generation/__tests__/generationErrors.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PlanningGenerationError,
  createGenerationError,
  httpStatusForGenerationError,
  formatErrorEnvelope,
  STATUS_MAP,
} = require('../generationErrors');

test('generationErrors: maps all §7 error codes to expected HTTP status codes', () => {
  const expectedCodes = {
    CYCLE_NOT_FOUND: 404,
    CYCLE_LOCKED: 409,
    PLANNING_ALREADY_GENERATING: 409,
    PLANNING_INVALID_OPTIONS: 400,
    PLANNING_INPUT_MISSING: 422,
    PLANNING_INPUT_INCONSISTENT: 422,
    PLANNING_ENGINE_UNAVAILABLE: 503,
    PLANNING_ENGINE_INVALID_RESPONSE: 502,
    PLANNING_VALIDATION_FAILED: 422,
    PLANNING_PERSIST_FAILED: 500,
  };

  for (const [code, expectedStatus] of Object.entries(expectedCodes)) {
    assert.equal(
      httpStatusForGenerationError(code),
      expectedStatus,
      `Mismatch for code ${code}: expected ${expectedStatus}, got ${httpStatusForGenerationError(code)}`
    );
  }
});

test('generationErrors: createGenerationError builds instance of PlanningGenerationError', () => {
  const err = createGenerationError('CYCLE_LOCKED', 'Cycle is locked', { cycleId: 42 });
  assert.ok(err instanceof PlanningGenerationError);
  assert.ok(err instanceof Error);
  assert.equal(err.code, 'CYCLE_LOCKED');
  assert.equal(err.status, 409);
  assert.equal(err.message, 'Cycle is locked');
  assert.deepEqual(err.details, { cycleId: 42 });
});

test('generationErrors: sanitizes SQL and internal stack details', () => {
  const err = createGenerationError('PLANNING_PERSIST_FAILED', 'Failed query', {
    sql: 'SELECT * FROM users;',
    parameters: [1, 2],
    stack: 'SequelizeError...',
    safeField: 'visible',
  });

  assert.equal(err.details.sql, undefined);
  assert.equal(err.details.parameters, undefined);
  assert.equal(err.details.stack, undefined);
  assert.equal(err.details.safeField, 'visible');
});

test('generationErrors: formatErrorEnvelope matches standard API contract envelope', () => {
  const err = createGenerationError('PLANNING_INVALID_OPTIONS', 'Bad options', { field: 'capacity' });
  const envelope = formatErrorEnvelope(err, 'req-abc-123');

  assert.deepEqual(envelope, {
    error: {
      code: 'PLANNING_INVALID_OPTIONS',
      message: 'Bad options',
      details: { field: 'capacity' },
    },
    meta: {
      request_id: 'req-abc-123',
    },
  });
});
