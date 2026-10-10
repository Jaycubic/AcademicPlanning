// server/service/planning/generation/__tests__/generationContext.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createGenerationContext,
  setGenerationProgress,
  addGenerationWarning,
  ALLOWED_STAGES,
} = require('../generationContext');
const {
  normalizeGenerationRequest,
  validateGenerationOptions,
} = require('../../contracts/generationRequest');

test('generationContext: initializes context correctly with default stage', () => {
  const cycle = { id: 10, academic_year: 'AY 2027-28', annexure_academic_year: 'AY 2027-28' };
  const actor = { userId: 5, username: 'admin_user', role: 'ADMIN' };
  const options = { force: true, defaultCapacity: 35 };

  const ctx = createGenerationContext({
    cycle,
    actor,
    requestId: 'req-456',
    options,
  });

  assert.equal(ctx.cycleId, 10);
  assert.equal(ctx.academicYear, 'AY 2027-28');
  assert.equal(ctx.annexureAcademicYear, 'AY 2027-28');
  assert.equal(ctx.actor.userId, 5);
  assert.equal(ctx.actor.username, 'admin_user');
  assert.equal(ctx.actor.role, 'ADMIN');
  assert.equal(ctx.requestId, 'req-456');
  assert.equal(ctx.progress.stage, 'LOAD_INPUTS');
  assert.deepEqual(ctx.warnings, []);
  assert.ok(ctx.startedAt);
});

test('generationContext: setGenerationProgress advances through allowed stages', () => {
  const ctx = createGenerationContext({ cycle: { id: 1 } });

  for (const stage of ALLOWED_STAGES) {
    setGenerationProgress(ctx, stage, `Stage: ${stage}`);
    assert.equal(ctx.progress.stage, stage);
    assert.equal(ctx.progress.message, `Stage: ${stage}`);
  }
});

test('generationContext: setGenerationProgress rejects unrecognized stage', () => {
  const ctx = createGenerationContext({ cycle: { id: 1 } });
  assert.throws(
    () => setGenerationProgress(ctx, 'INVALID_STAGE_NAME', 'message'),
    /Invalid generation stage/
  );
});

test('generationContext: addGenerationWarning appends structured warnings', () => {
  const ctx = createGenerationContext({ cycle: { id: 1 } });
  addGenerationWarning(ctx, 'MISSING_DATA', 'Some warning', { row: 12 });
  assert.equal(ctx.warnings.length, 1);
  assert.deepEqual(ctx.warnings[0], {
    code: 'MISSING_DATA',
    message: 'Some warning',
    details: { row: 12 },
  });
});

test('generationRequest: default options normalize correctly', () => {
  const normalized = normalizeGenerationRequest({}, 25);
  assert.equal(normalized.cycleId, 25);
  assert.equal(normalized.options.force, false);
  assert.equal(normalized.options.defaultCapacity, null);
  assert.equal(normalized.options.sectioningStrategy, null);
  assert.equal(normalized.options.minTailRatio, null);

  const errors = validateGenerationOptions(normalized.options);
  assert.equal(errors.length, 0);
});

test('generationRequest: rejects invalid defaultCapacity (< 1 or > 1000)', () => {
  const low = normalizeGenerationRequest({ defaultCapacity: 0 }, 1);
  const lowErrors = validateGenerationOptions(low.options);
  assert.ok(lowErrors.some((e) => e.field === 'defaultCapacity' && e.code === 'INVALID_CAPACITY'));

  const high = normalizeGenerationRequest({ defaultCapacity: 1001 }, 1);
  const highErrors = validateGenerationOptions(high.options);
  assert.ok(highErrors.some((e) => e.field === 'defaultCapacity' && e.code === 'INVALID_CAPACITY'));

  const valid = normalizeGenerationRequest({ defaultCapacity: 45 }, 1);
  assert.equal(validateGenerationOptions(valid.options).length, 0);
});

test('generationRequest: rejects invalid minTailRatio (< 0.10 or > 1.00)', () => {
  const low = normalizeGenerationRequest({ minTailRatio: 0.05 }, 1);
  const lowErrors = validateGenerationOptions(low.options);
  assert.ok(lowErrors.some((e) => e.field === 'minTailRatio' && e.code === 'INVALID_TAIL_RATIO'));

  const high = normalizeGenerationRequest({ minTailRatio: 1.05 }, 1);
  const highErrors = validateGenerationOptions(high.options);
  assert.ok(highErrors.some((e) => e.field === 'minTailRatio' && e.code === 'INVALID_TAIL_RATIO'));

  const valid = normalizeGenerationRequest({ minTailRatio: 0.8 }, 1);
  assert.equal(validateGenerationOptions(valid.options).length, 0);
});

test('generationRequest: rejects invalid sectioningStrategy', () => {
  const bad = normalizeGenerationRequest({ sectioningStrategy: 'RANDOM' }, 1);
  const errors = validateGenerationOptions(bad.options);
  assert.ok(errors.some((e) => e.field === 'sectioningStrategy' && e.code === 'INVALID_STRATEGY'));

  const good1 = normalizeGenerationRequest({ sectioningStrategy: 'FILL_THEN_REBALANCE' }, 1);
  assert.equal(validateGenerationOptions(good1.options).length, 0);

  const good2 = normalizeGenerationRequest({ sectioningStrategy: 'EVEN' }, 1);
  assert.equal(validateGenerationOptions(good2.options).length, 0);
});
