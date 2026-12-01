'use strict';
// Year-1 blueprint: the first-year allocation map is stored once and copied forward to each new first-year batch
// until that batch's own Annexure arrives (Annexure is usually updated later in the year).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  familyOfBatch,
  blueprintToAnnexureRows,
  needsBlueprint,
  shouldCapture,
  BLUEPRINT_CODE_PREFIX,
} = require('../year1Blueprint');

const bp = (over = {}) => ({
  family: 'UGLE', semester: 'Sem 1/2', course_code: 'ENGL101', course_title: 'Academic Writing', credits: 3,
  attribute: 'Foundation Core', category: 'Foundation Core', area: 'Foundation', department: 'Humanities',
  short_name: 'FC', capacity: 40, year: '1', course_type: null, sessions: null, code: 'A1', ...over,
});

describe('familyOfBatch', () => {
  it('strips the intake year from a batch code', () => {
    assert.equal(familyOfBatch('UGLE2026'), 'UGLE');
    assert.equal(familyOfBatch('bdes2027'), 'BDES');
    assert.equal(familyOfBatch('PGPEI2027'), 'PGPEI');
    assert.equal(familyOfBatch(' MSC2026 '), 'MSC');
  });
  it('returns null for blanks or codes without a year', () => {
    assert.equal(familyOfBatch(''), null);
    assert.equal(familyOfBatch(null), null);
    assert.equal(familyOfBatch('2026'), null);
  });
});

describe('blueprintToAnnexureRows', () => {
  it('re-targets blueprint rows to the new batch and academic year and marks them as blueprint', () => {
    const rows = blueprintToAnnexureRows([bp(), bp({ course_code: 'MATH101' })], { targetBatch: 'UGLE2027', academicYear: '2027-28' });
    assert.equal(rows.length, 2);
    for (const r of rows) {
      assert.equal(r.batch, 'UGLE2027');
      assert.equal(r.academic_year, '2027-28');
      assert.ok(r.code.startsWith(BLUEPRINT_CODE_PREFIX), 'blueprint copies are recognisable by their code');
      assert.equal(r.year, '1');
    }
    assert.deepEqual(rows.map(r => r.course_code), ['ENGL101', 'MATH101']);
  });
  it('gives every copy its own unique code (Annexure codes must be unique)', () => {
    const rows = blueprintToAnnexureRows([bp({ code: 'A1' }), bp({ course_code: 'MATH101', code: 'A1' })], { targetBatch: 'UGLE2027', academicYear: '2027-28' });
    assert.equal(new Set(rows.map(r => r.code)).size, 2);
    assert.ok(rows[0].code.includes('UGLE2027') && rows[0].code.includes('2027-28'));
  });
  it('keeps every allocation-relevant field untouched', () => {
    const [r] = blueprintToAnnexureRows([bp()], { targetBatch: 'UGLE2027', academicYear: '2027-28' });
    for (const k of ['semester', 'course_code', 'course_title', 'credits', 'attribute', 'category', 'area', 'department', 'short_name', 'capacity']) {
      assert.equal(r[k], bp()[k], k);
    }
  });
  it('drops duplicate blueprint rows for the same semester/course/category/area', () => {
    const rows = blueprintToAnnexureRows([bp(), bp()], { targetBatch: 'UGLE2027', academicYear: '2027-28' });
    assert.equal(rows.length, 1);
  });
});

describe('needsBlueprint', () => {
  it('is true for a year-1 batch with no Annexure rows of its own for the academic year', () => {
    assert.equal(needsBlueprint({ cohortYear: 1, ownAnnexureRows: 0 }), true);
  });
  it('is false once the batch has its own Annexure rows (blueprint rows do not count)', () => {
    assert.equal(needsBlueprint({ cohortYear: 1, ownAnnexureRows: 12 }), false);
  });
  it('is false for batches past their first year: those always come from the Annexure', () => {
    assert.equal(needsBlueprint({ cohortYear: 2, ownAnnexureRows: 0 }), false);
    assert.equal(needsBlueprint({ cohortYear: 4, ownAnnexureRows: 0 }), false);
  });
});

describe('shouldCapture', () => {
  it('captures when there is no earlier blueprint', () => {
    assert.equal(shouldCapture({ newRows: 40, largestExistingRows: 0 }), true);
  });
  it('captures a complete (or larger) first-year Annexure', () => {
    assert.equal(shouldCapture({ newRows: 469, largestExistingRows: 469 }), true);
    assert.equal(shouldCapture({ newRows: 520, largestExistingRows: 469 }), true);
  });
  it('ignores a partial Annexure load (under half of the existing blueprint) so the blueprint is not degraded', () => {
    assert.equal(shouldCapture({ newRows: 1, largestExistingRows: 469 }), false);
    assert.equal(shouldCapture({ newRows: 200, largestExistingRows: 469 }), false);
  });
  it('still captures a modest shrink (a few courses retired)', () => {
    assert.equal(shouldCapture({ newRows: 300, largestExistingRows: 469 }), true);
  });
});
