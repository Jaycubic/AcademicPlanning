// PG Liberal Education credits and PG Sports passes: enrolled courses count toward the requirement,
// and a student is flagged only when passed + enrolled still falls short (or when a course was failed).
const test = require('node:test');
const assert = require('node:assert');
const { liberalEdShortfalls, sportsShortfalls, isFinalYear } = require('../service/audit/pgRequirementProgress');

const row = (student_id, course_code, grade_result, credits_offered = 2, extra = {}) => ({
  student_id, student_name: `Student ${student_id}`, course_code, grade_result, credits_offered, grade: grade_result === 'Fail' ? 'F' : null, ...extra,
});

test('final year is any academic year after the batch start year', () => {
  assert.strictEqual(isFinalYear('PGB2025', '2025-2026'), false);
  assert.strictEqual(isFinalYear('PGB2025', '2026-2027'), true);
  assert.strictEqual(isFinalYear('PGC2025', '2026–27'), true);
});

test('liberal ed: a student who cannot reach 10 credits even with enrolled courses is flagged with the gap', () => {
  const rows = [row('A', 'PSYC104', 'Pass'), row('A', 'DESG105', 'Pass'), row('A', 'SOCY102', 'Pass'), row('A', 'FREN101', null)];
  const [f] = liberalEdShortfalls(rows, { requiredCredits: 10, finalYear: true });
  assert.strictEqual(f.student_id, 'A');
  assert.deepStrictEqual(f.missing_courses, ['2 credits (6 passed + 2 enrolled, 10 required)']);
  assert.deepStrictEqual(f.failed_courses, []);
});

test('liberal ed: passed + enrolled reaching 10 credits is not a shortfall', () => {
  const rows = [row('B', 'PSYC104', 'Pass'), row('B', 'DESG105', 'Pass'), row('B', 'SOCY102', 'Pass'), row('B', 'GRMN101', null), row('B', 'GRMN102', null)];
  assert.deepStrictEqual(liberalEdShortfalls(rows, { requiredCredits: 10, finalYear: true }), []);
});

test('liberal ed: a course listed twice counts once', () => {
  const rows = [row('C', 'PSYC104', 'Pass'), row('C', 'DESG105', 'Pass'), row('C', 'SOCY102', 'Pass'), row('C', 'ESPN101', null), row('C', 'PUBP102', null), row('C', 'PUBP102', null)];
  assert.deepStrictEqual(liberalEdShortfalls(rows, { requiredCredits: 10, finalYear: true }), []);
});

test('liberal ed: a failed course with no later pass is reported, and does not count toward credits', () => {
  const rows = [row('D', 'PSYC104', 'Fail'), row('D', 'DESG105', 'Fail'), row('D', 'SOCY102', 'Pass'), row('D', 'ESPN101', null)];
  const [f] = liberalEdShortfalls(rows, { requiredCredits: 10, finalYear: true });
  assert.deepStrictEqual(f.failed_courses.sort(), ['DESG105 (F)', 'PSYC104 (F)']);
  assert.deepStrictEqual(f.missing_courses, ['6 credits (2 passed + 2 enrolled, 10 required)']);
});

test('liberal ed: a retaken course that was passed clears the earlier fail', () => {
  const rows = [row('E', 'PSYC104', 'Fail'), row('E', 'PSYC104', 'Pass'), row('E', 'DESG105', 'Pass'), row('E', 'SOCY102', 'Pass'), row('E', 'GRMN101', null), row('E', 'GRMN102', null)];
  assert.deepStrictEqual(liberalEdShortfalls(rows, { requiredCredits: 10, finalYear: true }), []);
});

test('liberal ed: in the first year only failures are flagged, not the credit total', () => {
  const rows = [row('F', 'PSYC104', 'Pass'), row('G', 'PSYC104', 'Fail')];
  const out = liberalEdShortfalls(rows, { requiredCredits: 10, finalYear: false });
  assert.deepStrictEqual(out.map((f) => f.student_id), ['G']);
  assert.deepStrictEqual(out[0].missing_courses, []);
});

const sport = (student_id, course_code, grade_result) => ({ student_id, student_name: `S ${student_id}`, course_code, grade_result });
const roster = (...ids) => ids.map((id) => ({ student_id: id, student_name: `S ${id}` }));

test('sports: an enrolled sport counts toward the requirement', () => {
  const audits = [sport('Y', 'SPGF101#', 'Pass'), sport('Y', 'SPVB202#', 'Fail'), sport('Y', 'SPVB104#', 'Pass'), sport('Y', 'SPVB103#', 'Pass'), sport('Y', 'SPFB102', null)];
  assert.deepStrictEqual(sportsShortfalls(audits, roster('Y'), { requiredPasses: 4 }), []);
});

test('sports: a shortfall names the enrolled courses separately from the passes', () => {
  const audits = [sport('Z', 'SPGF101', 'Pass'), sport('Z', 'SPFB102', null)];
  const [f] = sportsShortfalls(audits, roster('Z'), { requiredPasses: 4 });
  assert.strictEqual(f.count_passed, 1);
  assert.strictEqual(f.shortfall_details, 'Shortfall: 1/4 Sports Completed, 1 enrolled (SPFB102), 2 still needed');
});

test('sports: a student with no sports records is flagged with the full requirement', () => {
  const [f] = sportsShortfalls([], roster('N'), { requiredPasses: 4 });
  assert.strictEqual(f.shortfall_details, 'Shortfall: 0/4 Sports Completed, 4 still needed');
});

test('sports: students missing from the active roster are ignored, as before', () => {
  assert.deepStrictEqual(sportsShortfalls([sport('W', 'SPGF101', 'Fail')], roster(), { requiredPasses: 4 }), []);
});
