// server/service/planning/reports/__tests__/goldenParity.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  compareScalar,
  compareRows,
  compareDistribution,
  buildParitySummary,
  loadFixture,
} = require('../goldenParity');

test('goldenParity unit tests', async (t) => {
  await t.test('compareScalar returns passed when values match', () => {
    const res = compareScalar(1799, 1799, 'section_rows');
    assert.equal(res.passed, true);
    assert.equal(res.name, 'section_rows');
    assert.equal(res.actual, 1799);
    assert.equal(res.expected, 1799);
    assert.equal(res.diff, undefined);
  });

  await t.test('compareScalar returns diff message when values differ', () => {
    const res = compareScalar(1700, 1799, 'section_rows');
    assert.equal(res.passed, false);
    assert.equal(res.name, 'section_rows');
    assert.equal(res.diff, 'section_rows: expected 1799, actual 1700');
  });

  await t.test('compareRows identifies matching and non-matching metric keys', () => {
    const actual = [
      { department: 'Economics', sections: 121, credits: 371 },
      { department: 'DAP', sections: 200, credits: 523 }, // 200 vs 209
    ];
    const expected = [
      { department: 'Economics', sections: 121, credits: 371 },
      { department: 'DAP', sections: 209, credits: 523 },
    ];

    const res = compareRows(actual, expected, 'department', ['sections', 'credits']);
    assert.equal(res.passed, false);
    assert.equal(res.differences.length, 1);
    assert.match(res.differences[0], /DAP sections expected 209, actual 200/);

    const econChecks = res.checks.filter(c => c.name.startsWith('Economics'));
    assert.equal(econChecks.length, 2);
    assert.equal(econChecks.every(c => c.passed), true);
  });

  await t.test('compareDistribution checks bucket alignment correctly', () => {
    const actualDist = { '40': 1358, '30': 110, '25': 84 };
    const expectedDist = { '40': 1358, '30': 110, '25': 84 };

    const res = compareDistribution(actualDist, expectedDist, 'Capacity');
    assert.equal(res.passed, true);
    assert.equal(res.differences.length, 0);

    const failDist = compareDistribution({ '40': 1350 }, { '40': 1358 }, 'Capacity');
    assert.equal(failDist.passed, false);
    assert.equal(failDist.differences.length, 1);
    assert.match(failDist.differences[0], /Capacity bucket \[40\] expected 1358, actual 1350/);
  });

  await t.test('buildParitySummary produces descriptive summaries', () => {
    const passResult = {
      passed: true,
      checks: [{ passed: true }, { passed: true }],
      differences: [],
    };
    assert.match(buildParitySummary(passResult), /ALL PARITY CHECKS PASSED/);

    const failResult = {
      passed: false,
      checks: [{ passed: true }, { passed: false }],
      differences: ['Economics credits expected 371, actual 365'],
    };
    const summary = buildParitySummary(failResult);
    assert.match(summary, /PARITY DEFICIT/);
    assert.match(summary, /Economics credits expected 371, actual 365/);
  });

  await t.test('loadFixture returns default fixture when none passed', () => {
    const fixture = loadFixture();
    assert.ok(fixture);
    assert.equal(fixture.section_rows, 1799);
    assert.equal(fixture.unique_courses, 909);
    assert.equal(fixture.total_credits, 4537);
  });
});
