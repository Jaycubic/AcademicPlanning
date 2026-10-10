// server/service/planning/generation/__tests__/generationResult.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  computeGenerationSummary,
  computeSourceSummary,
  buildGenerationResult,
} = require('../generationResult');
const { buildGenerationResponse } = require('../../contracts/generationResponse');
const {
  createPlanIR,
  createOfferingIR,
  createSectionIR,
  validatePlanIR,
} = require('../../contracts/planIR');

test('generationResult: calculates summary metrics accurately', () => {
  const plan = createPlanIR({
    cycle: { id: 1, academic_year: 'AY 2027-28' },
    offerings: [
      createOfferingIR({
        batch: 'UGLE2026',
        semester: 'Sem-3',
        courseCode: 'CS101',
        credits: 4,
        source: 'DEMAND',
        sections: [
          createSectionIR({ seq: 1, sectionId: 'UGLE2026-CS101-A', capacity: 40 }),
          createSectionIR({ seq: 2, sectionId: 'UGLE2026-CS101-B', capacity: 40 }),
        ],
      }),
      createOfferingIR({
        batch: 'UGLE2026',
        semester: 'Sem-3',
        courseCode: 'CS101', // duplicate course code across different offering
        credits: 4,
        source: 'DEMAND',
        sections: [
          createSectionIR({ seq: 1, sectionId: 'UGLE2026-CS101-C', capacity: 30 }),
        ],
      }),
      createOfferingIR({
        batch: 'UGLE2027',
        semester: 'Sem-1',
        courseCode: 'MATH101',
        credits: 3,
        source: 'COPY_FORWARD',
        sections: [
          createSectionIR({ seq: 1, sectionId: 'UGLE2027-MATH101-A', capacity: 35 }),
        ],
      }),
    ],
  });

  const summary = computeGenerationSummary(plan);

  assert.equal(summary.offerings, 3);
  assert.equal(summary.section_rows, 4);
  assert.equal(summary.unique_courses, 2); // CS101 and MATH101
  // Total credits: CS101 off 1 (4*2=8) + CS101 off 2 (4*1=4) + MATH101 off 3 (3*1=3) = 15
  assert.equal(summary.total_credits, 15);
  assert.equal(summary.faculty_assigned, 0);

  const sourceSummary = computeSourceSummary(plan);
  assert.equal(sourceSummary.demand_offerings, 2);
  assert.equal(sourceSummary.copied_forward_offerings, 1);
  assert.equal(sourceSummary.manual_offerings, 0);
});

test('generationResponse: envelope contains all required fields and no queue or job IDs', () => {
  const cycle = { id: 10, academic_year: 'AY 2027-28', status: 'SECTIONED' };
  const summary = {
    section_rows: 1799,
    offerings: 1160,
    unique_courses: 909,
    total_credits: 4537,
    faculty_assigned: 0,
  };
  const sourceSummary = {
    demand_offerings: 803,
    copied_forward_offerings: 357,
    manual_offerings: 0,
  };

  const response = buildGenerationResponse({
    cycle,
    summary,
    sourceSummary,
    warnings: ['Warning 1'],
    requestId: 'req-xyz-789',
  });

  assert.equal(response.data.cycle_id, 10);
  assert.equal(response.data.academic_year, 'AY 2027-28');
  assert.equal(response.data.status, 'SECTIONED');
  assert.deepEqual(response.data.summary, summary);
  assert.deepEqual(response.data.source_summary, sourceSummary);
  assert.deepEqual(response.data.warnings, ['Warning 1']);
  assert.equal(response.meta.request_id, 'req-xyz-789');

  // Verify no BullMQ job IDs exist in the envelope
  assert.equal(response.data.jobId, undefined);
  assert.equal(response.data.job_id, undefined);
  assert.equal(response.data.queue, undefined);
});

test('planIR: validatePlanIR enforces faculty = [] invariant during generation', () => {
  const invalidSection = createSectionIR({ seq: 1, capacity: 40 });
  invalidSection.faculty = [{ faculty_id: 1, role: 'PRIMARY' }];

  const invalidPlan = createPlanIR({
    cycle: { id: 1, academic_year: 'AY 2027-28' },
    offerings: [
      createOfferingIR({
        key: 'B|S|C',
        courseCode: 'C',
        sections: [invalidSection],
      }),
    ],
  });

  const errors = validatePlanIR(invalidPlan);
  assert.ok(errors.some((e) => e.includes('must not have faculty assigned during generation')));
});
