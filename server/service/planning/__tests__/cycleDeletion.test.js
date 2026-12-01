'use strict';
// Rules for deleting a planning cycle (a "plan"). Deleting cascades to its allocation, offerings, sections and stage
// state, so only an untouched-by-others DRAFT is allowed, and anything that points at it must be reported, not crash.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { cycleDeleteBlockers } = require('../cycleDeletion');

const cycle = (over = {}) => ({ id: 24, academic_year: '2026-27', status: 'DRAFT', is_baseline: false, ...over });
const none = { dependentCycleIds: [], portalLinks: 0 };

describe('cycleDeleteBlockers', () => {
  it('allows a plain DRAFT cycle', () => {
    assert.deepEqual(cycleDeleteBlockers(cycle(), none), []);
  });

  it('blocks any status other than DRAFT', () => {
    for (const status of ['DEMAND_READY', 'SECTIONED', 'FACULTY_ENTRY', 'UNDER_REVIEW', 'LOCKED']) {
      const out = cycleDeleteBlockers(cycle({ status }), none);
      assert.equal(out.length, 1);
      assert.equal(out[0].code, 'INVALID_STATUS');
    }
  });

  it('blocks the baseline cycle', () => {
    const out = cycleDeleteBlockers(cycle({ is_baseline: true }), none);
    assert.ok(out.some(b => b.code === 'BASELINE_CYCLE'));
  });

  it('blocks when another plan uses it as its prior cycle and names that plan', () => {
    const out = cycleDeleteBlockers(cycle(), { dependentCycleIds: [25], portalLinks: 0 });
    assert.equal(out.length, 1);
    assert.equal(out[0].code, 'USED_AS_PRIOR_CYCLE');
    assert.match(out[0].message, /25/);
  });

  it('blocks when the elective portal is linked to it', () => {
    const out = cycleDeleteBlockers(cycle(), { dependentCycleIds: [], portalLinks: 2 });
    assert.equal(out.length, 1);
    assert.equal(out[0].code, 'ELECTIVE_PORTAL_LINKED');
  });

  it('reports every blocker at once', () => {
    const out = cycleDeleteBlockers(cycle({ status: 'LOCKED', is_baseline: true }), { dependentCycleIds: [9], portalLinks: 1 });
    assert.deepEqual(out.map(b => b.code).sort(), ['BASELINE_CYCLE', 'ELECTIVE_PORTAL_LINKED', 'INVALID_STATUS', 'USED_AS_PRIOR_CYCLE']);
  });
});
