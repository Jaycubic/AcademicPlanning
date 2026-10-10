// server/service/planning/generation/__tests__/demandBuilder.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const {
  aggregateDemand,
  buildAnnexureIndex,
  mergeAnnexureMetadata,
  buildDemandOfferings,
} = require('../demandBuilder');

const fixturePath = path.resolve(__dirname, '../__fixtures__/demand_cases.json');
const demandCases = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

test('demandBuilder: aggregateDemand passes all test cases in demand_cases.json', () => {
  for (const c of demandCases) {
    const aggregated = aggregateDemand({ demandRows: c.rows });
    assert.equal(aggregated.length, 1, `Expected 1 aggregated group for ${c.description}`);

    const item = aggregated[0];
    assert.equal(item.key, c.expected.key);
    assert.equal(item.demandCount, c.expected.demandCount);
    assert.equal(item.majorDemand, c.expected.majorDemand);
    assert.equal(item.secondaryMajorDemand, c.expected.secondaryMajorDemand);
    assert.equal(item.minorDemand, c.expected.minorDemand);
    assert.equal(item.majorAttribute, c.expected.majorAttribute);
    assert.equal(item.minorAttribute, c.expected.minorAttribute);
  }
});

test('demandBuilder: duplicate student rows do not inflate student count', () => {
  const rows = [
    { student_id: 'S1', batch: 'UGLE2026', semester: 'Sem-3', course_code: 'BIO101', source_type: 'MAJOR' },
    { student_id: 'S1', batch: 'UGLE2026', semester: 'Sem-3', course_code: 'BIO101', source_type: 'MAJOR' },
    { student_id: 'S1', batch: 'UGLE2026', semester: 'Sem-3', course_code: 'BIO101', source_type: 'MAJOR' },
    { student_id: 'S2', batch: 'UGLE2026', semester: 'Sem-3', course_code: 'BIO101', source_type: 'MAJOR' },
  ];

  const aggregated = aggregateDemand({ demandRows: rows });
  assert.equal(aggregated[0].demandCount, 2);
  assert.equal(aggregated[0].majorDemand, 2);
});

test('demandBuilder: mergeAnnexureMetadata pulls course title, credits, department, sessions', () => {
  const demand = {
    key: 'UGLE2026|Sem-3|HIST201',
    batch: 'UGLE2026',
    semester: 'Sem-3',
    courseCode: 'HIST201',
    creditsText: '4',
  };

  const annexureRows = [
    {
      id: 55,
      batch: 'UGLE2026',
      semester: 'Sem-3',
      course_code: 'HIST201',
      course_title: 'World History',
      credits: '4',
      capacity: 35,
      department: 'History',
      area: 'Social Sciences',
      sessions: 30,
    },
  ];

  const index = buildAnnexureIndex(annexureRows);
  const merged = mergeAnnexureMetadata({ demand, annexureIndex: index });

  assert.equal(merged.courseTitle, 'World History');
  assert.equal(merged.credits, 4);
  assert.equal(merged.department, 'History');
  assert.equal(merged.area, 'Social Sciences');
  assert.equal(merged.sessions, 30);
  assert.equal(merged.annexureId, 55);
});

test('demandBuilder: buildDemandOfferings creates Offering IR with sections=[]', async () => {
  const inputs = {
    cycle: {
      id: 1,
      academic_year: 'AY 2027-28',
      default_capacity: 40,
    },
    demandRows: [
      {
        student_id: 'S1',
        batch: 'UGLE2026',
        semester: 'Sem-3',
        course_code: 'LIT201',
        course_title: 'Literature',
        credits: '4',
        source_type: 'MAJOR',
        attribute: 'Core',
      },
    ],
    annexureRows: [
      {
        id: 10,
        batch: 'UGLE2026',
        semester: 'Sem-3',
        course_code: 'LIT201',
        course_title: 'Literature',
        credits: '4',
        capacity: 40,
        department: 'English',
        area: 'Humanities',
      },
    ],
    coursePolicies: [],
    courseOwners: [],
    lookups: {},
  };

  const context = { academicYear: 'AY 2027-28', warnings: [] };
  const offerings = await buildDemandOfferings({ inputs, context });

  assert.equal(offerings.length, 1);
  const off = offerings[0];
  assert.equal(off.key, 'UGLE2026|Sem-3|LIT201');
  assert.equal(off.source, 'DEMAND');
  assert.equal(off.demandCount, 1);
  assert.equal(off.majorDemand, 1);
  assert.equal(off.majorAttribute, 'Core');
  assert.equal(off.sections.length, 0); // Sections computed by Rust in Phase 3
});
