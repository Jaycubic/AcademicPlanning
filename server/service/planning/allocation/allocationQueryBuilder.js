// server/service/planning/allocation/allocationQueryBuilder.js
'use strict';

const SEARCH_FIELDS = [
  'student_id',
  'student_name',
  'batch',
  'academic_year',
  'semester',
  'semester_norm',
  'course_code',
  'course_title',
  'credits',
  'attribute',
  'category',
  'area',
  'department',
  'short_name',
  'student_major',
  'student_secondary_major',
  'student_minor',
  'source_type',
  'alloc_class',
  'status',
];

const FILTERABLE_COLUMNS = [
  'batch',
  'academic_year',
  'semester',
  'semester_norm',
  'course_code',
  'attribute',
  'category',
  'department',
  'area',
  'short_name',
  'student_major',
  'student_secondary_major',
  'student_minor',
  'source_type',
  'alloc_class',
  'status',
  'locked',
  'conflict_ack',
];

/**
 * Builds a parameterized SQL WHERE clause for plan_allocation queries.
 *
 * @param {number} cycleId
 * @param {object} query - req.query
 * @returns {{ whereSql: string, replacements: object, hasFilters: boolean }}
 */
function buildAllocationWhereClause(cycleId, query = {}) {
  const replacements = { cycleId };
  const whereConditions = ['cycle_id = :cycleId'];

  const search = String(query.search || '').trim();
  if (search) {
    replacements.search = `%${search}%`;
    const orConditions = SEARCH_FIELDS.map(f => `${f} ILIKE :search`).join(' OR ');
    whereConditions.push(`(${orConditions})`);
  }

  // Conflict filtering (e.g. only rows with conflicts)
  if (query.conflictsOnly === 'true' || query.conflicts === 'true') {
    whereConditions.push(`cardinality(conflict_with) > 0`);
  }

  // Unacknowledged conflicts only
  if (query.unacknowledgedOnly === 'true') {
    whereConditions.push(`cardinality(conflict_with) > 0 AND conflict_ack = false`);
  }

  for (const column of FILTERABLE_COLUMNS) {
    if (query[column] !== undefined && query[column] !== null && query[column] !== '') {
      const valStr = String(query[column]);

      // Boolean columns
      if (column === 'locked' || column === 'conflict_ack') {
        const boolVal = valStr.toLowerCase() === 'true';
        replacements[`${column}_bool`] = boolVal;
        whereConditions.push(`${column} = :${column}_bool`);
        continue;
      }

      // Multi-value comma separated
      const vals = valStr.split(',');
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

  const whereSql = ' WHERE ' + whereConditions.join(' AND ');
  return {
    whereSql,
    replacements,
    hasFilters: whereConditions.length > 1,
  };
}

module.exports = {
  SEARCH_FIELDS,
  FILTERABLE_COLUMNS,
  buildAllocationWhereClause,
};
