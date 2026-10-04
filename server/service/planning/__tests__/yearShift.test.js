// server/service/planning/__tests__/yearShift.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  shiftBatchYears,
  shiftAcademicYear,
  isDemandDrivenBatch,
} = require('../yearShift');

test('shiftBatchYears: shifts all 4-digit runs', () => {
  assert.equal(shiftBatchYears('UGLE2026/BDES2026', 1), 'UGLE2027/BDES2027');
  assert.equal(shiftBatchYears('PGB2026', -1), 'PGB2025');
  assert.equal(shiftBatchYears('MSC2027', -1), 'MSC2026');
  assert.equal(shiftBatchYears('SPECIAL_NO_YEAR', 1), 'SPECIAL_NO_YEAR');
});

test('shiftAcademicYear: shifts formatted and bare AY strings', () => {
  assert.equal(shiftAcademicYear('AY 2027-28', -1), 'AY 2026-27');
  assert.equal(shiftAcademicYear('2027-28', -1), '2026-27');
  assert.equal(shiftAcademicYear('AY 2027-28', 1), 'AY 2028-29');
});

test('isDemandDrivenBatch: accurately partitions UG cohorts vs PG/first-year in AY 2027-28', () => {
  const cycle = {
    academic_year: 'AY 2027-28',
    config: {
      demand_years: [2, 3, 4],
      demand_programs_regex: '^(UGLE|BDES)\\d{4}$',
    },
  };

  // Demand driven: UG years 2, 3, 4
  assert.equal(isDemandDrivenBatch('UGLE2026', cycle), true); // 2027 - 2026 + 1 = 2
  assert.equal(isDemandDrivenBatch('BDES2026', cycle), true); // 2
  assert.equal(isDemandDrivenBatch('UGLE2025', cycle), true); // 3
  assert.equal(isDemandDrivenBatch('BDES2025', cycle), true); // 3
  assert.equal(isDemandDrivenBatch('UGLE2024', cycle), true); // 4
  assert.equal(isDemandDrivenBatch('BDES2024', cycle), true); // 4

  // Not demand driven
  assert.equal(isDemandDrivenBatch('UGLE2027/BDES2027', cycle), false); // Year 1 & compound
  assert.equal(isDemandDrivenBatch('PGB2026', cycle), false); // PG
  assert.equal(isDemandDrivenBatch('MSC2026', cycle), false); // MSC
  assert.equal(isDemandDrivenBatch('PHD2027', cycle), false); // PHD
});
