// server/service/planning/__tests__/feedbackIndex.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { termSortKey, courseCodeFromOffering } = require('../feedbackIndex');

test('feedbackIndex: termSortKey preserves chronological order (§6 spec)', () => {
  const k1 = termSortKey('2024-25 Term 1');
  const k2 = termSortKey('2024-25 Term 2');
  const k3 = termSortKey('2025-26 Term 1');

  assert.ok(k1 < k2, `Expected ${k1} < ${k2}`);
  assert.ok(k2 < k3, `Expected ${k2} < ${k3}`);

  assert.equal(termSortKey('2024-25 Term 1'), 20241);
  assert.equal(termSortKey('2024-25 Term 2'), 20242);
  assert.equal(termSortKey('2025-26 Term 1'), 20251);

  // Semesters
  assert.equal(termSortKey('2023-24 Sem 1'), 20231);
  assert.equal(termSortKey('2023-24 Semester-2'), 20232);

  // Year only
  assert.equal(termSortKey('2025'), 20250);

  // Invalid / empty
  assert.equal(termSortKey(null), 0);
  assert.equal(termSortKey(''), 0);
  assert.equal(termSortKey('Summer Term'), 0);
});

test('feedbackIndex: courseCodeFromOffering extracts uppercase code without space', () => {
  assert.equal(courseCodeFromOffering('FIN101 Introduction to Finance'), 'FIN101');
  assert.equal(courseCodeFromOffering('MATH 202 Linear Algebra'), 'MATH202');
  assert.equal(courseCodeFromOffering('CS 101 - Programming in Python'), 'CS101');
  assert.equal(courseCodeFromOffering('MKTG301 Consumer Behaviour'), 'MKTG301');
  assert.equal(courseCodeFromOffering('ECON 201 Intermediate Microeconomics'), 'ECON201');

  // No course code match
  assert.equal(courseCodeFromOffering('Independent Study'), null);
  assert.equal(courseCodeFromOffering(''), null);
  assert.equal(courseCodeFromOffering(null), null);
});
