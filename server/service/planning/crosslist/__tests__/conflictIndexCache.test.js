'use strict';
// The per-student conflict map is memoised by (batch, major, secondary major, minor).
// Business rule: the cached result MUST be identical to recomputing it from scratch.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildIndex } = require('../conflictIndex');

function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const MAJORS = ['Computer Science', 'Economics', 'Undeclared Major', 'Psychology', null, ''];
const MINORS = ['Finance', 'Undeclared Minor', null, 'Design'];
const BATCHES = ['UG2024', 'ug2024 ', 'UG2025', 'EXEC2025'];
const toObj = (m) => Object.fromEntries([...m.entries()].sort().map(([k, v]) => [k, [...v].sort()]));

describe('conflictIndex.buildStudentConflictMap memoisation', () => {
  const r = lcg(7);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const rules = Array.from({ length: 300 }, (_, i) => ({
    id: i, batch: pick(BATCHES), major: pick(MAJORS), minor: pick(MINORS),
    course_code: `C${Math.floor(r() * 60)}`, conflict_codes: [`C${Math.floor(r() * 60)}`, `C${Math.floor(r() * 60)}`],
    status: r() < 0.9 ? 'ACTIVE' : 'INACTIVE',
  }));
  const index = buildIndex(rules);

  it('exposes the reference (uncached) implementation', () => {
    assert.equal(typeof index.buildStudentConflictMapUncached, 'function');
  });

  it('cached result equals the uncached result for 2,000 random students', () => {
    for (let i = 0; i < 2000; i++) {
      const student = { student_id: `S${i}`, batch: pick(BATCHES), major: pick(MAJORS), secondaryMajor: pick(MAJORS), minor: pick(MINORS) };
      assert.deepEqual(toObj(index.buildStudentConflictMap(student)), toObj(index.buildStudentConflictMapUncached(student)), JSON.stringify(student));
    }
  });

  it('supports the snake_case secondary_major alias exactly like the reference', () => {
    const s = { batch: 'UG2024', major: 'Computer Science', secondary_major: 'Economics', minor: null };
    assert.deepEqual(toObj(index.buildStudentConflictMap(s)), toObj(index.buildStudentConflictMapUncached(s)));
  });

  it('students with the same scope share one computed map; different scope does not', () => {
    const a = { student_id: 'A', batch: 'UG2024', major: 'Economics', minor: 'Finance' };
    const b = { student_id: 'B', batch: 'UG2024', major: 'Economics', minor: 'Finance' };
    const c = { student_id: 'C', batch: 'UG2024', major: 'Psychology', minor: 'Finance' };
    assert.equal(index.buildStudentConflictMap(a), index.buildStudentConflictMap(b));
    assert.notEqual(index.buildStudentConflictMap(a), index.buildStudentConflictMap(c));
  });

  it('missing student / batch behaves like the reference (empty map)', () => {
    assert.equal(index.buildStudentConflictMap(undefined).size, index.buildStudentConflictMapUncached(undefined).size);
    assert.equal(index.buildStudentConflictMap({}).size, 0);
  });
});
