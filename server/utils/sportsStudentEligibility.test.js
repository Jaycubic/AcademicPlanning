'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getDisqualifiedStudentKeys,
  normalizeStudentNumber,
  studentNumberKey,
} = require('./sportsStudentEligibility');

test('normalizes student IDs without losing leading-zero equivalence', () => {
  assert.equal(normalizeStudentNumber(' 000123 '), '123');
  assert.equal(normalizeStudentNumber('12A3'), null);
  assert.equal(studentNumberKey('12A3'), 'invalid:12A3');
});

test('excludes missing students and LOA or study-abroad statuses', () => {
  const excluded = getDisqualifiedStudentKeys(
    ['101', '202', '303', '404', '505'],
    [
      { StudentCvueNo: 101, StudentStatus: 'ACTIVE' },
      { StudentCvueNo: 202, StudentStatus: 'LOA' },
      { StudentCvueNo: 303, StudentStatus: 'study_abroad' },
      { StudentCvueNo: 404, StudentStatus: '' },
    ]
  );

  assert.deepEqual([...excluded].sort(), ['202', '303', '505']);
});

test('keeps inactive, blank and other statuses', () => {
  const excluded = getDisqualifiedStudentKeys(
    ['1', '2', '3', '4'],
    [
      { StudentCvueNo: 1, StudentStatus: 'INACTIVE' },
      { StudentCvueNo: 2, StudentStatus: '' },
      { StudentCvueNo: 3, StudentStatus: null },
      { StudentCvueNo: 4, StudentStatus: 'WITHDRAWN' },
    ]
  );

  assert.deepEqual([...excluded], []);
});

test('treats malformed sports IDs as missing from Student Tracking', () => {
  const excluded = getDisqualifiedStudentKeys(['not-a-number'], []);
  assert.deepEqual([...excluded], ['invalid:not-a-number']);
});
