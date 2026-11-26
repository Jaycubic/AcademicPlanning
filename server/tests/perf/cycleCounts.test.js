'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { combineCycleCounts } = require('../../service/planning/cycleCounts');

// Raw data as it sits in the tables.
const offerings = [{ cycle_id: 1 }, { cycle_id: 1 }, { cycle_id: 2 }];
const sections = [{ cycle_id: 2 }, { cycle_id: 2 }, { cycle_id: 2 }];
const submissions = [
  { cycle_id: 1, status: 'SUBMITTED' }, { cycle_id: 1, status: 'DRAFT' }, { cycle_id: 1, status: 'APPROVED' },
  { cycle_id: 2, status: 'DRAFT' }, { cycle_id: 3, status: null },
];

// Oracle: what listCycles computed per cycle with count() / findAll().
function legacy(id) {
  const subs = submissions.filter((s) => s.cycle_id === id);
  return {
    offerings: offerings.filter((o) => o.cycle_id === id).length,
    sections: sections.filter((s) => s.cycle_id === id).length,
    departments_total: subs.length,
    departments_submitted: subs.filter((s) => s.status === 'SUBMITTED' || s.status === 'APPROVED').length,
  };
}

// What the grouped SQL returns (counts arrive as strings from Postgres COUNT()).
const groupedOfferings = [{ cycle_id: 1, n: '2' }, { cycle_id: 2, n: '1' }];
const groupedSections = [{ cycle_id: 2, n: '3' }];
const groupedSubmissions = [
  { cycle_id: 1, status: 'SUBMITTED', n: '1' }, { cycle_id: 1, status: 'DRAFT', n: '1' }, { cycle_id: 1, status: 'APPROVED', n: '1' },
  { cycle_id: 2, status: 'DRAFT', n: '1' }, { cycle_id: 3, status: null, n: '1' },
];

test('grouped counts equal the per-cycle counts for every cycle (including empty ones)', () => {
  const ids = [1, 2, 3, 4];
  const got = combineCycleCounts(ids, groupedOfferings, groupedSections, groupedSubmissions);
  for (const id of ids) assert.deepEqual(got.get(id), legacy(id), `cycle ${id}`);
});

test('counts are numbers, not strings', () => {
  const c = combineCycleCounts([1], groupedOfferings, groupedSections, groupedSubmissions).get(1);
  for (const v of Object.values(c)) assert.equal(typeof v, 'number');
});
