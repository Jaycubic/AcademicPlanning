// server/utils/annexureStudentCoursesQueryBuilder.js
//
// Single source of truth for turning `req.query` (global search + per-column
// filters) into a parameterized SQL WHERE clause. Used by the records list,
// the stats endpoint, and the grouped-by-student endpoint so the three views
// can never drift out of sync with each other.

const SEARCH_FIELDS = [
  'student_id', 'student_name', 'batch', 'academic_year', 'semester',
  'course_code', 'course_title', 'credits', 'year', 'attribute',
  'department', 'area',
];

// Columns the UI exposes as Salesforce-style "select values" filters.
const FILTERABLE_COLUMNS = [
  'batch', 'academic_year', 'semester', 'course_code', 'year',
  'attribute', 'department', 'area',
];

/**
 * @param {object} query - typically req.query
 * @returns {{ whereSql: string, replacements: object, hasFilters: boolean }}
 */
function buildFilterWhereClause(query = {}) {
  const search = query.search || '';
  const replacements = {};
  const whereConditions = [];

  if (search) {
    replacements.search = `%${search}%`;
    const orConditions = SEARCH_FIELDS.map(field => `${field} ILIKE :search`).join(' OR ');
    whereConditions.push(`(${orConditions})`);
  }

  for (const column of FILTERABLE_COLUMNS) {
    if (query[column]) {
      const vals = String(query[column]).split(',');
      const nonEmpty = vals.filter(v => v.trim() !== '');
      const hasBlank = vals.includes('');
      const colConditions = [];
      if (nonEmpty.length > 0) {
        replacements[`${column}_in`] = nonEmpty;
        colConditions.push(`${column} IN (:${column}_in)`);
      }
      if (hasBlank) {
        colConditions.push(`(${column} IS NULL OR ${column} = '')`);
      }
      if (colConditions.length > 0) {
        whereConditions.push(`(${colConditions.join(' OR ')})`);
      }
    }
  }

  const whereSql = whereConditions.length > 0 ? ' WHERE ' + whereConditions.join(' AND ') : '';
  return { whereSql, replacements, hasFilters: whereConditions.length > 0 };
}

// Credits is stored as TEXT and isn't guaranteed to be numeric, so every
// aggregate query casts defensively instead of trusting `::NUMERIC` directly.
const CREDITS_NUMERIC_SQL = `CASE WHEN credits ~ '^[0-9]+(\\.[0-9]+)?$' THEN credits::NUMERIC ELSE 0 END`;

// attribute is free-text ("Core", "core ", "Elective", NULL, ...) so every
// "is this a core course" check goes through this single normalized test.
const IS_CORE_SQL = `UPPER(TRIM(COALESCE(attribute, ''))) = 'CORE'`;

module.exports = {
  buildFilterWhereClause,
  FILTERABLE_COLUMNS,
  SEARCH_FIELDS,
  CREDITS_NUMERIC_SQL,
  IS_CORE_SQL,
};