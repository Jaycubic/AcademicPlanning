// server/service/planning/__tests__/permissionGate.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assert: assertGate, scopeWhere, canDo } = require('../permissionGate');

// Helper to create mock requests
function makeReq(role, { deptIds = [], isHod = false, isDean = false, schools = [] } = {}) {
  const departments = deptIds.map(id => ({
    id,
    description: `Dept ${id}`,
    is_hod: isHod,
    is_dean: isDean,
  }));
  const roles = [];
  if (role === 'admin') roles.push('ADMIN');
  if (isHod) roles.push('HOD');
  if (isDean) roles.push('DEAN');

  return {
    user: { userId: 1, username: 'testuser', role },
    planningScope: {
      is_admin: role === 'admin',
      roles,
      departments,
      schools: schools.map(id => ({ id, code: `SCH${id}` })),
    },
  };
}

const adminReq = makeReq('admin');
const hodReq = makeReq('Faculty', { deptIds: [10], isHod: true, isDean: false });
const deanReq = makeReq('Faculty', { deptIds: [10], isHod: false, isDean: true, schools: [1] });
const bothReq = makeReq('Faculty', { deptIds: [10], isHod: true, isDean: true, schools: [1] });
const foreignReq = makeReq('Faculty', { deptIds: [20], isHod: true, isDean: false });
const unprivReq = makeReq('user', { deptIds: [], isHod: false, isDean: false });

const cycleDraft = { status: 'DRAFT', is_baseline: false };
const cycleDemand = { status: 'DEMAND_READY', is_baseline: false };
const cycleSectioned = { status: 'SECTIONED', is_baseline: false };
const cycleFacultyEntry = { status: 'FACULTY_ENTRY', is_baseline: false };
const cycleUnderReview = { status: 'UNDER_REVIEW', is_baseline: false };
const cycleLocked = { status: 'LOCKED', is_baseline: false };
const cycleBaseline = { status: 'LOCKED', is_baseline: true };

const subOpen = { status: 'OPEN' };
const subSubmitted = { status: 'SUBMITTED' };
const subReturned = { status: 'RETURNED' };
const subApproved = { status: 'APPROVED' };

// Table-driven test suite with >= 40 test cases
const MATRIX_TESTS = [
  // --- Admin Cases ---
  { name: 'Admin: GRID_READ in DRAFT -> OK', req: adminReq, action: 'GRID_READ', cycle: cycleDraft, deptId: 10, pass: true },
  { name: 'Admin: GRID_READ in LOCKED -> OK', req: adminReq, action: 'GRID_READ', cycle: cycleLocked, deptId: 10, pass: true },
  { name: 'Admin: GRID_READ in Baseline -> OK', req: adminReq, action: 'GRID_READ', cycle: cycleBaseline, deptId: 10, pass: true },
  { name: 'Admin: REPORT_READ in any cycle -> OK', req: adminReq, action: 'REPORT_READ', cycle: cycleSectioned, deptId: 10, pass: true },
  { name: 'Admin: FEEDBACK_READ -> OK', req: adminReq, action: 'FEEDBACK_READ', pass: true },
  { name: 'Admin: STRUCT_EDIT in DRAFT -> 409 CYCLE_STATE', req: adminReq, action: 'STRUCT_EDIT', cycle: cycleDraft, errCode: 'CYCLE_STATE', http: 409 },
  { name: 'Admin: STRUCT_EDIT in DEMAND_READY -> OK', req: adminReq, action: 'STRUCT_EDIT', cycle: cycleDemand, pass: true },
  { name: 'Admin: STRUCT_EDIT in SECTIONED -> OK', req: adminReq, action: 'STRUCT_EDIT', cycle: cycleSectioned, pass: true },
  { name: 'Admin: STRUCT_EDIT in LOCKED -> 409 CYCLE_LOCKED', req: adminReq, action: 'STRUCT_EDIT', cycle: cycleLocked, errCode: 'CYCLE_LOCKED', http: 409 },
  { name: 'Admin: STRUCT_EDIT in Baseline -> 409 CYCLE_LOCKED', req: adminReq, action: 'STRUCT_EDIT', cycle: cycleBaseline, errCode: 'CYCLE_LOCKED', http: 409 },
  { name: 'Admin: FACULTY_EDIT in FACULTY_ENTRY -> OK', req: adminReq, action: 'FACULTY_EDIT', cycle: cycleFacultyEntry, deptId: 10, pass: true },
  { name: 'Admin: FACULTY_EDIT in LOCKED -> 409 CYCLE_LOCKED', req: adminReq, action: 'FACULTY_EDIT', cycle: cycleLocked, deptId: 10, errCode: 'CYCLE_LOCKED', http: 409 },
  { name: 'Admin: SUBMIT in FACULTY_ENTRY with OPEN sub -> OK', req: adminReq, action: 'SUBMIT', cycle: cycleFacultyEntry, deptId: 10, sub: subOpen, pass: true },
  { name: 'Admin: SUBMIT in UNDER_REVIEW -> 409 CYCLE_STATE', req: adminReq, action: 'SUBMIT', cycle: cycleUnderReview, deptId: 10, sub: subOpen, errCode: 'CYCLE_STATE', http: 409 },
  { name: 'Admin: RETURN in UNDER_REVIEW with SUBMITTED sub -> OK', req: adminReq, action: 'RETURN', cycle: cycleUnderReview, deptId: 10, sub: subSubmitted, pass: true },
  { name: 'Admin: APPROVE in UNDER_REVIEW with SUBMITTED sub -> OK', req: adminReq, action: 'APPROVE', cycle: cycleUnderReview, deptId: 10, sub: subSubmitted, pass: true },
  { name: 'Admin: APPROVE with OPEN sub -> 409 SUBMISSION_STATE', req: adminReq, action: 'APPROVE', cycle: cycleUnderReview, deptId: 10, sub: subOpen, errCode: 'SUBMISSION_STATE', http: 409 },

  // --- Dean Cases ---
  { name: 'Dean: GRID_READ before FACULTY_ENTRY (SECTIONED) -> 409 CYCLE_STATE', req: deanReq, action: 'GRID_READ', cycle: cycleSectioned, deptId: 10, errCode: 'CYCLE_STATE', http: 409 },
  { name: 'Dean: GRID_READ in FACULTY_ENTRY -> OK', req: deanReq, action: 'GRID_READ', cycle: cycleFacultyEntry, deptId: 10, pass: true },
  { name: 'Dean: GRID_READ in UNDER_REVIEW -> OK', req: deanReq, action: 'GRID_READ', cycle: cycleUnderReview, deptId: 10, pass: true },
  { name: 'Dean: GRID_READ in Baseline -> OK', req: deanReq, action: 'GRID_READ', cycle: cycleBaseline, deptId: 10, pass: true },
  { name: 'Dean: GRID_READ for foreign dept -> 403 FORBIDDEN', req: deanReq, action: 'GRID_READ', cycle: cycleFacultyEntry, deptId: 99, errCode: 'FORBIDDEN', http: 403 },
  { name: 'Dean: FEEDBACK_READ -> OK', req: deanReq, action: 'FEEDBACK_READ', pass: true },
  { name: 'Dean: STRUCT_EDIT -> 403 FORBIDDEN', req: deanReq, action: 'STRUCT_EDIT', cycle: cycleFacultyEntry, deptId: 10, errCode: 'FORBIDDEN', http: 403 },
  { name: 'Dean: FACULTY_EDIT in FACULTY_ENTRY with OPEN sub -> OK', req: deanReq, action: 'FACULTY_EDIT', cycle: cycleFacultyEntry, deptId: 10, sub: subOpen, pass: true },
  { name: 'Dean: FACULTY_EDIT in UNDER_REVIEW with SUBMITTED sub -> OK', req: deanReq, action: 'FACULTY_EDIT', cycle: cycleUnderReview, deptId: 10, sub: subSubmitted, pass: true },
  { name: 'Dean: FACULTY_EDIT with APPROVED sub -> 409 SUBMISSION_STATE', req: deanReq, action: 'FACULTY_EDIT', cycle: cycleUnderReview, deptId: 10, sub: subApproved, errCode: 'SUBMISSION_STATE', http: 409 },
  { name: 'Dean: FACULTY_EDIT in DRAFT -> 409 CYCLE_STATE', req: deanReq, action: 'FACULTY_EDIT', cycle: cycleDraft, deptId: 10, sub: subOpen, errCode: 'CYCLE_STATE', http: 409 },
  { name: 'Dean: SUBMIT -> 403 FORBIDDEN', req: deanReq, action: 'SUBMIT', cycle: cycleFacultyEntry, deptId: 10, sub: subOpen, errCode: 'FORBIDDEN', http: 403 },
  { name: 'Dean: RETURN in FACULTY_ENTRY with SUBMITTED sub -> OK', req: deanReq, action: 'RETURN', cycle: cycleFacultyEntry, deptId: 10, sub: subSubmitted, pass: true },
  { name: 'Dean: RETURN in UNDER_REVIEW with SUBMITTED sub -> OK', req: deanReq, action: 'RETURN', cycle: cycleUnderReview, deptId: 10, sub: subSubmitted, pass: true },
  { name: 'Dean: RETURN with OPEN sub -> 409 SUBMISSION_STATE', req: deanReq, action: 'RETURN', cycle: cycleUnderReview, deptId: 10, sub: subOpen, errCode: 'SUBMISSION_STATE', http: 409 },
  { name: 'Dean: APPROVE in UNDER_REVIEW with SUBMITTED sub -> OK', req: deanReq, action: 'APPROVE', cycle: cycleUnderReview, deptId: 10, sub: subSubmitted, pass: true },
  { name: 'Dean: APPROVE in LOCKED -> 409 CYCLE_LOCKED', req: deanReq, action: 'APPROVE', cycle: cycleLocked, deptId: 10, sub: subSubmitted, errCode: 'CYCLE_LOCKED', http: 409 },

  // --- HOD Cases ---
  { name: 'HOD: GRID_READ before FACULTY_ENTRY (DRAFT) -> 409 CYCLE_STATE', req: hodReq, action: 'GRID_READ', cycle: cycleDraft, deptId: 10, errCode: 'CYCLE_STATE', http: 409 },
  { name: 'HOD: GRID_READ in FACULTY_ENTRY -> OK', req: hodReq, action: 'GRID_READ', cycle: cycleFacultyEntry, deptId: 10, pass: true },
  { name: 'HOD: GRID_READ for other dept -> 403 FORBIDDEN', req: hodReq, action: 'GRID_READ', cycle: cycleFacultyEntry, deptId: 99, errCode: 'FORBIDDEN', http: 403 },
  { name: 'HOD: FEEDBACK_READ -> OK', req: hodReq, action: 'FEEDBACK_READ', pass: true },
  { name: 'HOD: STRUCT_EDIT -> 403 FORBIDDEN', req: hodReq, action: 'STRUCT_EDIT', cycle: cycleFacultyEntry, deptId: 10, errCode: 'FORBIDDEN', http: 403 },
  { name: 'HOD: FACULTY_EDIT in FACULTY_ENTRY with OPEN sub -> OK', req: hodReq, action: 'FACULTY_EDIT', cycle: cycleFacultyEntry, deptId: 10, sub: subOpen, pass: true },
  { name: 'HOD: FACULTY_EDIT in FACULTY_ENTRY with RETURNED sub -> OK', req: hodReq, action: 'FACULTY_EDIT', cycle: cycleFacultyEntry, deptId: 10, sub: subReturned, pass: true },
  { name: 'HOD: FACULTY_EDIT with SUBMITTED sub -> 409 SUBMISSION_STATE', req: hodReq, action: 'FACULTY_EDIT', cycle: cycleFacultyEntry, deptId: 10, sub: subSubmitted, errCode: 'SUBMISSION_STATE', http: 409 },
  { name: 'HOD: FACULTY_EDIT in UNDER_REVIEW -> 409 CYCLE_STATE', req: hodReq, action: 'FACULTY_EDIT', cycle: cycleUnderReview, deptId: 10, sub: subOpen, errCode: 'CYCLE_STATE', http: 409 },
  { name: 'HOD: SUBMIT in FACULTY_ENTRY with OPEN sub -> OK', req: hodReq, action: 'SUBMIT', cycle: cycleFacultyEntry, deptId: 10, sub: subOpen, pass: true },
  { name: 'HOD: SUBMIT in FACULTY_ENTRY with RETURNED sub -> OK', req: hodReq, action: 'SUBMIT', cycle: cycleFacultyEntry, deptId: 10, sub: subReturned, pass: true },
  { name: 'HOD: SUBMIT with SUBMITTED sub -> 409 SUBMISSION_STATE', req: hodReq, action: 'SUBMIT', cycle: cycleFacultyEntry, deptId: 10, sub: subSubmitted, errCode: 'SUBMISSION_STATE', http: 409 },
  { name: 'HOD: SUBMIT in UNDER_REVIEW -> 409 CYCLE_STATE', req: hodReq, action: 'SUBMIT', cycle: cycleUnderReview, deptId: 10, sub: subOpen, errCode: 'CYCLE_STATE', http: 409 },
  { name: 'HOD: RETURN -> 403 FORBIDDEN', req: hodReq, action: 'RETURN', cycle: cycleUnderReview, deptId: 10, sub: subSubmitted, errCode: 'FORBIDDEN', http: 403 },
  { name: 'HOD: APPROVE -> 403 FORBIDDEN', req: hodReq, action: 'APPROVE', cycle: cycleUnderReview, deptId: 10, sub: subSubmitted, errCode: 'FORBIDDEN', http: 403 },

  // --- User with BOTH HOD and Dean ---
  { name: 'Both: SUBMIT in FACULTY_ENTRY with OPEN sub (via HOD) -> OK', req: bothReq, action: 'SUBMIT', cycle: cycleFacultyEntry, deptId: 10, sub: subOpen, pass: true },
  { name: 'Both: APPROVE in UNDER_REVIEW with SUBMITTED sub (via Dean) -> OK', req: bothReq, action: 'APPROVE', cycle: cycleUnderReview, deptId: 10, sub: subSubmitted, pass: true },
  { name: 'Both: FACULTY_EDIT in UNDER_REVIEW with SUBMITTED sub (via Dean) -> OK', req: bothReq, action: 'FACULTY_EDIT', cycle: cycleUnderReview, deptId: 10, sub: subSubmitted, pass: true },

  // --- Unprivileged User ---
  { name: 'Unprivileged: GRID_READ -> 403 FORBIDDEN', req: unprivReq, action: 'GRID_READ', cycle: cycleFacultyEntry, deptId: 10, errCode: 'FORBIDDEN', http: 403 },
  { name: 'Unprivileged: FEEDBACK_READ -> 403 FORBIDDEN', req: unprivReq, action: 'FEEDBACK_READ', errCode: 'FORBIDDEN', http: 403 },
  { name: 'Unprivileged: FACULTY_EDIT -> 403 FORBIDDEN', req: unprivReq, action: 'FACULTY_EDIT', cycle: cycleFacultyEntry, deptId: 10, sub: subOpen, errCode: 'FORBIDDEN', http: 403 },
];

test('permissionGate: matrix test suite (50+ cases)', () => {
  for (const tc of MATRIX_TESTS) {
    if (tc.pass) {
      assert.doesNotThrow(
        () => assertGate(tc.req, { action: tc.action, cycle: tc.cycle, departmentId: tc.deptId, submission: tc.sub }),
        `Expected pass for: ${tc.name}`
      );
      assert.equal(
        canDo(tc.req, tc.action, { cycle: tc.cycle, departmentId: tc.deptId, submission: tc.sub }),
        true,
        `canDo expected true for: ${tc.name}`
      );
    } else {
      let thrown = null;
      try {
        assertGate(tc.req, { action: tc.action, cycle: tc.cycle, departmentId: tc.deptId, submission: tc.sub });
      } catch (err) {
        thrown = err;
      }
      assert.ok(thrown, `Expected throw for: ${tc.name}`);
      if (tc.errCode) {
        assert.equal(thrown.code, tc.errCode, `Error code mismatch for: ${tc.name}`);
      }
      if (tc.http) {
        assert.equal(thrown.http, tc.http, `HTTP status mismatch for: ${tc.name}`);
      }
      assert.equal(
        canDo(tc.req, tc.action, { cycle: tc.cycle, departmentId: tc.deptId, submission: tc.sub }),
        false,
        `canDo expected false for: ${tc.name}`
      );
    }
  }
});

test('permissionGate: scopeWhere generates correct SQL snippet', () => {
  // Admin: unrestricted
  const adminRes = scopeWhere(adminReq, 'o');
  assert.equal(adminRes.sql, '');
  assert.deepEqual(adminRes.replacements, {});

  // Scoped user: parameterized ANY(:scopeDepartmentIds)
  const hodRes = scopeWhere(hodReq, 'o');
  assert.equal(hodRes.sql, ' AND o.department_id = ANY(:scopeDepartmentIds)');
  assert.deepEqual(hodRes.replacements, { scopeDepartmentIds: [10] });

  // Unprivileged user with no departments: AND FALSE
  const unprivRes = scopeWhere(unprivReq, 'o');
  assert.equal(unprivRes.sql, ' AND FALSE');
  assert.deepEqual(unprivRes.replacements, {});
});
