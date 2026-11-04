'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  DEFAULT_CREDIT_RANGE,
  normalizeCreditRangePolicies,
  resolveCreditRange,
  validateCreditRangePolicies,
} = require('../creditRangePolicy');

const policies = {
  default: { minimum_credits: 16, maximum_credits: 20 },
  batches: {
    UGLE2024: { minimum_credits: 17, maximum_credits: 21 },
  },
  major_minor: [
    { major: 'Computer Science', minor: 'Design', minimum_credits: 18, maximum_credits: 22 },
  ],
  students: {
    'S100': { minimum_credits: 19, maximum_credits: 23 },
  },
};

test('resolves student, exact major/minor, batch, then default ranges', () => {
  assert.equal(resolveCreditRange(policies, {
    studentId: 'S100',
    batch: 'UGLE2024',
    major: 'Computer Science',
    minor: 'Design',
  }).scope, 'STUDENT');

  assert.deepEqual(resolveCreditRange(policies, {
    studentId: 'S101',
    batch: 'UGLE2024',
    major: ' computer   science ',
    minor: 'DESIGN',
  }), {
    minimum_credits: 18,
    maximum_credits: 22,
    major: 'Computer Science',
    minor: 'Design',
    scope: 'MAJOR_MINOR',
  });

  assert.equal(resolveCreditRange(policies, {
    studentId: 'S102',
    batch: 'UGLE 2024',
    major: 'Computer Science',
    minor: 'UNDECLARED MINOR',
  }).scope, 'BATCH');

  assert.deepEqual(resolveCreditRange(policies, {
    studentId: 'S103',
    batch: 'UNKNOWN',
    major: null,
    minor: null,
  }), { ...policies.default, scope: 'DEFAULT' });
});

test('normalizes missing policy values to the default range', () => {
  assert.deepEqual(normalizeCreditRangePolicies(null), {
    default: DEFAULT_CREDIT_RANGE,
    batches: {},
    major_minor: [],
    students: {},
  });
  assert.deepEqual(
    normalizeCreditRangePolicies({ default: { minimum_credits: 18, maximum_credits: 1000 } }).default,
    DEFAULT_CREDIT_RANGE
  );
});

test('rejects invalid ranges and batches outside the cycle', () => {
  assert.throws(() => validateCreditRangePolicies({
    default: { minimum_credits: 22, maximum_credits: 21 },
  }), /minimum no greater than maximum/);

  assert.throws(() => validateCreditRangePolicies({
    batches: { OTHER: { minimum_credits: 18, maximum_credits: 21 } },
  }, ['UGLE2024']), /outside this planning cycle/);

  assert.throws(() => validateCreditRangePolicies({
    batches: { OTHER: { minimum_credits: 18, maximum_credits: 21 } },
  }, []), /outside this planning cycle/);
});
