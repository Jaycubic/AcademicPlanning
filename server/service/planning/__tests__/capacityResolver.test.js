// server/service/planning/__tests__/capacityResolver.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveCapacity } = require('../capacityResolver');

const cycle = { default_capacity: 40 };
const offering = {
  batch: 'UGLE2026',
  course_code: 'CS101',
  area: 'Computer Science',
};

test('capacityResolver: level 1 - sectionOverride wins over everything', () => {
  const policies = [
    { batch: 'UGLE2026', course_code: 'CS101', capacity: 50 },
    { course_code: 'CS101', capacity: 45 },
    { area: 'computer science', capacity: 35 },
  ];
  const res = resolveCapacity({
    cycle,
    policies,
    offering,
    annexureCapacity: 30,
    sectionOverride: 60,
  });
  assert.deepEqual(res, { value: 60, source: 'SECTION' });
});

test('capacityResolver: level 2 - policy (batch + course_code)', () => {
  const policies = [
    { batch: 'UGLE2026', course_code: 'CS101', capacity: 50 },
    { course_code: 'CS101', capacity: 45 },
    { area: 'computer science', capacity: 35 },
  ];
  const res = resolveCapacity({
    cycle,
    policies,
    offering,
    annexureCapacity: 30,
  });
  assert.deepEqual(res, { value: 50, source: 'POLICY_BATCH_COURSE' });
});

test('capacityResolver: level 3 - policy (course_code only)', () => {
  const policies = [
    { course_code: 'CS101', capacity: 45 },
    { area: 'computer science', capacity: 35 },
  ];
  const res = resolveCapacity({
    cycle,
    policies,
    offering,
    annexureCapacity: 30,
  });
  assert.deepEqual(res, { value: 45, source: 'POLICY_COURSE' });
});

test('capacityResolver: level 4 - policy (area only, case-insensitive)', () => {
  const policies = [
    { area: 'COMPUTER SCIENCE', capacity: 35 },
  ];
  const res = resolveCapacity({
    cycle,
    policies,
    offering,
    annexureCapacity: 30,
  });
  assert.deepEqual(res, { value: 35, source: 'POLICY_AREA' });
});

test('capacityResolver: level 5 - annexureCapacity', () => {
  const res = resolveCapacity({
    cycle,
    policies: [],
    offering,
    annexureCapacity: 30,
  });
  assert.deepEqual(res, { value: 30, source: 'ANNEXURE' });
});

test('capacityResolver: level 6 - cycle default', () => {
  const res = resolveCapacity({
    cycle,
    policies: [],
    offering,
    annexureCapacity: 0,
  });
  assert.deepEqual(res, { value: 40, source: 'CYCLE_DEFAULT' });
});
