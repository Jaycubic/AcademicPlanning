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

test('ownershipResolver: resolves when Annexure department matches School (Computer and Data Sciences)', () => {
  const { buildEnhancedLookups } = require('../../ownership/entityResolver');
  const lookups = buildEnhancedLookups({
    schools: [
      { id: 1, description: 'School of Computer and Data Sciences', code: 'SCDS' },
    ],
    departments: [
      { id: 10, description: 'Data Science', school_id: 1 },
    ],
    areas: [
      { id: 100, name: 'Machine Learning', department_id: 10 },
    ],
  });

  const annexure = {
    department: 'Computer and Data Sciences', // School name in department field
    area: 'Data Science',
  };

  const owner = resolveOfferingOwner({ annexure, lookups });
  assert.equal(owner.unresolved, false);
  assert.equal(owner.schoolId, 1);
  assert.equal(owner.departmentId, 10);
  assert.equal(owner.source, 'ANNEXURE');
});

test('ownershipResolver: resolves via Faculty bridge when area has null department_id', () => {
  const { buildEnhancedLookups } = require('../../ownership/entityResolver');
  const lookups = buildEnhancedLookups({
    schools: [
      { id: 1, description: 'School of Engineering' },
    ],
    departments: [
      { id: 20, description: 'Computer Science and Engineering', school_id: 1 },
    ],
    areas: [
      { id: 200, name: 'Robotics and Automation', department_id: null }, // Null department_id in area master
    ],
    faculty: [
      { id: 5, area_id: 200, department_id: 20, school_id: 1 },
    ],
  });

  const annexure = {
    department: 'Engineering',
    area: 'Robotics and Automation',
  };

  const owner = resolveOfferingOwner({ annexure, lookups });
  assert.equal(owner.unresolved, false);
  assert.equal(owner.departmentId, 20);
  assert.equal(owner.schoolId, 1);
});
