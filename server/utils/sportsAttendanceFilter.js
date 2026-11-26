'use strict';
// Parameterised WHERE / ORDER BY / LIMIT builders for app.sports_attendance queries.
// Same predicates as the original string-built SQL, but every user value is a Sequelize :replacement,
// so query-string input can no longer change the SQL. Use with sequelize.query(sql, { replacements }).

// sports_course is "<code>-<section>-<academic year>-<sport>"; group n of that pattern.
const part = (n) => `REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\${n}', 'g')`;
const list = (s) => String(s).split(',').map((x) => x.trim());

function buildSportsAttendanceFilter(filters = {}) {
  const {
    search, coach_name, sport_name, course_codes, sections, academic_years,
    sport_names, terms, sports_courses, academic_year, section,
  } = filters;
  const conditions = [];
  const replacements = {};
  const bind = (name, value) => { replacements[name] = value; return `:${name}`; };

  if (search) {
    const s = bind('sa_search', `%${search}%`);
    conditions.push(`(sa.stu_num ILIKE ${s} OR sa.student_name ILIKE ${s} OR ${part(1)} ILIKE ${s} OR ${part(4)} ILIKE ${s})`);
  }
  if (coach_name) conditions.push(`sa.coach_name = ${bind('sa_coach_name', String(coach_name))}`);
  if (sport_name) conditions.push(`${part(4)} = ${bind('sa_sport_name', String(sport_name))}`);
  if (course_codes) conditions.push(`${part(1)} IN (${bind('sa_course_codes', list(course_codes))})`);
  if (sections) conditions.push(`${part(2)} IN (${bind('sa_sections', list(sections))})`);
  if (academic_years) conditions.push(`${part(3)} IN (${bind('sa_academic_years', list(academic_years))})`);
  if (sport_names) conditions.push(`${part(4)} IN (${bind('sa_sport_names', list(sport_names))})`);
  if (terms) conditions.push(`term IN (${bind('sa_terms', list(terms))})`);
  if (sports_courses) conditions.push(`sa.sports_course IN (${bind('sa_sports_courses', list(sports_courses))})`);
  if (academic_year) conditions.push(`${part(3)} = ${bind('sa_academic_year', String(academic_year))}`);
  if (section) conditions.push(`${part(2)} = ${bind('sa_section', String(section))}`);
  return { conditions, replacements };
}

// Columns the dashboard can sort the per-student summary by (outer query of getFilteredStudents).
const SORTABLE = { stu_num: 'stu_num', student_name: 'student_name', sports_courses: 'MIN(sports_course)' };

function safeOrderBy(sortField, sortDir) {
  const field = SORTABLE[sortField] || SORTABLE.stu_num;
  const dir = /^(asc|desc)$/i.test(String(sortDir || '')) ? sortDir : 'ASC';
  return `${field} ${dir}`;
}

function safePaging(page, limit, { defaultLimit = 50, maxLimit = 100000 } = {}) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(maxLimit, Math.max(1, parseInt(limit, 10) || defaultLimit));
  return { page: p, limit: l, offset: (p - 1) * l };
}

module.exports = { buildSportsAttendanceFilter, safeOrderBy, safePaging };
