// server/service/planning/allocation/__tests__/negativeEnforcer.test.js
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { findConflictingCourses, resolveStudentConflicts } = require('../conflictResolver');
const { buildIndex } = require('../../crosslist/conflictIndex');

describe('Allocation - negativeEnforcer (Fixtures & Scenarios)', () => {
  const activeRules = [
    {
      id: 10,
      batch: 'UG2024',
      major: 'Computer Science',
      minor: null,
      course_code: 'CS101',
      conflict_codes: ['CS102'], // CS101 conflicts with CS102
      status: 'ACTIVE',
    },
    {
      id: 11,
      batch: 'UG2024',
      major: null,
      minor: null,
      course_code: 'ECO101',
      conflict_codes: ['ECO102'], // ECO101 conflicts with ECO102 (batch-wide)
      status: 'ACTIVE',
    },
    {
      id: 12,
      batch: 'UG2024',
      major: null,
      minor: null,
      course_code: 'BIO101',
      conflict_codes: ['BIO102'], // BIO101 conflicts with BIO102 (batch-wide)
      status: 'ACTIVE',
    },
  ];

  const conflictIndex = buildIndex(activeRules);

  it('detects candidate conflicts against allocated and degree-audit courses', () => {
    assert.deepEqual(
      findConflictingCourses(student, 'CS101', [' cs102 '], [], conflictIndex),
      ['CS102']
    );
    assert.deepEqual(
      findConflictingCourses(student, 'CS101', [], new Set(['CS102']), conflictIndex),
      ['CS102']
    );
    assert.deepEqual(
      findConflictingCourses(
        { ...student, major: 'Economics' },
        'CS101',
        ['CS102'],
        [],
        conflictIndex
      ),
      []
    );
  });

  const student = {
    student_id: 'STU001',
    batch: 'UG2024',
    major: 'Computer Science',
    secondaryMajor: null,
    minor: null,
  };

  it('Core vs Core: only the lexically earlier code remains allocated', () => {
    const rows = [
      { id: 1, course_code: 'CS101', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
      { id: 2, course_code: 'CS102', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
    ];

    const result = resolveStudentConflicts(student, rows, new Set(), conflictIndex);

    assert.equal(result[0].status, 'ALLOCATED');
    assert.deepEqual(result[0].conflict_with, ['CS102']);
    assert.equal(result[0].conflict_ack, false);

    assert.equal(result[1].status, 'BLOCKED_NEGATIVE');
    assert.deepEqual(result[1].conflict_with, ['CS101']);
    assert.match(result[1].status_reason, /Blocked by conflicting course CS101/);
  });

  it('Core conflict resolution is independent of allocation row order', () => {
    const rows = [
      { id: 2, course_code: 'CS102', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
      { id: 1, course_code: 'CS101', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
    ];

    const result = resolveStudentConflicts(student, rows, new Set(), conflictIndex);

    assert.equal(result[0].status, 'BLOCKED_NEGATIVE');
    assert.equal(result[1].status, 'ALLOCATED');
  });

  it('Core vs Elective: Core stays ALLOCATED, Elective becomes BLOCKED_NEGATIVE', () => {
    const rows = [
      { id: 1, course_code: 'ECO101', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
      { id: 2, course_code: 'ECO102', alloc_class: 'ELECTIVE', status: 'ELIGIBLE', locked: false, conflict_with: [] },
    ];

    const result = resolveStudentConflicts(student, rows, new Set(), conflictIndex);

    // Core stays allocated
    assert.equal(result[0].status, 'ALLOCATED');
    assert.deepEqual(result[0].conflict_with, ['ECO102']);

    // Elective is blocked
    assert.equal(result[1].status, 'BLOCKED_NEGATIVE');
    assert.deepEqual(result[1].conflict_with, ['ECO101']);
    assert.match(result[1].status_reason, /Blocked by core course ECO101/);
  });

  it('Elective vs Elective: both stay ELIGIBLE with conflict_with flagged', () => {
    const rows = [
      { id: 1, course_code: 'BIO101', alloc_class: 'ELECTIVE', status: 'ELIGIBLE', locked: false, conflict_with: [] },
      { id: 2, course_code: 'BIO102', alloc_class: 'ELECTIVE', status: 'ELIGIBLE', locked: false, conflict_with: [] },
    ];

    const result = resolveStudentConflicts(student, rows, new Set(), conflictIndex);

    assert.equal(result[0].status, 'ELIGIBLE');
    assert.deepEqual(result[0].conflict_with, ['BIO102']);

    assert.equal(result[1].status, 'ELIGIBLE');
    assert.deepEqual(result[1].conflict_with, ['BIO101']);
  });

  it('History check: previously enrolled or completed conflict blocks core and elective', () => {
    const pastCompleted = new Set(['CS102']);

    const electiveRow = [
      { id: 3, course_code: 'CS101', alloc_class: 'ELECTIVE', status: 'ELIGIBLE', locked: false, conflict_with: [] },
    ];

    const resElective = resolveStudentConflicts(student, electiveRow, pastCompleted, conflictIndex);
    assert.equal(resElective[0].status, 'BLOCKED_NEGATIVE');
    assert.deepEqual(resElective[0].conflict_with, ['CS102']);
    assert.match(resElective[0].status_reason, /previously enrolled or completed course CS102/);

    const coreRow = [
      { id: 4, course_code: 'CS101', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
    ];

    const resCore = resolveStudentConflicts(student, coreRow, pastCompleted, conflictIndex);
    assert.equal(resCore[0].status, 'BLOCKED_NEGATIVE');
    assert.deepEqual(resCore[0].conflict_with, ['CS102']);
  });

  it('does not re-allocate a core course blocked by degree-audit history', () => {
    const rows = [
      { id: 1, course_code: 'CS101', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
      { id: 2, course_code: 'CS102', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
    ];

    const result = resolveStudentConflicts(student, rows, new Set(['CS102']), conflictIndex);

    assert.equal(result[0].status, 'BLOCKED_NEGATIVE');
    assert.equal(result[1].status, 'BLOCKED_NEGATIVE');
  });

  it('negative prerequisites override locks when necessary to prevent conflicting allocations', () => {
    const rows = [
      { id: 1, course_code: 'CS101', alloc_class: 'CORE', status: 'ALLOCATED', locked: true, conflict_with: ['PREVIOUS'] },
      { id: 2, course_code: 'CS102', alloc_class: 'ELECTIVE', status: 'FORCED', locked: true, conflict_with: [] },
    ];

    const result = resolveStudentConflicts(student, rows, new Set(), conflictIndex);

    // A locked core is retained, but a conflicting locked elective is blocked.
    assert.equal(result[0].status, 'ALLOCATED');
    assert.deepEqual(result[0].conflict_with, ['PREVIOUS', 'CS102']);

    assert.equal(result[1].status, 'BLOCKED_NEGATIVE');
    assert.deepEqual(result[1].conflict_with, ['CS101']);
    assert.equal(result[1].locked, false);
    assert.equal(result[1].conflict_ack, false);
  });

  it('prevents two locked core courses from both remaining allocated', () => {
    const rows = [
      { id: 1, course_code: 'CS101', alloc_class: 'CORE', status: 'ALLOCATED', locked: true, conflict_with: [] },
      { id: 2, course_code: 'CS102', alloc_class: 'CORE', status: 'ALLOCATED', locked: true, conflict_with: [] },
    ];

    const result = resolveStudentConflicts(student, rows, new Set(), conflictIndex);

    assert.equal(result[0].status, 'ALLOCATED');
    assert.equal(result[1].status, 'BLOCKED_NEGATIVE');
    assert.equal(result[1].locked, false);
  });

  it('does not re-allocate a core course blocked by an earlier pair in a conflict chain', () => {
    const chainIndex = buildIndex([
      { batch: 'UG2024', course_code: 'CS101', conflict_codes: ['CS102'], status: 'ACTIVE' },
      { batch: 'UG2024', course_code: 'CS102', conflict_codes: ['CS103'], status: 'ACTIVE' },
    ]);
    const rows = [
      { id: 1, course_code: 'CS101', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
      { id: 2, course_code: 'CS102', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
      { id: 3, course_code: 'CS103', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
    ];

    const result = resolveStudentConflicts(student, rows, new Set(), chainIndex);

    assert.deepEqual(result.map(row => row.status), [
      'ALLOCATED',
      'BLOCKED_NEGATIVE',
      'BLOCKED_NEGATIVE',
    ]);
  });

  it('Idempotence: running resolution twice yields the identical output', () => {
    const rows = [
      { id: 1, course_code: 'ECO101', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
      { id: 2, course_code: 'ECO102', alloc_class: 'ELECTIVE', status: 'ELIGIBLE', locked: false, conflict_with: [] },
    ];

    const run1 = resolveStudentConflicts(student, rows, new Set(), conflictIndex);
    const run2 = resolveStudentConflicts(student, run1, new Set(), conflictIndex);

    assert.deepEqual(run1, run2);
  });
});
