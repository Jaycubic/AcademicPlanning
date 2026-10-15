// server/service/planning/allocation/__tests__/negativeEnforcer.test.js
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { resolveStudentConflicts } = require('../negativeEnforcer');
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

  const student = {
    student_id: 'STU001',
    batch: 'UG2024',
    major: 'Computer Science',
    secondaryMajor: null,
    minor: null,
  };

  it('Core vs Core: both rows stay ALLOCATED (Rule R1) with conflict_with set', () => {
    const rows = [
      { id: 1, course_code: 'CS101', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
      { id: 2, course_code: 'CS102', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
    ];

    const result = resolveStudentConflicts(student, rows, new Set(), conflictIndex);

    assert.equal(result[0].status, 'ALLOCATED');
    assert.deepEqual(result[0].conflict_with, ['CS102']);
    assert.equal(result[0].conflict_ack, false);

    assert.equal(result[1].status, 'ALLOCATED');
    assert.deepEqual(result[1].conflict_with, ['CS101']);
    assert.equal(result[1].conflict_ack, false);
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

  it('History check: previously completed course blocks elective, flags core', () => {
    // Student already completed CS102 in a previous semester
    const pastCompleted = new Set(['CS102']);

    const electiveRow = [
      { id: 3, course_code: 'CS101', alloc_class: 'ELECTIVE', status: 'ELIGIBLE', locked: false, conflict_with: [] },
    ];

    const resElective = resolveStudentConflicts(student, electiveRow, pastCompleted, conflictIndex);
    assert.equal(resElective[0].status, 'BLOCKED_NEGATIVE');
    assert.deepEqual(resElective[0].conflict_with, ['CS102']);
    assert.match(resElective[0].status_reason, /previously completed course CS102/);

    const coreRow = [
      { id: 4, course_code: 'CS101', alloc_class: 'CORE', status: 'ALLOCATED', locked: false, conflict_with: [] },
    ];

    const resCore = resolveStudentConflicts(student, coreRow, pastCompleted, conflictIndex);
    // Core is NEVER blocked, only flagged
    assert.equal(resCore[0].status, 'ALLOCATED');
    assert.deepEqual(resCore[0].conflict_with, ['CS102']);
  });

  it('Locked row is UNTOUCHED by enforcer (Rule R3)', () => {
    const rows = [
      { id: 1, course_code: 'CS101', alloc_class: 'CORE', status: 'ALLOCATED', locked: true, conflict_with: ['PREVIOUS'] },
      { id: 2, course_code: 'CS102', alloc_class: 'ELECTIVE', status: 'FORCED', locked: true, conflict_with: [] },
    ];

    const result = resolveStudentConflicts(student, rows, new Set(), conflictIndex);

    // Both rows were locked, so status and conflict_with should not be overwritten
    assert.equal(result[0].status, 'ALLOCATED');
    assert.deepEqual(result[0].conflict_with, ['PREVIOUS']);

    assert.equal(result[1].status, 'FORCED');
    assert.deepEqual(result[1].conflict_with, []);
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
