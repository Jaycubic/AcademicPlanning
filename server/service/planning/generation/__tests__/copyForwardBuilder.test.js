// server/service/planning/generation/__tests__/copyForwardBuilder.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const {
  mapPriorBatchToTargetBatch,
  shouldCopyOffering,
  copyOfferingStructure,
  buildCopyForwardOfferings,
} = require('../copyForwardBuilder');

const fixturePath = path.resolve(__dirname, '../__fixtures__/copy_forward_cases.json');
const copyCases = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

test('copyForwardBuilder: mapPriorBatchToTargetBatch shifts 4-digit batch years', () => {
  assert.equal(
    mapPriorBatchToTargetBatch({ priorBatch: 'UGLE2026', yearShift: 1 }),
    'UGLE2027'
  );
  assert.equal(
    mapPriorBatchToTargetBatch({ priorBatch: 'PGB2026', yearShift: 1 }),
    'PGB2027'
  );
  assert.equal(
    mapPriorBatchToTargetBatch({ priorBatch: 'UGLE2026/BDES2026', yearShift: 1 }),
    'UGLE2027/BDES2027'
  );
});

test('copyForwardBuilder: shouldCopyOffering skips demand-driven batches', () => {
  // In AY 2027-28, UGLE2026 is Year 2 (demand cohort) -> should NOT copy
  assert.equal(
    shouldCopyOffering({
      offering: { batch: 'UGLE2026' },
      targetBatch: 'UGLE2026',
      targetAcademicYear: 'AY 2027-28',
    }),
    false
  );

  // In AY 2027-28, UGLE2027 is Year 1 -> should COPY
  assert.equal(
    shouldCopyOffering({
      offering: { batch: 'UGLE2026' },
      targetBatch: 'UGLE2027',
      targetAcademicYear: 'AY 2027-28',
    }),
    true
  );

  // In AY 2027-28, PGB2027 is PG -> should COPY
  assert.equal(
    shouldCopyOffering({
      offering: { batch: 'PGB2026' },
      targetBatch: 'PGB2027',
      targetAcademicYear: 'AY 2027-28',
    }),
    true
  );
});

test('copyForwardBuilder: copyOfferingStructure clears faculty and sets faculty = []', () => {
  for (const c of copyCases) {
    const copied = copyOfferingStructure({
      priorOffering: c.priorOffering,
      targetBatch: c.expectedOffering.batch,
      targetAcademicYear: c.targetContext.targetAcademicYear,
    });

    assert.equal(copied.batch, c.expectedOffering.batch);
    assert.equal(copied.courseCode, c.expectedOffering.courseCode);
    assert.equal(copied.courseTitle, c.expectedOffering.courseTitle);
    assert.equal(copied.credits, c.expectedOffering.credits);
    assert.equal(copied.sections.length, c.expectedOffering.sectionsCount);

    // CRITICAL RULE (§2 Rule 3, §8):
    for (const sec of copied.sections) {
      assert.deepEqual(sec.faculty, [], 'Section faculty must be empty during generation');
    }
  }
});

test('copyForwardBuilder: buildCopyForwardOfferings returns empty array with warning when no prior cycle', async () => {
  const inputs = {
    cycle: { id: 2, academic_year: 'AY 2027-28', prior_cycle_id: null },
    priorOfferings: [],
    priorSections: [],
  };
  const context = { academicYear: 'AY 2027-28', warnings: [] };

  const offerings = await buildCopyForwardOfferings({ inputs, context });
  assert.equal(offerings.length, 0);
  assert.ok(context.warnings.some((w) => w.code === 'COPY_FORWARD_NO_SOURCE'));
});
