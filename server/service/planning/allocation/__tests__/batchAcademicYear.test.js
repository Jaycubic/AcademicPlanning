'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  getAcademicYearSqlValues,
  getBatchAcademicYearStanding,
  normalizeAcademicYear,
} = require('../batchAcademicYear');

test('normalizes short and long consecutive academic-year formats', () => {
  assert.equal(normalizeAcademicYear('2025-26'), '2025-26');
  assert.equal(normalizeAcademicYear('2025-2026'), '2025-26');
  assert.equal(normalizeAcademicYear('AY 2025-26'), '2025-26');
  assert.equal(normalizeAcademicYear('2025-27'), null);
  assert.deepEqual(getAcademicYearSqlValues('2025-26'), {
    academicYear: '2025-26',
    longAcademicYear: '2025-2026',
  });
});

test('resolves cohort year from the academic-year position in batch history', () => {
  const result = getBatchAcademicYearStanding(
    [{
      batch: 'UGLE2024',
      valid_academic_years: ['2024-2025', '2025-2026', '2026-27'],
    }],
    ['UGLE2024'],
    '2025-26'
  );

  assert.deepEqual(result, {
    standingByBatch: { UGLE2024: 2 },
    missingBatches: [],
    conflictingBatches: [],
  });
});

test('normalizes batch aliases and reports missing or conflicting mappings', () => {
  const result = getBatchAcademicYearStanding(
    [
      { batch: 'DES2024', valid_academic_years: ['2024-25', '2025-26'] },
      { batch: 'BDES2024', valid_academic_years: ['2023-24', '2024-25', '2025-26'] },
    ],
    ['BDES2024', 'UGLE2024'],
    '2025-26'
  );

  assert.deepEqual(result, {
    standingByBatch: {},
    missingBatches: ['UGLE2024'],
    conflictingBatches: ['BDES2024'],
  });
});
