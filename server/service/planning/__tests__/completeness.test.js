// server/service/planning/__tests__/completeness.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateCompleteness } = require('../completeness');

test('completeness: computes metrics correctly across 4 section fixture', () => {
  // Fixture with 4 sections:
  // 1. Assigned (clean): primary assigned, credits match course credits
  // 2. TBD: primary is_tbd = true
  // 3. Missing: no primary faculty assigned
  // 4. Mismatch (V005): primary assigned, but PF (2) + SF (0) != Course Credits (3)
  const fixture = [
    {
      id: 1,
      credits: 3,
      primary: { faculty_id: 101, name: 'Dr. Alice', is_tbd: false, credits: 3 },
      secondary: null,
      remark: 'Morning slot',
    },
    {
      id: 2,
      credits: 3,
      primary: { faculty_id: null, name: 'TBD', is_tbd: true, credits: 3 },
      secondary: null,
      remark: null,
    },
    {
      id: 3,
      credits: 3,
      primary: null,
      secondary: null,
      remark: null,
    },
    {
      id: 4,
      credits: 3,
      primary: { faculty_id: 102, name: 'Dr. Bob', is_tbd: false, credits: 2 },
      secondary: null, // missing 1 credit!
      remark: 'Tuesday only',
    },
  ];

  const result = calculateCompleteness(fixture);

  assert.equal(result.sections, 4, 'Total sections');
  assert.equal(result.with_pf, 2, 'Sections with real PF (Alice and Bob)');
  assert.equal(result.tbd_pf, 1, 'Sections with TBD PF');
  assert.equal(result.missing_pf, 1, 'Sections with missing PF');
  assert.equal(result.credit_mismatch, 1, 'Credit mismatch sections (Bob has 2 of 3)');
  assert.equal(result.with_remark, 2, 'Sections with remarks');
  assert.equal(result.pct, 50, 'Percentage is 2/4 = 50%');
});

test('completeness: empty section list returns 0 counts and 0%', () => {
  const result = calculateCompleteness([]);
  assert.deepEqual(result, {
    sections: 0,
    with_pf: 0,
    tbd_pf: 0,
    missing_pf: 0,
    credit_mismatch: 0,
    with_remark: 0,
    pct: 0,
  });
});

test('completeness: 100% assigned with secondary faculty credits', () => {
  const fixture = [
    {
      id: 1,
      credits: 4,
      pf: { faculty_id: 101, is_tbd: false, credits: 2.5 },
      sf: { faculty_id: 102, is_tbd: false, credits: 1.5 },
      remark: 'Co-taught',
    },
  ];

  const result = calculateCompleteness(fixture);
  assert.equal(result.sections, 1);
  assert.equal(result.with_pf, 1);
  assert.equal(result.tbd_pf, 0);
  assert.equal(result.missing_pf, 0);
  assert.equal(result.credit_mismatch, 0);
  assert.equal(result.with_remark, 1);
  assert.equal(result.pct, 100);
});
