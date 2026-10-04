// server/service/planning/__tests__/planningConfig.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_CONFIG,
  validateConfig,
  academicYearStart,
  cohortYearIndex,
} = require('../planningConfig');

test('planningConfig: cohortYearIndex and academicYearStart match §5.5 & §10', () => {
  assert.equal(academicYearStart('AY 2027-28'), 2027);
  assert.equal(academicYearStart('2027-28'), 2027);
  assert.equal(cohortYearIndex('UGLE2026', 2027), 2);
  assert.equal(cohortYearIndex('UGLE2027/BDES2027', 2027), 1);
  assert.equal(cohortYearIndex('PGB2026', 2027), 2);
  assert.equal(cohortYearIndex('NO_YEAR_BATCH', 2027), null);
});

test('planningConfig: validateConfig allows DEFAULT_CONFIG and custom valid config', () => {
  assert.doesNotThrow(() => validateConfig(DEFAULT_CONFIG));

  const validCustom = {
    ...DEFAULT_CONFIG,
    single_section_suffix: 'A',
    demand_years: [1, 2, 3, 4],
  };
  assert.doesNotThrow(() => validateConfig(validCustom));
});

test('planningConfig: validateConfig rejects invalid values', () => {
  assert.throws(
    () => validateConfig({ single_section_suffix: 'INVALID' }),
    err => err.code === 'CONFIG_INVALID'
  );

  assert.throws(
    () => validateConfig({ demand_years: ['not-a-number'] }),
    err => err.code === 'CONFIG_INVALID'
  );

  assert.throws(
    () => validateConfig({ demand_programs_regex: '[' }), // invalid regex
    err => err.code === 'CONFIG_INVALID'
  );
});
