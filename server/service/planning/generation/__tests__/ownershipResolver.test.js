// server/service/planning/generation/__tests__/ownershipResolver.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildOwnerSnapshot,
  resolveOfferingOwner,
  resolveOwnerForCourseCode,
} = require('../ownershipResolver');

test('ownershipResolver: buildOwnerSnapshot normalizes fields', () => {
  const snapshot = buildOwnerSnapshot({
    area: 'Computer Science',
    department: 'CS',
    school: 'SOST',
    department_id: 10,
    school_id: 2,
    area_id: 5,
    source: 'MANUAL',
    method: 'MANUAL',
  });

  assert.equal(snapshot.area, 'Computer Science');
  assert.equal(snapshot.department, 'CS');
  assert.equal(snapshot.school, 'SOST');
  assert.equal(snapshot.departmentId, 10);
  assert.equal(snapshot.schoolId, 2);
  assert.equal(snapshot.areaId, 5);
  assert.equal(snapshot.source, 'MANUAL');
  assert.equal(snapshot.unresolved, false);
});

test('ownershipResolver: priority 1 - MANUAL course owner override wins', () => {
  const manualOwner = {
    course_code: 'CS101',
    area: 'CompSci',
    department: 'CS Dept',
    school: 'SOST',
    department_id: 10,
    school_id: 2,
    source: 'MANUAL',
  };
  const annexure = { department: 'Physics', area: 'Science', department_id: 20 };
  const priorOwner = { department: 'Math', department_id: 30 };

  const owner = resolveOfferingOwner({ annexure, manualOwner, priorOwner });
  assert.equal(owner.department, 'CS Dept');
  assert.equal(owner.departmentId, 10);
  assert.equal(owner.source, 'MANUAL');
  assert.equal(owner.unresolved, false);
});

test('ownershipResolver: priority 2 - Annexure wins when manual owner is absent or XLSX', () => {
  const xlsxOwner = { course_code: 'CS101', department: 'Old Excel Dept', source: 'XLSX' };
  const annexure = { department: 'Physics', area: 'Physical Sciences', department_id: 20, school_id: 3 };
  const priorOwner = { department: 'Math', department_id: 30 };

  const owner = resolveOfferingOwner({ annexure, manualOwner: xlsxOwner, priorOwner });
  assert.equal(owner.department, 'Physics');
  assert.equal(owner.departmentId, 20);
  assert.equal(owner.source, 'ANNEXURE');
  assert.equal(owner.unresolved, false);
});

test('ownershipResolver: priority 3 - Prior plan owner wins when course has no Annexure owner', () => {
  const priorOwner = { department: 'Chemistry', department_id: 40, school_id: 3, area: 'Chemistry' };

  const owner = resolveOfferingOwner({ annexure: null, manualOwner: null, priorOwner });
  assert.equal(owner.department, 'Chemistry');
  assert.equal(owner.departmentId, 40);
  assert.equal(owner.source, 'PRIOR_PLAN');
  assert.equal(owner.unresolved, false);
});

test('ownershipResolver: priority 4 - Unresolved fallback when no sources provide owner', () => {
  const owner = resolveOfferingOwner({ annexure: null, manualOwner: null, priorOwner: null });
  assert.equal(owner.departmentId, null);
  assert.equal(owner.source, 'UNRESOLVED');
  assert.equal(owner.unresolved, true);
});
