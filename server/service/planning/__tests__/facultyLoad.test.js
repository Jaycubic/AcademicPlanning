// server/service/planning/__tests__/facultyLoad.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { plannedLoad } = require('../facultyLoad');

test('facultyLoad: plannedLoad returns empty Map for empty facultyIds', async () => {
  const map1 = await plannedLoad(1, []);
  assert.equal(map1.size, 0);

  const map2 = await plannedLoad(null, [1, 2]);
  assert.equal(map2.size, 0);
});
