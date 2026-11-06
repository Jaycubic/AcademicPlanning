'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  buildAllocationInsertSql,
  buildAllocationYearMismatchCleanupSql,
} = require('../allocationSql');

describe('Allocation SQL', () => {
  it('uses Salesforce audit profiles and always excludes enrolled/completed courses', () => {
    const { sql, replacements } = buildAllocationInsertSql({
      cycleId: 1,
      runId: 2,
      academicYear: '2025-26',
      batches: ['UGLE2023'],
    });

    assert.match(sql, /app\.degreeprogressaudit/);
    assert.match(sql, /app\.pg_degree_progress_audit/);
    assert.match(sql, /audit\.major/);
    assert.match(sql, /audit\.minor/);
    assert.match(sql, /discipline_description/);
    assert.match(sql, /UNDECLARED MINOR/);
    assert.match(sql, /a\.area/);
    assert.match(sql, /ON [^\n]*a\.area[^\n]*s\.major/);
    assert.match(sql, /ON [^\n]*a\.area[^\n]*s\.secondary_major/);
    assert.match(sql, /ON [^\n]*a\.area[^\n]*s\.minor/);
    assert.doesNotMatch(sql, /ON [^\n]*a\.department[^\n]*s\.(major|secondary_major|minor)/);
    assert.match(sql, /source_priority ASC/);
    assert.match(sql, /a\.batch IN \(:batches\)/);
    assert.match(sql, /app\.batch_academic_years/);
    assert.match(sql, /app\.pg_academic_years/);
    assert.match(sql, /jsonb_array_elements_text/);
    assert.equal((sql.match(/standing\.cohort_year/g) || []).length, 4);
    assert.match(sql, /a\.year/);
    assert.match(sql, /:longAcademicYear/);
    assert.match(sql, /UPPER\(TRIM\(COALESCE\(a\.attribute, ''\)\)\) IN \(:mandatoryAttributes\)/);
    assert.doesNotMatch(sql, /ANY\(:/);
    assert.match(sql, /'COMPLETED', 'ENROLLED'/);
    assert.doesNotMatch(sql, /:excludeCompleted/);
    assert.deepEqual(replacements, {
      cycleId: 1,
      runId: 2,
      academicYear: '2025-26',
      longAcademicYear: '2025-2026',
      batches: ['UGLE2023'],
      mandatoryAttributes: ['CORE', 'CAPSTONE', 'FOUNDATION CORE'],
    });
  });

  it('removes previously allocated Annexure rows with missing or mismatched year', () => {
    const { sql, replacements } = buildAllocationYearMismatchCleanupSql({
      cycleId: 1,
      academicYear: '2025-26',
      batches: ['UGLE2023'],
    });

    assert.match(sql, /IS DISTINCT FROM standing\.cohort_year/);
    assert.match(sql, /Annexure year does not match batch academic year/);
    assert.match(sql, /allocation\.status <> 'REMOVED'/);
    assert.deepEqual(replacements, {
      cycleId: 1,
      academicYear: '2025-26',
      longAcademicYear: '2025-2026',
      batches: ['UGLE2023'],
    });
  });
});
