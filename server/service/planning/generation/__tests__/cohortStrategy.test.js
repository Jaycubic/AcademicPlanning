// server/service/planning/generation/__tests__/cohortStrategy.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const {
  parseBatch,
  getProgramCode,
  calculateCohortYear,
  isDemandProgram,
  isDemandCohort,
  getGenerationMode,
} = require('../cohortStrategy');

const fixturePath = path.resolve(__dirname, '../__fixtures__/cohort_cases.json');
const cohortCases = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

test('cohortStrategy: parseBatch parses program and 4-digit year', () => {
  assert.deepEqual(parseBatch('UGLE2026'), { program: 'UGLE', year: 2026 });
  assert.deepEqual(parseBatch('bdes2025'), { program: 'BDES', year: 2025 });
  assert.deepEqual(parseBatch('DES2023'), { program: 'BDES', year: 2023 });
  assert.deepEqual(parseBatch('PGB2027'), { program: 'PGB', year: 2027 });
  assert.deepEqual(parseBatch('UGLE2026/BDES2026'), { program: 'UGLE', year: 2026 });
  assert.deepEqual(parseBatch('INVALID'), { program: null, year: null });
  assert.deepEqual(parseBatch(null), { program: null, year: null });
});

test('cohortStrategy: getProgramCode returns uppercase alphabetic program code', () => {
  assert.equal(getProgramCode('UGLE2026'), 'UGLE');
  assert.equal(getProgramCode('bdes2024'), 'BDES');
  assert.equal(getProgramCode('pgb2027'), 'PGB');
  assert.equal(getProgramCode(''), null);
});

test('cohortStrategy: passes all test vectors in cohort_cases.json', () => {
  for (const c of cohortCases) {
    const cohortYear = calculateCohortYear({
      batch: c.batch,
      academicYear: c.academicYear,
    });
    assert.equal(
      cohortYear,
      c.expectedCohortYear,
      `Cohort year mismatch for ${c.batch}: expected ${c.expectedCohortYear}, got ${cohortYear}`
    );

    const program = getProgramCode(c.batch);
    assert.equal(
      program,
      c.expectedProgram,
      `Program mismatch for ${c.batch}: expected ${c.expectedProgram}, got ${program}`
    );

    const isDemand = isDemandCohort({
      batch: c.batch,
      academicYear: c.academicYear,
    });
    assert.equal(
      isDemand,
      c.expectedIsDemand,
      `isDemand mismatch for ${c.batch}: expected ${c.expectedIsDemand}, got ${isDemand}`
    );

    const mode = getGenerationMode({
      batch: c.batch,
      academicYear: c.academicYear,
    });
    assert.equal(
      mode,
      c.expectedMode,
      `Mode mismatch for ${c.batch}: expected ${c.expectedMode}, got ${mode}`
    );
  }
});

test('cohortStrategy: respects custom config for demandPrograms and demandCohortYears', () => {
  const customConfig = {
    generation: {
      demandPrograms: ['PGB'],
      demandCohortYears: [1],
    },
  };

  assert.equal(
    isDemandCohort({ batch: 'PGB2027', academicYear: 'AY 2027-28', config: customConfig }),
    true
  );
  assert.equal(
    isDemandCohort({ batch: 'UGLE2026', academicYear: 'AY 2027-28', config: customConfig }),
    false
  );
  assert.equal(
    getGenerationMode({ batch: 'PGB2027', academicYear: 'AY 2027-28', config: customConfig }),
    'DEMAND'
  );
});
