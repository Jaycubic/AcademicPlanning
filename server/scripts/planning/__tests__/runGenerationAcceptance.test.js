// server/scripts/planning/__tests__/runGenerationAcceptance.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runAcceptance } = require('../runGenerationAcceptance');

test('runGenerationAcceptance test suite', async (t) => {
  await t.test('runAcceptance throws error when cycle not found', async () => {
    await assert.rejects(
      async () => {
        await runAcceptance(999999);
      },
      /not found in database/
    );
  });
});
