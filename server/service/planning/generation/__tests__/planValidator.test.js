// server/service/planning/generation/__tests__/planValidator.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validatePlanIR,
  validateUniqueOfferings,
  validateRequiredFields,
  validateDemandValues,
  validateCapacityValues,
  validateSourceModes,
} = require('../planValidator');

test('planValidator: validateUniqueOfferings catches duplicates', () => {
  const plan = {
    offerings: [
      { key: 'UGLE2026|Sem-3|CS101' },
      { key: 'UGLE2026|Sem-3|CS101' },
    ],
  };
  const errors = validateUniqueOfferings(plan);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes('Duplicate offering key'));
});

test('planValidator: validateRequiredFields checks for blank fields and non-positive credits', () => {
  const plan = {
    offerings: [
      { key: 'Off1', batch: '', semester: 'Sem-1', courseCode: 'CS101', courseTitle: 'Title', credits: 4 },
      { key: 'Off2', batch: 'B', semester: '', courseCode: 'CS101', courseTitle: 'Title', credits: 4 },
      { key: 'Off3', batch: 'B', semester: 'Sem-1', courseCode: '', courseTitle: 'Title', credits: 4 },
      { key: 'Off4', batch: 'B', semester: 'Sem-1', courseCode: 'CS101', courseTitle: '', credits: 4 },
      { key: 'Off5', batch: 'B', semester: 'Sem-1', courseCode: 'CS101', courseTitle: 'Title', credits: 0 },
    ],
  };
  const errors = validateRequiredFields(plan);
  assert.equal(errors.length, 5);
});

test('planValidator: validateDemandValues rejects negative counts', () => {
  const plan = {
    offerings: [
      { key: 'Off1', demandCount: -1 },
      { key: 'Off2', majorDemand: -2 },
      { key: 'Off3', minorDemand: -3 },
    ],
  };
  const errors = validateDemandValues(plan);
  assert.equal(errors.length, 3);
});

test('planValidator: validateCapacityValues rejects capacity out of [1..1000]', () => {
  const plan = {
    offerings: [
      { key: 'Off1', capacityResolved: 0 },
      { key: 'Off2', capacityResolved: 1001 },
      { key: 'Off3', capacityResolved: 40, sections: [{ seq: 1, capacity: -10 }] },
    ],
  };
  const errors = validateCapacityValues(plan);
  assert.equal(errors.length, 3);
});

test('planValidator: validateSourceModes checks for recognized source modes', () => {
  const plan = {
    offerings: [
      { key: 'Off1', source: 'DEMAND' },
      { key: 'Off2', source: 'COPY_FORWARD' },
      { key: 'Off3', source: 'UNKNOWN_SOURCE' },
    ],
  };
  const errors = validateSourceModes(plan);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes('unrecognized source mode'));
});

test('planValidator: validatePlanIR rejects sections with faculty assigned (§2 Rule 3, §15)', () => {
  const plan = {
    offerings: [
      {
        key: 'UGLE2026|Sem-3|CS101',
        batch: 'UGLE2026',
        semester: 'Sem-3',
        courseCode: 'CS101',
        courseTitle: 'CompSci',
        credits: 4,
        capacityResolved: 40,
        source: 'DEMAND',
        sections: [
          { seq: 1, capacity: 40, faculty: [{ id: 1, name: 'Dr. Smith' }] },
        ],
      },
    ],
  };

  const errors = validatePlanIR(plan);
  assert.ok(errors.some((e) => e.includes('faculty must not be assigned during generation')));
});
