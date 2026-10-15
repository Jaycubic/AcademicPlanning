// server/service/planning/crosslist/__tests__/ruleParser.test.js
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCourseCode, parseConflictCodes } = require('../ruleParser');

describe('Crosslist - ruleParser', () => {
  it('normalizes single course code, trims, upper-cases', () => {
    assert.equal(normalizeCourseCode(' cs101 '), 'CS101');
    assert.equal(normalizeCourseCode('mat-202'), 'MAT-202');
  });

  it('corrects known S0CY281 typo to SOCY281', () => {
    assert.equal(normalizeCourseCode('S0CY281'), 'SOCY281');
    assert.equal(normalizeCourseCode(' s0cy281 '), 'SOCY281');
  });

  it('splits on comma, slash, and semicolon', () => {
    const input = 'ECO101, ECO102 / ECO103; ECO104';
    const parsed = parseConflictCodes(input);
    assert.deepEqual(parsed, ['ECO101', 'ECO102', 'ECO103', 'ECO104']);
  });

  it('deduplicates codes and sorts alphabetically', () => {
    const input = 'PHY101, CHE101, PHY101 / CHE101; PHY101';
    const parsed = parseConflictCodes(input);
    assert.deepEqual(parsed, ['CHE101', 'PHY101']);
  });

  it('handles array input and empty/null/undefined gracefully', () => {
    assert.deepEqual(parseConflictCodes(null), []);
    assert.deepEqual(parseConflictCodes(undefined), []);
    assert.deepEqual(parseConflictCodes(''), []);
    assert.deepEqual(parseConflictCodes(['BIO101, BIO102', 'BIO103 / BIO101']), ['BIO101', 'BIO102', 'BIO103']);
  });

  it('fixes typo within conflict codes list', () => {
    const parsed = parseConflictCodes('SOCY101, S0CY281 / ANT101');
    assert.deepEqual(parsed, ['ANT101', 'SOCY101', 'SOCY281']);
  });
});
