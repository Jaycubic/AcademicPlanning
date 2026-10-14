// server/service/planning/ownership/__tests__/nameNorm.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normName, canonicalNorm } = require('../nameNorm');

test('nameNorm normalises organization names correctly', async (t) => {
  await t.test('handles lowercase and trim', () => {
    assert.equal(normName('   Computer Science   '), 'computer science');
    assert.equal(normName('MATHEMATICS'), 'mathematics');
  });

  await t.test('replaces & with and', () => {
    assert.equal(normName('Humanities & Languages'), 'humanities and languages');
    assert.equal(normName('Science & Tech & Math'), 'science and tech and math');
  });

  await t.test('removes punctuation and special characters', () => {
    assert.equal(normName('Dept. of CS, Engg. (AI/ML)!'), 'dept of cs engg ai ml');
    assert.equal(normName('School-of_Engineering'), 'school of engineering');
  });

  await t.test('collapses multiple whitespace characters into single space', () => {
    assert.equal(normName('Computer    Science   and   Engineering'), 'computer science and engineering');
  });

  await t.test('handles null, undefined and empty values', () => {
    assert.equal(normName(null), '');
    assert.equal(normName(undefined), '');
    assert.equal(normName(''), '');
    assert.equal(normName('   '), '');
  });
});

test('canonicalNorm matches across organizational affixes and synonyms', async (t) => {
  await t.test('strips leading school of / department of prefixes', () => {
    assert.equal(canonicalNorm('School of Computer and Data Sciences'), 'computer and data science');
    assert.equal(canonicalNorm('Department of Computer and Data Sciences'), 'computer and data science');
    assert.equal(canonicalNorm('Computer and Data Sciences'), 'computer and data science');
  });

  await t.test('handles Computing vs Computer synonym equivalence', () => {
    assert.equal(canonicalNorm('School of Computing and Data Sciences'), 'computer and data science');
    assert.equal(canonicalNorm('Computing and Data Sciences'), 'computer and data science');
    assert.equal(canonicalNorm('Computer & Data Sciences'), 'computer and data science');
  });

  await t.test('strips trailing unit suffixes', () => {
    assert.equal(canonicalNorm('Computer Science Department'), 'computer science');
    assert.equal(canonicalNorm('Management School'), 'management');
  });

  await t.test('normalizes academic discipline variations', () => {
    assert.equal(canonicalNorm('Mathematical Sciences'), 'mathematics');
    assert.equal(canonicalNorm('Dept of Maths'), 'mathematics');
    assert.equal(canonicalNorm('Computer Science & Engg'), 'computer science and engineering');
  });
});
