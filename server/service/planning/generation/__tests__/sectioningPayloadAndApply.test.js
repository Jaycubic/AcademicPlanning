// server/service/planning/generation/__tests__/sectioningPayloadAndApply.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSectioningPayload } = require('../sectioningPayload');
const { applySectioningResult } = require('../applySectioningResult');

test('Phase 1C: buildSectioningPayload and applySectioningResult preserve COPY_FORWARD sections', () => {
  const demandOffering = {
    key: 'UGLE2024|Sem-7|CS401',
    batch: 'UGLE2024',
    semester: 'Sem-7',
    courseCode: 'CS401',
    source: 'DEMAND',
    demandCount: 85,
    capacity: 40,
    sections: [],
  };

  const copyForwardOffering = {
    key: 'UGLE2027|Sem-1|HUM101',
    batch: 'UGLE2027',
    semester: 'Sem-1',
    courseCode: 'HUM101',
    source: 'COPY_FORWARD',
    demandCount: 0,
    capacity: 40,
    sections: [
      {
        seq: 1,
        sectionId: 'UGSEM1-HUM101-A',
        sectionLetters: 'A',
        capacity: 40,
        enrolled: 0,
        faculty: [],
      },
      {
        seq: 2,
        sectionId: 'UGSEM1-HUM101-B',
        sectionLetters: 'B',
        capacity: 40,
        enrolled: 0,
        faculty: [],
      },
    ],
  };

  const plan = {
    cycle: { academicYear: 'AY 2027-28', defaultCapacity: 40 },
    offerings: [demandOffering, copyForwardOffering],
  };

  // 1. Assert buildSectioningPayload only includes DEMAND offering
  const payload = buildSectioningPayload(plan, [], []);
  assert.equal(payload.offerings.length, 1, 'Only DEMAND offering should be sent to Rust');
  assert.equal(payload.offerings[0].key, 'UGLE2024|Sem-7|CS401');

  // 2. Simulate Rust response (only returns output for the payload offering)
  const rustResult = {
    version: '1',
    offerings: [
      {
        key: 'UGLE2024|Sem-7|CS401',
        sections: [
          {
            seq: 1,
            section_id: 'UGSEM7-CS401-A',
            section_letters: 'A',
            capacity: 43,
            enrolled: 0,
          },
          {
            seq: 2,
            section_id: 'UGSEM7-CS401-B',
            section_letters: 'B',
            capacity: 42,
            enrolled: 0,
          },
        ],
      },
    ],
  };

  // 3. Apply sectioning result
  const updatedPlan = applySectioningResult(plan, rustResult);

  assert.equal(updatedPlan.offerings.length, 2);

  const updatedDemand = updatedPlan.offerings.find((o) => o.key === 'UGLE2024|Sem-7|CS401');
  assert.equal(updatedDemand.sections.length, 2);
  assert.equal(updatedDemand.sections[0].sectionId, 'UGSEM7-CS401-A');
  assert.equal(updatedDemand.sections[0].capacity, 43);
  assert.deepEqual(updatedDemand.sections[0].faculty, []);

  const updatedCopy = updatedPlan.offerings.find((o) => o.key === 'UGLE2027|Sem-1|HUM101');
  assert.equal(updatedCopy.sections.length, 2, 'Copy-forward sections must not be wiped');
  assert.equal(updatedCopy.sections[0].sectionId, 'UGSEM1-HUM101-A');
  assert.equal(updatedCopy.sections[1].sectionId, 'UGSEM1-HUM101-B');
  assert.deepEqual(updatedCopy.sections[0].faculty, []);
  assert.deepEqual(updatedCopy.sections[1].faculty, []);
});
