'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  calculatePlanningHeadcount,
  calculateSectionSizes,
} = require('../sizingPreview');

test('capacity planning demand includes allocated students and elective tags', () => {
  const demand = calculatePlanningHeadcount(24, 16);

  assert.equal(demand, 40);
  assert.equal(calculateSectionSizes(demand, 20, 0.75).sections, 2);
});

test('capacity planning demand treats missing or invalid counts as zero', () => {
  assert.equal(calculatePlanningHeadcount(12, null), 12);
  assert.equal(calculatePlanningHeadcount(undefined, 9), 9);
  assert.equal(calculatePlanningHeadcount(Number.NaN, Number.NaN), 0);
});
