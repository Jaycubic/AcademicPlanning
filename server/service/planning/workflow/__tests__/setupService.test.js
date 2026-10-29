// server/service/planning/workflow/__tests__/setupService.test.js
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { computeScope, evaluateReadiness } = require('../setupService');
const { normalizeAreaName } = require('../../normalizers');
const {
  validateConfig,
  DEFAULT_CONFIG,
  isValidAcademicYear,
  normalizeStoredAcademicYear,
} = require('../../planningConfig');

describe('Phase 3 - Setup Stage & Readiness Logic', () => {
  describe('academic-year format', () => {
    it('accepts Annexure storage format and normalizes legacy AY-prefixed values', () => {
      assert.equal(isValidAcademicYear('2025-26'), true);
      assert.equal(isValidAcademicYear('2025-27'), false);
      assert.equal(isValidAcademicYear('AY 2025-26'), false);
      assert.equal(normalizeStoredAcademicYear('AY 2025-26'), '2025-26');
    });
  });

  describe('normalizeAreaName', () => {
    it('normalizes & to AND, converts to uppercase, and trims whitespace', () => {
      assert.equal(
        normalizeAreaName('Business Analytics & AI'),
        'BUSINESS ANALYTICS AND AI'
      );
      assert.equal(
        normalizeAreaName('Business Analytics and AI'),
        'BUSINESS ANALYTICS AND AI'
      );
      assert.equal(
        normalizeAreaName('  computer   science  '),
        'COMPUTER SCIENCE'
      );
    });

    it('handles multiple & symbols and special characters gracefully', () => {
      assert.equal(
        normalizeAreaName('Finance & Banking & Investment'),
        'FINANCE AND BANKING AND INVESTMENT'
      );
    });

    it('returns empty string for null, undefined, or blank inputs', () => {
      assert.equal(normalizeAreaName(null), '');
      assert.equal(normalizeAreaName(undefined), '');
      assert.equal(normalizeAreaName('   '), '');
    });
  });

  describe('computeScope', () => {
    it('identifies in-scope batches, batches missing Annexure, and batches missing students', () => {
      const annexureBatches = [{ batch: 'UGLE2026' }, { batch: 'UGLE2027' }, { batch: 'OBSOLETE2020' }];
      const studentBatches = [
        { batch: 'UGLE2026', total_students: 853, with_major: 846, without_major: 7 },
        { batch: 'UGLE2027', total_students: 500, with_major: 0, without_major: 500 },
        { batch: 'NEW_BATCH2028', total_students: 120, with_major: 120, without_major: 0 },
      ];
      const batchAyRows = [
        { batch: 'UGLE2026', valid_academic_years: ['2027-28'] },
        { batch: 'UGLE2027', valid_academic_years: ['2027-28'] },
      ];

      const scope = computeScope(annexureBatches, studentBatches, batchAyRows, '2027-28');

      // In scope: both have annexure and students
      const inScopeKeys = scope.in_scope.map(b => b.batch);
      assert.ok(inScopeKeys.includes('UGLE2026'));
      assert.ok(inScopeKeys.includes('UGLE2027'));

      // Missing annexure: has students but no annexure rows
      const missingAnnexureKeys = scope.missing_annexure.map(b => b.batch);
      assert.deepEqual(missingAnnexureKeys, ['NEW_BATCH2028']);

      // Missing students: in annexure but 0 students
      const missingStudentKeys = scope.missing_students.map(b => b.batch);
      assert.deepEqual(missingStudentKeys, ['OBSOLETE2020']);
    });

    it('selects every eligible cohort by default when no scope has been saved', () => {
      const scope = computeScope(
        [{ batch: 'UGLE2025' }, { batch: 'PG2025' }],
        [
          { batch: 'UGLE2025', total_students: 10 },
          { batch: 'PG2025', total_students: 5 },
        ],
        [],
        '2025-26',
        []
      );

      assert.deepEqual(scope.selected_batches, ['PG2025', 'UGLE2025']);
      assert.ok(scope.in_scope.every(batch => batch.selected));
    });

    it('unifies DES and BDES into canonical BDES batch', () => {
      const scope = computeScope(
        [{ batch: 'BDES2023' }],
        [{ batch: 'DES2023', total_students: 45, with_major: 45, without_major: 0 }],
        [{ batch: 'BDES2023', valid_academic_years: ['2026-27'] }],
        '2026-27'
      );

      assert.deepEqual(scope.all_batches, ['BDES2023']);
      assert.equal(scope.in_scope.length, 1);
      assert.equal(scope.in_scope[0].batch, 'BDES2023');
      assert.equal(scope.in_scope[0].total_students, 45);
      assert.equal(scope.in_scope[0].has_annexure, true);
      assert.equal(scope.in_scope[0].has_students, true);
      assert.equal(scope.missing_annexure.length, 0);
      assert.equal(scope.missing_students.length, 0);
    });
  });

  describe('evaluateReadiness', () => {
    it('flags BLOCKER if Annexure count is 0', () => {
      const findings = evaluateReadiness({
        annexureCount: 0,
        scopeSummary: [{ batch: 'UGLE2026', total_students: 100 }],
      });
      const blocker = findings.find(f => f.code === 'NO_ANNEXURE');
      assert.ok(blocker, 'Should report NO_ANNEXURE blocker');
      assert.equal(blocker.severity, 'BLOCKER');
    });

    it('flags BLOCKER if total students in scope is 0', () => {
      const findings = evaluateReadiness({
        annexureCount: 50,
        scopeSummary: [{ batch: 'EMPTY2026', total_students: 0 }],
      });
      const blocker = findings.find(f => f.code === 'NO_STUDENTS_IN_SCOPE');
      assert.ok(blocker, 'Should report NO_STUDENTS_IN_SCOPE blocker');
      assert.equal(blocker.severity, 'BLOCKER');
    });

    it('flags 7-of-853 undeclared students case as WARNING (A3 rule)', () => {
      const undeclared = [
        { student_id: 'S1', name: 'John Doe', batch: 'UGLE2026' },
        { student_id: 'S2', name: 'Jane Smith', batch: 'UGLE2026' },
        { student_id: 'S3', name: 'Alice Brown', batch: 'UGLE2026' },
        { student_id: 'S4', name: 'Bob White', batch: 'UGLE2026' },
        { student_id: 'S5', name: 'Charlie Green', batch: 'UGLE2026' },
        { student_id: 'S6', name: 'Dave Black', batch: 'UGLE2026' },
        { student_id: 'S7', name: 'Eve Gray', batch: 'UGLE2026' },
      ];

      const findings = evaluateReadiness({
        annexureCount: 120,
        scopeSummary: [{ batch: 'UGLE2026', total_students: 853 }],
        undeclaredStudents: undeclared,
        annexureAreas: ['Computer Science', 'Business Analytics & AI'],
        declaredMajorsMinors: ['Computer Science', 'Business Analytics and AI'],
        annexureCourseCodes: new Set(['CS101']),
        priorCycle: { id: 1 },
      });

      const undeclaredFinding = findings.find(f => f.code === 'UNDECLARED_STUDENTS');
      assert.ok(undeclaredFinding, 'Should report UNDECLARED_STUDENTS finding');
      assert.equal(undeclaredFinding.severity, 'WARNING');
      assert.equal(undeclaredFinding.count, 7);
      assert.match(undeclaredFinding.message, /7 student\(s\) in scope have no major assigned/);

      // Also ensure normalized matching works: "Business Analytics & AI" matches "Business Analytics and AI"
      const unmatchedAreaFinding = findings.find(f => f.code === 'UNMATCHED_AREA');
      assert.equal(unmatchedAreaFinding, undefined, 'Normalized areas should match without finding');
    });

    it('flags UNMATCHED_AREA when an Annexure Area does not match any declared student major/minor', () => {
      const findings = evaluateReadiness({
        annexureCount: 10,
        scopeSummary: [{ batch: 'UGLE2026', total_students: 100 }],
        undeclaredStudents: [],
        annexureAreas: [{ area: 'Astrobiology & Rocketry', batch: 'UGLE2026' }],
        declaredMajorsMinors: ['Computer Science', 'Economics'],
        annexureCourseCodes: new Set(['AB101']),
        priorCycle: { id: 1 },
      });

      const unmatchedFinding = findings.find(f => f.code === 'UNMATCHED_AREA');
      assert.ok(unmatchedFinding, 'Should detect unmatched area');
      assert.equal(unmatchedFinding.severity, 'WARNING');
      assert.equal(unmatchedFinding.count, 1);
      assert.ok(unmatchedFinding.sample.includes('Astrobiology & Rocketry (UGLE2026)'));
      assert.deepEqual(unmatchedFinding.items, ['Astrobiology & Rocketry (UGLE2026)']);
    });

    it('flags NEGATIVE_RULES_MISSING_COURSE when negative rule references course not in Annexure', () => {
      const findings = evaluateReadiness({
        annexureCount: 10,
        scopeSummary: [{ batch: 'UGLE2026', total_students: 100 }],
        undeclaredStudents: [],
        annexureAreas: [],
        declaredMajorsMinors: [],
        negativeRuleCourses: ['NON_EXISTENT_300', 'MATH101'],
        annexureCourseCodes: new Set(['MATH101', 'PHYS101']),
        priorCycle: { id: 1 },
      });

      const negFinding = findings.find(f => f.code === 'NEGATIVE_RULES_MISSING_COURSE');
      assert.ok(negFinding, 'Should detect missing negative course');
      assert.equal(negFinding.severity, 'WARNING');
      assert.equal(negFinding.count, 1);
      assert.deepEqual(negFinding.sample, ['NON_EXISTENT_300']);
      assert.deepEqual(negFinding.items, ['NON_EXISTENT_300']);
    });

    it('returns every unmatched Area and negative rule for a full preview', () => {
      const areas = Array.from({ length: 12 }, (_, index) => ({
        area: `Unmatched Area ${index + 1}`,
        batch: 'UGLE2026',
      }));
      const negativeRules = Array.from({ length: 12 }, (_, index) => `MISSING${index + 1}`);
      const findings = evaluateReadiness({
        annexureCount: 20,
        scopeSummary: [{ batch: 'UGLE2026', total_students: 100 }],
        annexureAreas: areas,
        negativeRuleCourses: negativeRules,
        annexureCourseCodes: new Set(),
        priorCycle: { id: 1 },
      });

      const unmatched = findings.find(f => f.code === 'UNMATCHED_AREA');
      const missingRules = findings.find(f => f.code === 'NEGATIVE_RULES_MISSING_COURSE');
      assert.equal(unmatched.sample.length, 10);
      assert.equal(unmatched.items.length, 12);
      assert.equal(missingRules.sample.length, 10);
      assert.equal(missingRules.items.length, 12);
    });
  });

  describe('Config Validation for Allocation', () => {
    it('accepts valid allocation config', () => {
      const valid = {
        ...DEFAULT_CONFIG,
        allocation: {
          batches: ['UGLE2026', 'UGLE2027'],
          academicYear: '2027-28',
          attributeRules: {
            mandatory: ['Core', 'Foundation Core'],
            elective: ['Elective'],
          },
          batchWideCategories: ['Foundation Core'],
          excludeCompleted: true,
          minTermCredits: { UG: 16, PG: 12 },
        },
      };

      const result = validateConfig(valid);
      assert.deepEqual(result.allocation.batches, ['UGLE2026', 'UGLE2027']);
    });

    it('rejects invalid allocation batches or attribute rules', () => {
      assert.throws(
        () => validateConfig({ allocation: { batches: 'not-an-array' } }),
        /allocation\.batches must be an array/
      );

      assert.throws(
        () => validateConfig({ allocation: { attributeRules: { mandatory: 'not-an-array' } } }),
        /allocation\.attributeRules\.mandatory must be an array/
      );

      assert.throws(
        () => validateConfig({ allocation: { excludeCompleted: 'yes' } }),
        /allocation\.excludeCompleted must be a boolean/
      );
    });
  });
});
