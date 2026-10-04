// server/service/planning/__tests__/facultyAssign.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { planAssignment, normalizeEmploymentType } = require('../facultyAssign');

// Mock faculty Linker and DB lookup
const mockFacultyMap = new Map([
  [101, { id: 101, name: 'Dr. Jane Doe', regular_visiting: 'Regular', active: 'yes' }],
  [102, { id: 102, name: 'Prof. John Smith', regular_visiting: 'Visiting', active: 'yes' }],
  [103, { id: 103, name: 'Inactive Guy', regular_visiting: 'Visiting', active: 'no' }],
]);

const mockLinker = {
  link(name) {
    const lower = String(name).toLowerCase();
    if (lower.includes('jane')) return { faculty_id: 101, confidence: 'EXACT' };
    if (lower.includes('ambiguous')) return { faculty_id: null, confidence: 'AMBIGUOUS' };
    return { faculty_id: null, confidence: 'NONE' };
  },
};

const defaultCtx = {
  config: { employment_types: ['Regular', 'Visiting', 'Adjunct', 'Academic Specialist'] },
  facultyById: mockFacultyMap,
  facultyLinker: mockLinker,
};

// 25+ table driven test cases for planAssignment
const CASES = [
  // 1. TBD assignment
  {
    name: 'TBD assignment creates clean TBD primary',
    current: { credits: 3 },
    body: { primary: { is_tbd: true } },
    check(res) {
      assert.equal(res.targetPrimary.is_tbd, true);
      assert.equal(res.targetPrimary.name_raw, 'TBD');
      assert.equal(res.targetPrimary.faculty_id, null);
      assert.equal(res.targetPrimary.credits, 3);
    },
  },
  // 2. faculty_id populates name and default employment_type
  {
    name: 'faculty_id loads name and regular_visiting as default employment_type',
    current: { credits: 3 },
    body: { primary: { faculty_id: 101 } },
    check(res) {
      assert.equal(res.targetPrimary.faculty_id, 101);
      assert.equal(res.targetPrimary.name_raw, 'Dr. Jane Doe');
      assert.equal(res.targetPrimary.employment_type, 'Regular');
      assert.equal(res.targetPrimary.credits, 3);
    },
  },
  // 3. Inactive faculty emits INACTIVE_FACULTY warning
  {
    name: 'Inactive faculty emits INACTIVE_FACULTY warning',
    current: { credits: 3 },
    body: { primary: { faculty_id: 103 } },
    check(res) {
      assert.ok(res.warnings.includes('INACTIVE_FACULTY'));
    },
  },
  // 4. Missing faculty_id returns 400 FACULTY_NOT_FOUND
  {
    name: 'Non-existent faculty_id returns 400 FACULTY_NOT_FOUND',
    current: { credits: 3 },
    body: { primary: { faculty_id: 999 } },
    errCode: 'FACULTY_NOT_FOUND',
  },
  // 5. Name only with exact match links faculty_id
  {
    name: 'Name only with confident linker match links faculty_id',
    current: { credits: 3 },
    body: { primary: { name_raw: 'Jane Doe' } },
    check(res) {
      assert.equal(res.targetPrimary.faculty_id, 101);
    },
  },
  // 6. Name only with unlinked match adds UNLINKED_NAME warning
  {
    name: 'Name only with no match adds UNLINKED_NAME warning',
    current: { credits: 3 },
    body: { primary: { name_raw: 'Unlinked Visitor' } },
    check(res) {
      assert.equal(res.targetPrimary.faculty_id, null);
      assert.ok(res.warnings.includes('UNLINKED_NAME'));
    },
  },
  // 7. Ambiguous name adds AMBIGUOUS_NAME warning
  {
    name: 'Ambiguous name adds AMBIGUOUS_NAME warning',
    current: { credits: 3 },
    body: { primary: { name_raw: 'Ambiguous Faculty' } },
    check(res) {
      assert.ok(res.warnings.includes('AMBIGUOUS_NAME'));
    },
  },
  // 8. SF derivation: C=3, PF=2, SF omitted -> derived SF = 1
  {
    name: 'C=3, PF=2, SF credits omitted -> derived SF = 1',
    current: { credits: 3 },
    body: {
      primary: { faculty_id: 101, credits: 2 },
      secondary: { faculty_id: 102 },
    },
    check(res) {
      assert.equal(res.targetPrimary.credits, 2);
      assert.equal(res.targetSecondary.credits, 1);
    },
  },
  // 9. PF derivation: C=3, PF omitted, SF=1 -> derived PF = 2
  {
    name: 'C=3, PF credits omitted, SF=1 -> derived PF = 2',
    current: { credits: 3 },
    body: {
      primary: { faculty_id: 101 },
      secondary: { faculty_id: 102, credits: 1 },
    },
    check(res) {
      assert.equal(res.targetPrimary.credits, 2);
      assert.equal(res.targetSecondary.credits, 1);
    },
  },
  // 10. Both credits omitted with SF present -> 400 CREDITS_REQUIRED
  {
    name: 'Both PF and SF credits omitted -> 400 CREDITS_REQUIRED',
    current: { credits: 3 },
    body: {
      primary: { faculty_id: 101 },
      secondary: { faculty_id: 102 },
    },
    errCode: 'CREDITS_REQUIRED',
  },
  // 11. Invalid credit step 0.25 rejected -> 400 VALIDATION
  {
    name: 'Credits not a multiple of 0.5 (0.25) -> 400 VALIDATION',
    current: { credits: 3 },
    body: { primary: { faculty_id: 101, credits: 0.25 } },
    errCode: 'VALIDATION',
  },
  // 12. Negative credits rejected -> 400 VALIDATION
  {
    name: 'Negative credits -> 400 VALIDATION',
    current: { credits: 3 },
    body: { primary: { faculty_id: 101, credits: -1 } },
    errCode: 'VALIDATION',
  },
  // 13. Credits exceeding course credits C rejected -> 400 VALIDATION
  {
    name: 'Credits exceeding C=3 -> 400 VALIDATION',
    current: { credits: 3 },
    body: { primary: { faculty_id: 101, credits: 4 } },
    errCode: 'VALIDATION',
  },
  // 14. Same faculty by ID for PF and SF -> 400 SAME_FACULTY
  {
    name: 'Same faculty by ID for PF and SF -> 400 SAME_FACULTY',
    current: { credits: 3 },
    body: {
      primary: { faculty_id: 101, credits: 2 },
      secondary: { faculty_id: 101, credits: 1 },
    },
    errCode: 'SAME_FACULTY',
  },
  // 15. Same faculty by normalized name for PF and SF -> 400 SAME_FACULTY
  {
    name: 'Same faculty by normalized name for PF and SF -> 400 SAME_FACULTY',
    current: { credits: 3 },
    body: {
      primary: { name_raw: 'Dr. Jane Doe', credits: 2 },
      secondary: { name_raw: 'Jane Doe', credits: 1 },
    },
    errCode: 'SAME_FACULTY',
  },
  // 16. SF without PF -> 422 SF_REQUIRES_PF
  {
    name: 'Secondary assigned without primary -> 422 SF_REQUIRES_PF',
    current: { credits: 3 },
    body: {
      primary: null,
      secondary: { faculty_id: 102, credits: 1 },
    },
    errCode: 'SF_REQUIRES_PF',
  },
  // 17. SF with TBD PF -> 422 SF_REQUIRES_PF
  {
    name: 'Secondary assigned with TBD primary -> 422 SF_REQUIRES_PF',
    current: { credits: 3 },
    body: {
      primary: { is_tbd: true, credits: 2 },
      secondary: { faculty_id: 102, credits: 1 },
    },
    errCode: 'SF_REQUIRES_PF',
  },
  // 18. Removing PF while SF exists -> 422 SF_REQUIRES_PF
  {
    name: 'Removing PF while current SF exists -> 422 SF_REQUIRES_PF',
    current: {
      credits: 3,
      currentPrimary: { faculty_id: 101, credits: 2 },
      currentSecondary: { faculty_id: 102, credits: 1 },
    },
    body: { primary: null },
    errCode: 'SF_REQUIRES_PF',
  },
  // 19. Removing PF and SF together -> OK
  {
    name: 'Removing PF and SF together in same request -> OK',
    current: {
      credits: 3,
      currentPrimary: { faculty_id: 101, credits: 2 },
      currentSecondary: { faculty_id: 102, credits: 1 },
    },
    body: { primary: null, secondary: null },
    check(res) {
      assert.equal(res.targetPrimary, null);
      assert.equal(res.targetSecondary, null);
    },
  },
  // 20. is_new allowed with name_raw
  {
    name: 'is_new with raw name succeeds',
    current: { credits: 3 },
    body: { primary: { name_raw: 'New Guest Lecturer', is_new: true, employment_type: 'Visiting' } },
    check(res) {
      assert.equal(res.targetPrimary.is_new, true);
      assert.equal(res.targetPrimary.name_raw, 'New Guest Lecturer');
    },
  },
  // 21. is_new with faculty_id rejected -> 400 VALIDATION
  {
    name: 'is_new with faculty_id rejected -> 400 VALIDATION',
    current: { credits: 3 },
    body: { primary: { faculty_id: 101, is_new: true } },
    errCode: 'VALIDATION',
  },
  // 22. Valid employment_type passes
  {
    name: 'Valid employment_type passes',
    current: { credits: 3 },
    body: { primary: { faculty_id: 101, employment_type: 'Adjunct' } },
    check(res) {
      assert.equal(res.targetPrimary.employment_type, 'Adjunct');
    },
  },
  // 23. Invalid employment_type rejected -> 400 VALIDATION
  {
    name: 'Invalid employment_type rejected -> 400 VALIDATION',
    current: { credits: 3 },
    body: { primary: { faculty_id: 101, employment_type: 'Intern' } },
    errCode: 'VALIDATION',
  },
  // 24. Remark updating
  {
    name: 'Remark trimming and setting',
    current: { credits: 3 },
    body: { primary: { faculty_id: 101 }, remark: '  Schedule: Mon-Wed  ' },
    check(res) {
      assert.equal(res.remark, 'Schedule: Mon-Wed');
    },
  },
  // 25. Removing secondary cleanly
  {
    name: 'Setting secondary to null removes it',
    current: {
      credits: 3,
      currentPrimary: { faculty_id: 101, credits: 2 },
      currentSecondary: { faculty_id: 102, credits: 1 },
    },
    body: { secondary: null },
    check(res) {
      assert.equal(res.targetSecondary, null);
    },
  },
];

test('facultyAssign: planAssignment runs table-driven test suite (25 cases)', () => {
  for (const tc of CASES) {
    const res = planAssignment(tc.current, tc.body, defaultCtx);
    if (tc.errCode) {
      assert.ok(res.error, `Expected error for "${tc.name}" but succeeded`);
      assert.equal(res.error.code, tc.errCode, `Error code mismatch for "${tc.name}"`);
    } else {
      assert.ok(!res.error, `Expected success for "${tc.name}" but got error: ${res.error?.message}`);
      if (tc.check) {
        tc.check(res);
      }
    }
  }
});

test('facultyAssign: normalizeEmploymentType handles variants and aliases', () => {
  assert.equal(normalizeEmploymentType('regular'), 'Regular');
  assert.equal(normalizeEmploymentType('Permanent'), 'Regular');
  assert.equal(normalizeEmploymentType('visiting faculty'), 'Visiting');
  assert.equal(normalizeEmploymentType('adjunct'), 'Adjunct');
  assert.equal(normalizeEmploymentType('Specialist'), 'Academic Specialist');
  assert.equal(normalizeEmploymentType(null), null);
});
