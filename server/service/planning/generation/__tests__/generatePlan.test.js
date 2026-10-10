// server/service/planning/generation/__tests__/generatePlan.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeOfferings, buildPlanIR } = require('../generatePlan');

test('generatePlan: mergeOfferings gives precedence to demand over copy-forward and avoids duplicates', () => {
  const demandOfferings = [
    { key: 'UGLE2026|Sem-3|CS101', courseCode: 'CS101', source: 'DEMAND' },
    { key: 'UGLE2026|Sem-3|MATH101', courseCode: 'MATH101', source: 'DEMAND' },
  ];

  const copyOfferings = [
    { key: 'UGLE2026|Sem-3|CS101', courseCode: 'CS101', source: 'COPY_FORWARD' }, // duplicate key!
    { key: 'UGLE2027|Sem-1|HUM101', courseCode: 'HUM101', source: 'COPY_FORWARD' },
  ];

  const context = { warnings: [] };
  const merged = mergeOfferings(demandOfferings, copyOfferings, context);

  assert.equal(merged.length, 3);
  // CS101 must be from DEMAND
  const cs = merged.find((o) => o.key === 'UGLE2026|Sem-3|CS101');
  assert.equal(cs.source, 'DEMAND');

  // HUM101 from COPY_FORWARD is retained
  const hum = merged.find((o) => o.key === 'UGLE2027|Sem-1|HUM101');
  assert.equal(hum.source, 'COPY_FORWARD');

  // Warning was emitted for the duplicate resolution
  assert.ok(context.warnings.some((w) => w.code === 'OFFERING_DUPLICATE_RESOLVED'));
});

test('generatePlan: buildPlanIR builds a complete, valid Plan IR from combined inputs', async () => {
  const inputs = {
    cycle: {
      id: 1,
      academic_year: 'AY 2027-28',
      prior_cycle_id: 10,
      default_capacity: 40,
      min_tail_ratio: 0.75,
      sectioning_strategy: 'FILL_THEN_REBALANCE',
    },
    // Demand for Year 2 UGLE2026
    demandRows: [
      {
        student_id: 'S1',
        batch: 'UGLE2026',
        semester: 'Sem-3',
        course_code: 'CS201',
        course_title: 'Data Structures',
        credits: '4',
        source_type: 'MAJOR',
        attribute: 'Core',
      },
    ],
    annexureRows: [
      {
        id: 100,
        batch: 'UGLE2026',
        semester: 'Sem-3',
        course_code: 'CS201',
        course_title: 'Data Structures',
        credits: '4',
        capacity: 40,
        department: 'Computer Science',
        area: 'CS',
      },
    ],
    // Prior cycle has Year 1 UGLE2026 -> should shift to UGLE2027 in AY 2027-28
    priorOfferings: [
      {
        id: 50,
        batch: 'UGLE2026',
        semester: 'Sem-1',
        course_code: 'HUM101',
        course_title: 'Introduction to Humanities',
        credits: 3,
        department: 'Humanities Dept',
        area: 'Humanities',
        department_id: 15,
        school_id: 2,
        major_attribute: 'Foundation Core',
        capacity_resolved: 40,
        sessions: 28,
        sections: [
          {
            seq: 1,
            section_id: 'UGLE2026-SEM1-HUM101-A',
            section_letters: 'A',
            capacity: 40,
            faculty: [{ id: 99, role: 'PRIMARY' }], // Must be stripped!
          },
        ],
      },
    ],
    priorSections: [],
    coursePolicies: [],
    courseOwners: [
      {
        course_code: 'CS201',
        department: 'Computer Science',
        department_id: 10,
        school_id: 1,
        area: 'CS',
        source: 'MANUAL',
      },
    ],
    lookups: {},
  };

  const context = {
    academicYear: 'AY 2027-28',
    options: {},
    warnings: [],
  };

  const plan = await buildPlanIR({ inputs, context });

  assert.ok(plan);
  assert.equal(plan.cycle.academicYear, 'AY 2027-28');
  assert.equal(plan.offerings.length, 2);

  // Deterministically sorted: UGLE2026 Sem-3 CS201 vs UGLE2027 Sem-1 HUM101
  const [off1, off2] = plan.offerings;
  assert.equal(off1.key, 'UGLE2026|Sem-3|CS201');
  assert.equal(off1.source, 'DEMAND');
  assert.equal(off1.departmentId, 10);
  assert.equal(off1.sections.length, 0);

  assert.equal(off2.key, 'UGLE2027|Sem-1|HUM101');
  assert.equal(off2.source, 'COPY_FORWARD');
  assert.equal(off2.sections.length, 1);
  assert.deepEqual(off2.sections[0].faculty, [], 'Faculty must be stripped on copy-forward');
});
