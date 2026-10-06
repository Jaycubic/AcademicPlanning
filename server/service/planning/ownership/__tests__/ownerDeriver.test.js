// server/service/planning/ownership/__tests__/ownerDeriver.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { deriveAll } = require('../ownerDeriver');

const baseMasters = {
  departments: [
    { id: 10, description: 'Department of Computer Science & Engineering', school_id: 1 },
    { id: 20, description: 'Department of Electrical Engineering', school_id: 1 },
    { id: 30, description: 'Department of Mathematics', school_id: 2 },
    { id: 40, description: 'Department Without School', school_id: null },
  ],
  schools: [
    { id: 1, description: 'School of Engineering' },
    { id: 2, description: 'School of Basic Sciences' },
  ],
  areas: [
    { id: 101, name: 'Artificial Intelligence', department_id: 10 },
    { id: 102, name: 'Software Engineering', department_id: 10 },
    { id: 201, name: 'Power Systems', department_id: 20 },
    { id: 301, name: 'Pure Mathematics', department_id: 30 },
  ],
  aliases: [
    { kind: 'DEPARTMENT', alias_norm: 'cse dept', target_id: 10 },
    { kind: 'AREA', alias_norm: 'ai and ml', target_id: 101 },
  ],
};

test('ownerDeriver test suite', async (t) => {
  await t.test('1. Unique candidate resolves to ANNEXURE_UNIQUE (HIGH confidence)', () => {
    const annexure = [
      {
        course_code: 'CS101',
        department: 'Department of Computer Science & Engineering',
        area: 'Artificial Intelligence',
        batch: '2024',
        academic_year: '2027-28',
        rows: 5,
      },
    ];

    const result = deriveAll(annexure, baseMasters, { prefer_ay: '2027-28' });
    const r = result.get('CS101');

    assert.ok(r);
    assert.equal(r.unresolved, false);
    assert.equal(r.method, 'ANNEXURE_UNIQUE');
    assert.equal(r.confidence, 'HIGH');
    assert.equal(r.department_id, 10);
    assert.equal(r.department, 'Department of Computer Science & Engineering');
    assert.equal(r.school_id, 1);
    assert.equal(r.school, 'School of Engineering');
    assert.equal(r.area_id, 101);
    assert.equal(r.area, 'Artificial Intelligence');
  });

  await t.test('2. Same department with different areas picks candidate with most rows', () => {
    const annexure = [
      {
        course_code: 'CS201',
        department: 'Department of Computer Science & Engineering',
        area: 'Artificial Intelligence',
        batch: '2023',
        academic_year: '2027-28',
        rows: 2,
      },
      {
        course_code: 'CS201',
        department: 'Department of Computer Science & Engineering',
        area: 'Software Engineering',
        batch: '2024',
        academic_year: '2027-28',
        rows: 8,
      },
    ];

    const result = deriveAll(annexure, baseMasters, { prefer_ay: '2027-28' });
    const r = result.get('CS201');

    assert.ok(r);
    assert.equal(r.unresolved, false);
    assert.equal(r.method, 'ANNEXURE_UNIQUE');
    assert.equal(r.confidence, 'HIGH');
    assert.equal(r.department_id, 10);
    assert.equal(r.area_id, 102); // Software Engineering had 8 rows vs 2
    assert.equal(r.area, 'Software Engineering');
  });

  await t.test('3. Two departments with prefix winner (needs >=3 unique codes and >=80%)', () => {
    // 3 unique CSE courses that are uniquely resolved to CSE (dept 10)
    const annexure = [
      {
        course_code: 'CSE101',
        department: 'Department of Computer Science & Engineering',
        area: 'Artificial Intelligence',
        academic_year: '2027-28',
        rows: 1,
      },
      {
        course_code: 'CSE102',
        department: 'Department of Computer Science & Engineering',
        area: 'Software Engineering',
        academic_year: '2027-28',
        rows: 1,
      },
      {
        course_code: 'CSE103',
        department: 'Department of Computer Science & Engineering',
        area: 'Artificial Intelligence',
        academic_year: '2027-28',
        rows: 1,
      },
      // Now a course CSE200 that has 2 rows in Electrical (dept 20) and 1 row in CSE (dept 10)
      {
        course_code: 'CSE200',
        department: 'Department of Electrical Engineering',
        area: 'Power Systems',
        academic_year: '2027-28',
        rows: 2,
      },
      {
        course_code: 'CSE200',
        department: 'Department of Computer Science & Engineering',
        area: 'Artificial Intelligence',
        academic_year: '2027-28',
        rows: 1,
      },
    ];

    const result = deriveAll(annexure, baseMasters, { prefer_ay: '2027-28' });
    const r = result.get('CSE200');

    assert.ok(r);
    assert.equal(r.unresolved, false);
    // Prefix 'CSE' has 3 unique codes in dept 10 (CSE101, CSE102, CSE103) out of 3 (100% share >= 80%)
    assert.equal(r.method, 'ANNEXURE_PREFIX');
    assert.equal(r.confidence, 'MEDIUM');
    assert.equal(r.ambiguous, false);
    assert.equal(r.department_id, 10);
  });

  await t.test('4. Two departments tie / no prefix dominance -> candidate with most rows or lowest id + ambiguous', () => {
    const annexure = [
      {
        course_code: 'ID501',
        department: 'Department of Electrical Engineering', // id 20
        area: 'Power Systems',
        academic_year: '2027-28',
        rows: 5,
      },
      {
        course_code: 'ID501',
        department: 'Department of Computer Science & Engineering', // id 10
        area: 'Artificial Intelligence',
        academic_year: '2027-28',
        rows: 5, // Equal rows
      },
    ];

    const result = deriveAll(annexure, baseMasters, { prefer_ay: '2027-28' });
    const r = result.get('ID501');

    assert.ok(r);
    assert.equal(r.unresolved, false);
    assert.equal(r.method, 'ANNEXURE_MAJORITY');
    assert.equal(r.confidence, 'LOW');
    assert.equal(r.ambiguous, true);
    // Deterministic tie-breaker: lowest department_id (10 < 20)
    assert.equal(r.department_id, 10);
  });

  await t.test('5. Area fallback resolves department when department text does not match Department master', () => {
    const annexure = [
      {
        course_code: 'AI301',
        department: 'Unmatched Nonexistent Department',
        area: 'Artificial Intelligence', // matched to area 101 -> dept 10
        academic_year: '2027-28',
        rows: 3,
      },
    ];

    const result = deriveAll(annexure, baseMasters, { prefer_ay: '2027-28' });
    const r = result.get('AI301');

    assert.ok(r);
    assert.equal(r.unresolved, false);
    assert.equal(r.department_id, 10);
    assert.equal(r.school_id, 1);
    assert.equal(r.method, 'ANNEXURE_UNIQUE');
  });

  await t.test('6. Alias overrides direct miss', () => {
    const annexure = [
      {
        course_code: 'CS999',
        department: 'CSE DEPT', // alias mapped to target_id 10
        area: 'AI and ML',      // alias mapped to area 101
        academic_year: '2027-28',
        rows: 1,
      },
    ];

    const result = deriveAll(annexure, baseMasters, { prefer_ay: '2027-28' });
    const r = result.get('CS999');

    assert.ok(r);
    assert.equal(r.unresolved, false);
    assert.equal(r.department_id, 10);
    assert.equal(r.area_id, 101);
  });

  await t.test('7. Department without school yields DEPARTMENT_HAS_NO_SCHOOL', () => {
    const annexure = [
      {
        course_code: 'ORPH101',
        department: 'Department Without School', // dept 40, school_id null
        area: '',
        academic_year: '2027-28',
        rows: 2,
      },
    ];

    const result = deriveAll(annexure, baseMasters, { prefer_ay: '2027-28' });
    const r = result.get('ORPH101');

    assert.ok(r);
    assert.equal(r.unresolved, true);
    assert.equal(r.reason, 'DEPARTMENT_HAS_NO_SCHOOL');
  });

  await t.test('8. Code only in older AY picks most recent AY and sets owner_from_ay', () => {
    const annexure = [
      {
        course_code: 'HIST101',
        department: 'Department of Mathematics',
        area: 'Pure Mathematics',
        academic_year: '2025-26',
        rows: 3,
      },
      {
        course_code: 'HIST101',
        department: 'Department of Mathematics',
        area: 'Pure Mathematics',
        academic_year: '2024-25',
        rows: 1,
      },
    ];

    const result = deriveAll(annexure, baseMasters, { prefer_ay: '2027-28' });
    const r = result.get('HIST101');

    assert.ok(r);
    assert.equal(r.unresolved, false);
    assert.equal(r.department_id, 30);
    assert.equal(r.flags?.owner_from_ay, '2025-26');
  });

  await t.test('9. MANUAL override beats everything', () => {
    const annexure = [
      {
        course_code: 'CS500',
        department: 'Department of Computer Science & Engineering',
        area: 'Artificial Intelligence',
        academic_year: '2027-28',
        rows: 10,
      },
    ];

    const overrides = [
      {
        course_code: 'CS500',
        department_id: 30, // Override to Mathematics
        area_id: 301,
        source: 'MANUAL',
      },
    ];

    const result = deriveAll(annexure, baseMasters, { prefer_ay: '2027-28', overrides });
    const r = result.get('CS500');

    assert.ok(r);
    assert.equal(r.department_id, 30);
    assert.equal(r.method, 'MANUAL');
    assert.equal(r.confidence, 'HIGH');
  });

  await t.test('10. XLSX-sourced override is ignored', () => {
    const annexure = [
      {
        course_code: 'CS500',
        department: 'Department of Computer Science & Engineering',
        area: 'Artificial Intelligence',
        academic_year: '2027-28',
        rows: 10,
      },
    ];

    const overrides = [
      {
        course_code: 'CS500',
        department_id: 30, // XLSX override should be ignored
        area_id: 301,
        source: 'XLSX',
      },
    ];

    const result = deriveAll(annexure, baseMasters, { prefer_ay: '2027-28', overrides });
    const r = result.get('CS500');

    assert.ok(r);
    assert.equal(r.department_id, 10); // Remains CSE from Annexure
    assert.equal(r.method, 'ANNEXURE_UNIQUE');
  });
});
