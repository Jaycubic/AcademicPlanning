'use strict';
// SQL-injection fix for the sports-attendance dashboard / exports.
// The legacy string-concatenating builder is kept here ONLY as the oracle that proves benign filters
// produce exactly the same SQL predicates as before (no business change).
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildSportsAttendanceFilter, safeOrderBy, safePaging,
} = require('../../utils/sportsAttendanceFilter');

const RX = (n) => `REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\${n}', 'g')`;
function legacy(f) {
  const c = [];
  const list = (s) => s.split(',').map((x) => `'${x.trim()}'`).join(',');
  if (f.search) c.push(`(sa.stu_num ILIKE '%${f.search}%' OR sa.student_name ILIKE '%${f.search}%' OR ${RX(1)} ILIKE '%${f.search}%' OR ${RX(4)} ILIKE '%${f.search}%')`);
  if (f.coach_name) c.push(`sa.coach_name = '${f.coach_name}'`);
  if (f.sport_name) c.push(`${RX(4)} = '${f.sport_name}'`);
  if (f.course_codes) c.push(`${RX(1)} IN (${list(f.course_codes)})`);
  if (f.sections) c.push(`${RX(2)} IN (${list(f.sections)})`);
  if (f.academic_years) c.push(`${RX(3)} IN (${list(f.academic_years)})`);
  if (f.sport_names) c.push(`${RX(4)} IN (${list(f.sport_names)})`);
  if (f.terms) c.push(`term IN (${list(f.terms)})`);
  if (f.sports_courses) c.push(`sa.sports_course IN (${list(f.sports_courses)})`);
  if (f.academic_year) c.push(`${RX(3)} = '${f.academic_year}'`);
  if (f.section) c.push(`${RX(2)} = '${f.section}'`);
  return c;
}
// Render :named replacements the way Sequelize does for benign strings (quote; arrays -> list).
function render(conds, repl) {
  return conds.map((s) => s.replace(/:(\w+)/g, (m, k) => {
    if (!(k in repl)) return m;
    const v = repl[k];
    return Array.isArray(v) ? v.map((x) => `'${x}'`).join(',') : `'${v}'`;
  }));
}

const BENIGN = {
  search: 'Ravi', coach_name: 'Coach A', sport_name: 'Football', course_codes: 'SPT101, SPT102',
  sections: 'A,B', academic_years: '2025-26', sport_names: 'Football,Cricket', terms: 'Term 1, Term 2',
  sports_courses: 'SPT101-A-2025-26-Football', academic_year: '2025-26', section: 'A',
};

test('benign filters produce exactly the legacy predicates', () => {
  const { conditions, replacements } = buildSportsAttendanceFilter(BENIGN);
  assert.deepEqual(render(conditions, replacements), legacy(BENIGN));
});

test('each filter on its own matches the legacy predicate', () => {
  for (const [k, v] of Object.entries(BENIGN)) {
    const { conditions, replacements } = buildSportsAttendanceFilter({ [k]: v });
    assert.deepEqual(render(conditions, replacements), legacy({ [k]: v }), k);
  }
});

test('no filters -> no predicates', () => {
  assert.deepEqual(buildSportsAttendanceFilter({}).conditions, []);
});

test('user input never appears in the SQL text', () => {
  const evil = "x' OR 1=1; DROP TABLE app.users; --";
  const f = Object.fromEntries(Object.keys(BENIGN).map((k) => [k, evil]));
  const { conditions } = buildSportsAttendanceFilter(f);
  assert.ok(conditions.length > 0);
  for (const c of conditions) assert.ok(!c.includes('DROP TABLE') && !c.includes("x'"), c);
});

test('ORDER BY only accepts the columns the dashboard sorts by', () => {
  assert.equal(safeOrderBy('', ''), 'stu_num ASC');
  assert.equal(safeOrderBy('sports_courses', 'asc'), 'MIN(sports_course) asc');
  assert.equal(safeOrderBy('sports_courses', 'desc'), 'MIN(sports_course) desc');
  assert.equal(safeOrderBy('student_name', 'DESC'), 'student_name DESC');
  assert.equal(safeOrderBy('stu_num; DROP TABLE x', 'ASC'), 'stu_num ASC');
  assert.equal(safeOrderBy('stu_num', 'ASC, (select pg_sleep(5))'), 'stu_num ASC');
});

test('paging is coerced to bounded integers', () => {
  assert.deepEqual(safePaging(1, 50), { page: 1, limit: 50, offset: 0 });
  assert.deepEqual(safePaging('3', '50'), { page: 3, limit: 50, offset: 100 });
  assert.deepEqual(safePaging('1; select 1', '50 OFFSET 0; --'), { page: 1, limit: 50, offset: 0 });
  assert.deepEqual(safePaging(undefined, undefined), { page: 1, limit: 50, offset: 0 });
});
