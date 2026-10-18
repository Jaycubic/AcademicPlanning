// server/service/planning/crosslist/__tests__/conflictIndex.test.js
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  buildIndex,
  appliesToStudent,
  explain,
  expandMasterRulesForBatches,
} = require('../conflictIndex');

describe('Crosslist - conflictIndex', () => {
  const rules = [
    {
      id: 1,
      batch: 'UG2024',
      major: 'Computer Science',
      minor: null,
      course_code: 'CS101',
      conflict_codes: ['CS102', 'CS103'],
      status: 'ACTIVE',
    },
    {
      id: 2,
      batch: 'UG2024',
      major: null,
      minor: null,
      course_code: 'MAT101',
      conflict_codes: ['MAT102'],
      status: 'ACTIVE',
    },
    {
      id: 3,
      batch: 'UG2024',
      major: 'Economics & Public Policy',
      minor: null,
      course_code: 'ECO201',
      conflict_codes: ['ECO202', 'S0CY281'], // typo test
      status: 'ACTIVE',
    },
    {
      id: 4,
      batch: 'UG2025',
      major: null,
      minor: 'Finance',
      course_code: 'FIN301',
      conflict_codes: ['FIN302'],
      status: 'ACTIVE',
    },
  ];

  it('matches blank major and minor as batch-wide (appliesToStudent)', () => {
    const batchWideRule = rules[1]; // MAT101
    const student1 = { batch: 'UG2024', major: 'History', minor: null };
    const student2 = { batch: 'UG2024', major: null, minor: null };
    const studentWrongBatch = { batch: 'UG2025', major: 'History' };

    assert.equal(appliesToStudent(batchWideRule, student1), true);
    assert.equal(appliesToStudent(batchWideRule, student2), true);
    assert.equal(appliesToStudent(batchWideRule, studentWrongBatch), false);
  });

  it('matches primary major and handles & normalization', () => {
    const csRule = rules[0];
    const stuCs = { batch: 'UG2024', major: 'Computer Science', minor: null };
    const stuHist = { batch: 'UG2024', major: 'History', minor: null };

    assert.equal(appliesToStudent(csRule, stuCs), true);
    assert.equal(appliesToStudent(csRule, stuHist), false);

    const ecoRule = rules[2];
    const stuEcoAnd = { batch: 'UG2024', major: 'ECONOMICS AND PUBLIC POLICY' };
    assert.equal(appliesToStudent(ecoRule, stuEcoAnd), true);
  });

  it('matches secondary major as specified in Rule R4', () => {
    const csRule = rules[0];
    const studentWithSecMajor = {
      batch: 'UG2024',
      major: 'Literature',
      secondaryMajor: 'Computer Science',
      minor: null,
    };
    assert.equal(appliesToStudent(csRule, studentWithSecMajor), true);
  });

  it('matches minor correctly', () => {
    const finRule = rules[3];
    const stuWithFinMinor = { batch: 'UG2025', major: 'Economics', minor: 'Finance' };
    const stuNoMinor = { batch: 'UG2025', major: 'Economics', minor: null };

    assert.equal(appliesToStudent(finRule, stuWithFinMinor), true);
    assert.equal(appliesToStudent(finRule, stuNoMinor), false);
  });

  it('propagates UG master rules across UG targets while preserving major/minor scope', () => {
    const masterRules = [{
      id: 30,
      batch: 'UGLE2023',
      major: 'Marketing',
      minor: null,
      course_code: 'MKTG201',
      negative_prerequisites: 'ADBR201',
    }, {
      id: 31,
      batch: 'PG2023',
      major: null,
      minor: null,
      course_code: 'PG101',
      negative_prerequisites: 'PG102',
    }];

    const expanded = expandMasterRulesForBatches(masterRules, ['UGLE2023', 'UGLE2024', 'PG2023']);
    assert.deepEqual(Array.from(new Set(expanded.map(rule => rule.batch))).sort(), ['PG2023', 'UGLE2023', 'UGLE2024']);
    // Verify vice-versa reciprocal rules exist
    assert.equal(expanded.some(r => r.course_code === 'MKTG201' && r.conflict_codes.includes('ADBR201')), true);
    assert.equal(expanded.some(r => r.course_code === 'ADBR201' && r.conflict_codes.includes('MKTG201')), true);

    const index = buildIndex(expanded);
    assert.deepEqual(
      index.findConflicts(
        ['MKTG201', 'ADBR201'],
        { batch: 'UGLE2024', major: 'Marketing', minor: null }
      ),
      [['ADBR201', 'MKTG201']]
    );
    assert.deepEqual(
      index.findConflicts(
        ['MKTG201', 'ADBR201'],
        { batch: 'UGLE2024', major: 'Economics', minor: null }
      ),
      []
    );
    assert.deepEqual(
      index.findConflicts(['PG101', 'PG102'], { batch: 'PG2023' }),
      [['PG101', 'PG102']]
    );
  });

  it('generates forward and reverse pairs in findConflicts', () => {
    const index = buildIndex(rules);
    const student = { batch: 'UG2024', major: 'Computer Science', minor: null };

    // Student holds CS101 and CS102 -> conflict
    const conflictsForward = index.findConflicts(['CS101', 'CS102'], student);
    assert.deepEqual(conflictsForward, [['CS101', 'CS102']]);

    // Reverse: student holds CS102 and CS101 -> same conflict pair
    const conflictsReverse = index.findConflicts(['CS102', 'CS101'], student);
    assert.deepEqual(conflictsReverse, [['CS101', 'CS102']]);

    // CS101 and CS103 -> conflict
    const conflictsSecond = index.findConflicts(['CS101', 'CS103'], student);
    assert.deepEqual(conflictsSecond, [['CS101', 'CS103']]);
  });

  it('R4 rule: replacement <-> replacement are NOT paired together', () => {
    const index = buildIndex(rules);
    const student = { batch: 'UG2024', major: 'Computer Science', minor: null };

    // CS102 and CS103 are both replacement codes of CS101 in Rule 1
    // A student holding CS102 and CS103 should NOT trigger a conflict!
    const conflicts = index.findConflicts(['CS102', 'CS103'], student);
    assert.deepEqual(conflicts, []);
  });

  it('fixes typo S0CY281 to SOCY281 in conflicts', () => {
    const index = buildIndex(rules);
    const student = { batch: 'UG2024', major: 'Economics & Public Policy' };

    // Student holds ECO201 and SOCY281 (normalized from S0CY281)
    const conflicts = index.findConflicts(['ECO201', 'SOCY281'], student);
    assert.deepEqual(conflicts, [['ECO201', 'SOCY281']]);
  });

  it('explain returns clear human-readable string', () => {
    const msg1 = explain(rules[0]);
    assert.match(msg1, /CS101/);
    assert.match(msg1, /CS102/);
    assert.match(msg1, /CS103/);

    const msgBatchWide = explain(rules[1]);
    assert.match(msgBatchWide, /Batch-wide/);
    assert.match(msgBatchWide, /MAT101/);
  });
});
