// server/service/planning/__tests__/ownerResolver.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveOwner } = require('../ownerResolver');

const lookups = {
  deptByName: new Map([
    ['computer science and engineering', { id: 10, school_id: 100, description: 'Computer Science and Engineering' }],
  ]),
  schoolById: new Map([
    [100, { id: 100, description: 'School of Technology' }],
  ]),
  schoolByName: new Map([
    ['school of technology', { id: 100, description: 'School of Technology' }],
  ]),
  areaByName: new Map([
    ['computer science', { id: 50, department_id: 10, name: 'Computer Science' }],
  ]),
};

test('ownerResolver: priority 1 - OWNER_TABLE wins', () => {
  const ownersMap = new Map([
    ['CS101', { area: 'Computer Science', department: 'Computer Science and Engineering', school: 'School of Technology', department_id: 10, school_id: 100 }],
  ]);
  const priorMap = new Map([
    ['CS101', { area: 'Old Area', department: 'Old Dept', school: 'Old School', department_id: 99, school_id: 999 }],
  ]);

  const res = resolveOwner({
    courseCode: 'CS101',
    ownersMap,
    priorOfferingsMap: priorMap,
    lookups,
  });

  assert.equal(res.source, 'OWNER_TABLE');
  assert.equal(res.department_id, 10);
  assert.equal(res.school_id, 100);
  assert.equal(res.unresolved, false);
});

test('ownerResolver: priority 2 - PRIOR_PLAN when not in owner table', () => {
  const priorMap = new Map([
    ['CS102', { area: 'Prior Area', department: 'Computer Science and Engineering', school: 'School of Technology', department_id: 10, school_id: 100 }],
  ]);

  const res = resolveOwner({
    courseCode: 'CS102',
    ownersMap: new Map(),
    priorOfferingsMap: priorMap,
    lookups,
  });

  assert.equal(res.source, 'PRIOR_PLAN');
  assert.equal(res.area, 'Prior Area');
  assert.equal(res.department_id, 10);
});

test('ownerResolver: priority 3 - ANNEXURE hint lookup', () => {
  const res = resolveOwner({
    courseCode: 'CS103',
    ownersMap: new Map(),
    priorOfferingsMap: new Map(),
    annexureHint: {
      department: 'Computer Science and Engineering',
      area: 'Computer Science',
    },
    lookups,
  });

  assert.equal(res.source, 'ANNEXURE');
  assert.equal(res.department_id, 10);
  assert.equal(res.school_id, 100);
  assert.equal(res.school, 'School of Technology');
  assert.equal(res.unresolved, false);
});

test('ownerResolver: priority 4 - UNRESOLVED when no sources match', () => {
  const res = resolveOwner({
    courseCode: 'UNKNOWN999',
    ownersMap: new Map(),
    priorOfferingsMap: new Map(),
    annexureHint: null,
    lookups,
  });

  assert.equal(res.source, 'UNRESOLVED');
  assert.equal(res.unresolved, true);
  assert.equal(res.department_id, null);
});

test('ownerResolver: priority 3 - Annexure hint resolves when department is School (Computer and Data Sciences)', () => {
  const { buildEnhancedLookups } = require('../ownership/entityResolver');
  const enhancedLookups = buildEnhancedLookups({
    schools: [
      { id: 200, description: 'School of Computer and Data Sciences', code: 'SCDS' },
    ],
    departments: [
      { id: 20, description: 'Data Science', school_id: 200 },
    ],
    areas: [
      { id: 60, name: 'Data Analytics', department_id: 20 },
    ],
  });

  const res = resolveOwner({
    courseCode: 'DS101',
    ownersMap: new Map(),
    priorOfferingsMap: new Map(),
    annexureHint: {
      department: 'Computer and Data Sciences', // School name in department hint
      area: 'Data Science',
    },
    lookups: enhancedLookups,
  });

  assert.equal(res.source, 'ANNEXURE');
  assert.equal(res.school_id, 200);
  assert.equal(res.department_id, 20);
  assert.equal(res.unresolved, false);
});
