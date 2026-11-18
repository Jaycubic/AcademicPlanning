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

test('maps the academic year right after a batch history to the next cohort year', () => {
  const result = getBatchAcademicYearStanding(
    [
      { batch: 'UGLE2025', valid_academic_years: ['2025-2026', '2026-2027'] },
      { batch: 'UGLE2026', valid_academic_years: ['2026-2027'] },
      { batch: 'PGB2026', valid_academic_years: ['2026-2027'] },
    ],
    ['UGLE2025', 'UGLE2026', 'PGB2026'],
    '2027-28'
  );

  assert.deepEqual(result, {
    standingByBatch: { UGLE2025: 3, UGLE2026: 2, PGB2026: 2 },
    missingBatches: [],
    conflictingBatches: [],
  });
});

test('does not extend more than one academic year past the batch history', () => {
  const result = getBatchAcademicYearStanding(
    [{ batch: 'UGLE2025', valid_academic_years: ['2025-2026', '2026-2027'] }],
    ['UGLE2025'],
    '2028-29'
  );

  assert.deepEqual(result.missingBatches, ['UGLE2025']);
  assert.deepEqual(result.standingByBatch, {});
});

test('prefers an explicit listing over the next-year fallback', () => {
  const result = getBatchAcademicYearStanding(
    [{ batch: 'UGLE2025', valid_academic_years: ['2025-2026', '2026-2027', '2027-2028'] }],
    ['UGLE2025'],
    '2027-28'
  );

  assert.deepEqual(result.standingByBatch, { UGLE2025: 3 });
  assert.deepEqual(result.missingBatches, []);
});

test('next-year fallback does not apply to a batch with no history rows', () => {
  const result = getBatchAcademicYearStanding([], ['UGLE2026'], '2027-28');
  assert.deepEqual(result.missingBatches, ['UGLE2026']);
});
