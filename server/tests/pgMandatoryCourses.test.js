// PG Value Added and Capstone audits: which Annexure courses are due by the selected term, and how
// they are matched against degree progress rows before the shared mandate engine runs.
const test = require('node:test');
const assert = require('node:assert');
const { dueCourses, matchMandates } = require('../service/audit/pgMandatoryCourses');

// Shapes as stored: academic_year "2025-26", semester "Term 4"; the console sends "2026-2027" / "Term-5".
const cache = [
  { academic_year: '2025-26', semester: 'Term 4', mandatory_courses: ['VAES501', 'VARM501'] },
  { academic_year: '2026-27', semester: 'Term 5', mandatory_courses: ['GMGT534'] },
  { academic_year: '2026-27', semester: 'Term 8', mandatory_courses: ['VANG502'] },
];

test('due courses: matches the short year and spaced term, and includes earlier years', () => {
  assert.deepStrictEqual(dueCourses(cache, { academicYear: '2026-2027', period: 'Term-5' }), ['VAES501', 'VARM501', 'GMGT534']);
});

test('due courses: later terms and later years are not due yet', () => {
  assert.deepStrictEqual(dueCourses(cache, { academicYear: '2025-2026', period: 'Term-4' }), ['VAES501', 'VARM501']);
  assert.deepStrictEqual(dueCourses(cache, { academicYear: '2025–26', period: 'Term - 8' }), ['VAES501', 'VARM501']);
});

test('due courses: nothing before the first listed term, or with an unreadable period', () => {
  assert.deepStrictEqual(dueCourses(cache, { academicYear: '2025-2026', period: 'Term-3' }), []);
  assert.deepStrictEqual(dueCourses(cache, { academicYear: '2026-2027', period: '' }), []);
});

const rec = (student_id, course_code, grade_result) => ({ student_id, course_code, grade_result });

test('mandates: a course nobody in the batch has a record of is reported, not demanded from everyone', () => {
  const out = matchMandates(['VAES501', 'VANG502'], [rec('A', 'VANG502', null)]);
  assert.deepStrictEqual(out.mandates, ['VANG502']);
  assert.deepStrictEqual(out.notRecorded, ['VAES501']);
});

test('mandates: "X/Y" is satisfied by either course', () => {
  const out = matchMandates(['GMGT615/COMS687'], [rec('A', 'GMGT615', 'Pass'), rec('B', 'COMS687#', null)]);
  assert.deepStrictEqual(out.mandates, ['GMGT615/COMS687']);
  assert.deepStrictEqual(out.records.map((r) => r.course_code), ['GMGT615/COMS687', 'GMGT615/COMS687']);
});

test('mandates: "#" markers and case are ignored; other rows are left alone and inputs are not mutated', () => {
  const input = [rec('A', 'gmgt602#', 'Fail'), rec('A', 'MKTG101', 'Pass')];
  const out = matchMandates(['GMGT602'], input);
  assert.deepStrictEqual(out.records.map((r) => r.course_code), ['GMGT602', 'MKTG101']);
  assert.strictEqual(input[0].course_code, 'gmgt602#');
});
