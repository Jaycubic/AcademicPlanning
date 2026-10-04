// server/service/planning/__tests__/sectionLetters.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { lettersFor, mergeLetters } = require('../sectionLetters');
const fixture = require('../__fixtures__/section_id_vectors.json');

test('lettersFor: matches §5.2 specification and fixtures', () => {
  for (const [index, expected] of fixture.letters) {
    assert.equal(lettersFor(index), expected, `Failed for index ${index}`);
  }
});

test('mergeLetters: matches §5.2 specification and fixtures', () => {
  for (const [arr, expected] of fixture.merge) {
    assert.equal(mergeLetters(arr), expected, `Failed for array ${JSON.stringify(arr)}`);
  }
});
