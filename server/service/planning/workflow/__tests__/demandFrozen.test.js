'use strict';
// Sectioning, faculty and final may only change plan offerings once demand is frozen. Demand is frozen when
// Student Electives is COMPLETED (completing it freezes demand). Cycles that finished the retired Capacity stage
// before this change keep working: a COMPLETED legacy CAPACITY row also counts.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { isDemandFrozen } = require('../stageGuard');

const rows = (...pairs) => pairs.map(([stage_key, status]) => ({ stage_key, status }));

describe('isDemandFrozen', () => {
  it('is true once Student Electives is COMPLETED', () => {
    assert.equal(isDemandFrozen(rows(['ELECTIVES', 'COMPLETED'])), true);
  });
  it('is false while Student Electives is still open', () => {
    assert.equal(isDemandFrozen(rows(['ELECTIVES', 'IN_PROGRESS'])), false);
    assert.equal(isDemandFrozen(rows(['ELECTIVES', 'REOPENED'])), false);
    assert.equal(isDemandFrozen(rows(['ELECTIVES', 'NOT_STARTED'])), false);
    assert.equal(isDemandFrozen([]), false);
  });
  it('honours a legacy COMPLETED Capacity stage from before the change', () => {
    assert.equal(isDemandFrozen(rows(['ELECTIVES', 'IN_PROGRESS'], ['CAPACITY', 'COMPLETED'])), true);
  });
  it('a reopened Student Electives un-freezes even if a legacy Capacity row says COMPLETED... only when Electives is reopened after Capacity', () => {
    // Electives reopened explicitly wins: the user is changing demand again.
    assert.equal(isDemandFrozen(rows(['ELECTIVES', 'REOPENED'], ['CAPACITY', 'COMPLETED'])), false);
  });
});
