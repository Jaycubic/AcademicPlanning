// server/service/planning/reports/__tests__/timetableReadiness.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getTimetableReadiness } = require('../timetableReadiness');

test('timetableReadiness contract tests', async (t) => {
  await t.test('getTimetableReadiness throws 404 for non-existent cycle', async () => {
    await assert.rejects(
      async () => {
        await getTimetableReadiness(999999);
      },
      (err) => {
        assert.equal(err.code, 'CYCLE_NOT_FOUND');
        assert.equal(err.http, 404);
        return true;
      }
    );
  });
});
