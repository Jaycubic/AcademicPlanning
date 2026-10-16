'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSportsTerm } = require('./sportsTerm');

test('parses numeric and labeled positive terms', () => {
  assert.equal(parseSportsTerm('1'), 1);
  assert.equal(parseSportsTerm('Term-2'), 2);
  assert.equal(parseSportsTerm('term 3'), 3);
  assert.equal(parseSportsTerm('2.0'), 2);
});

test('rejects missing, non-numeric, and non-positive terms', () => {
  assert.equal(parseSportsTerm(''), null);
  assert.equal(parseSportsTerm(null), null);
  assert.equal(parseSportsTerm('Fall'), null);
  assert.equal(parseSportsTerm('0'), null);
  assert.equal(parseSportsTerm('-1'), null);
  assert.equal(parseSportsTerm('2.5'), null);
});
