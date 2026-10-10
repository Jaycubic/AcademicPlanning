// server/service/planning/gridQueryBuilder.js
'use strict';

const permissionGate = require('./permissionGate');

// Offerings sort whitelist
const OFFERING_SORT_MAP = {
  batch: 'o.batch',
  semester_no: 'o.semester_no',
  course_code: 'o.course_code',
  course_title: 'o.course_title',
  credits: 'o.credits',
  department: 'o.department',
  school: 'o.school',
  demand_count: 'o.demand_count',
  sections_count: 'lat.sections_count',
  capacity_total: 'lat.capacity_total',
  gap: '(lat.capacity_total - o.demand_count)',
  updated_at: 'o.updated_at',
};

// Sections sort whitelist
const SECTION_SORT_MAP = {
  batch: 'sec.batch',
  semester_no: 'o.semester_no',
  course_code: 'sec.course_code',
  course_title: 'o.course_title',
  credits: 'o.credits',
  department: 'o.department',
  school: 'o.school',
  section_id: 'sec.section_id',
  capacity: 'sec.capacity',
  pf_name: 'COALESCE(pf_fac.name, p.faculty_name_raw)',
  updated_at: 'sec.updated_at',
};

// Unique dropdown columns whitelist
const UNIQUE_COLUMNS_MAP = {
  batch: 'sec.batch',
  semester: 'sec.semester',
  department: 'o.department',
  school: 'o.school',
  area: 'o.area',
  source: 'sec.source',
  employment_type: 'p.employment_type',
};

/**
 * Parses comma-separated strings into cleaned arrays.
 * @param {string|any} val
 * @returns {string[]}
 */
function parseCommaList(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val.map(String).map(s => s.trim()).filter(Boolean);
  return String(val)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * Builds parameterised SQL query for Offerings list + aggregates.
 * @param {object} params
 * @param {number} params.cycleId
 * @param {object} params.query - req.query
 * @param {object} [params.req] - Express request for scope checking
 * @returns {{ dataSql: string, countSql: string, replacements: object, limit: number, offset: number, page: number }}
 */
function buildOfferingsQuery({ cycleId, query = {}, req = null }) {
  const replacements = { cycle_id: parseInt(cycleId, 10) };
  const whereClauses = ['o.cycle_id = :cycle_id'];

  // Search 'q' on course_code or course_title
  if (query.q && String(query.q).trim()) {
    replacements.q = `%${String(query.q).trim()}%`;
    whereClauses.push('(o.course_code ILIKE :q OR o.course_title ILIKE :q)');
  }

  // Batch multi-filter
  const batches = parseCommaList(query.batch);
  if (batches.length > 0) {
    replacements.batch_in = batches;
    whereClauses.push('o.batch IN (:batch_in)');
  }

  // Semester multi-filter
  const semesters = parseCommaList(query.semester);
  if (semesters.length > 0) {
    replacements.semester_in = semesters;
    whereClauses.push('o.semester IN (:semester_in)');
  }

  // Department ID multi-filter
  const deptIds = parseCommaList(query.department_id).map(n => parseInt(n, 10)).filter(n => !isNaN(n));
  if (deptIds.length > 0) {
    replacements.dept_id_in = deptIds;
    whereClauses.push('o.department_id IN (:dept_id_in)');
  }

  // School ID multi-filter
  const schoolIds = parseCommaList(query.school_id).map(n => parseInt(n, 10)).filter(n => !isNaN(n));
  if (schoolIds.length > 0) {
    replacements.school_id_in = schoolIds;
    whereClauses.push('o.school_id IN (:school_id_in)');
  }

  // Source multi-filter
  const sources = parseCommaList(query.source);
  if (sources.length > 0) {
    replacements.source_in = sources;
    whereClauses.push('o.source IN (:source_in)');
  }

  // Status multi-filter
  const statuses = parseCommaList(query.status);
  if (statuses.length > 0) {
    replacements.status_in = statuses;
    whereClauses.push('o.status IN (:status_in)');
  }

  // Flag filter
  if (query.flag) {
    const flags = parseCommaList(query.flag);
    const flagConditions = [];
    for (const flag of flags) {
      if (flag === 'needs_resection') {
        flagConditions.push("(o.flags->>'needs_resection')::boolean = true");
      } else if (flag === 'no_demand') {
        flagConditions.push('o.demand_count = 0');
      } else if (flag === 'owner_unresolved') {
        flagConditions.push("((o.flags->>'owner_unresolved')::boolean = true OR o.department_id IS NULL)");
      } else if (flag === 'capacity_conflict') {
        flagConditions.push("(o.flags->>'capacity_conflict')::boolean = true");
      } else if (flag === 'attribute_mixed') {
        flagConditions.push("(o.flags->>'attribute_mixed')::boolean = true");
      }
    }
    if (flagConditions.length > 0) {
      whereClauses.push(`(${flagConditions.join(' OR ')})`);
    }
  }

  // has_sections filter
  if (query.has_sections === 'true') {
    whereClauses.push('COALESCE(lat.sections_count, 0) > 0');
  } else if (query.has_sections === 'false') {
    whereClauses.push('COALESCE(lat.sections_count, 0) = 0');
  }

  // under_capacity filter
  if (query.under_capacity === 'true') {
    whereClauses.push('COALESCE(lat.capacity_total, 0) < o.demand_count');
  }

  // Append department scope from permissionGate
  if (req) {
    const scope = permissionGate.scopeWhere(req, 'o');
    if (scope.sql) {
      whereClauses.push(scope.sql.replace(/^ AND /i, ''));
      Object.assign(replacements, scope.replacements);
    }
  }

  const whereSql = whereClauses.join(' AND ');

  // Sorting
  const sortCol = OFFERING_SORT_MAP[query.sortField] || null;
  const sortDir = String(query.sortDir || '').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
  let orderSql;
  if (sortCol) {
    const nullsOrder = sortDir === 'ASC' ? 'NULLS LAST' : 'NULLS FIRST';
    orderSql = `ORDER BY ${sortCol} ${sortDir} ${nullsOrder}, o.id ASC`;
  } else {
    orderSql = 'ORDER BY o.batch ASC, o.semester_no ASC NULLS LAST, o.course_code ASC, o.id ASC';
  }

  // Pagination
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(500, Math.max(1, parseInt(query.limit, 10) || 50));
  const offset = (page - 1) * limit;
  replacements.limit = limit;
  replacements.offset = offset;

  const lateralJoinSql = `
    LEFT JOIN LATERAL (
      SELECT 
        COUNT(*)::int AS sections_count,
        COALESCE(SUM(s.capacity), 0)::int AS capacity_total,
        COALESCE(SUM(s.enrolled), 0)::int AS enrolled_total
      FROM app.plan_section s
      WHERE s.offering_id = o.id AND s.status = 'ACTIVE'
    ) lat ON true
  `;

  const policySourceJoinSql = `
    LEFT JOIN LATERAL (
      SELECT 
        CASE
          WHEN pol_bc.id IS NOT NULL THEN 'POLICY_BATCH_COURSE'
          WHEN pol_c.id IS NOT NULL THEN 'POLICY_COURSE'
          WHEN pol_a.id IS NOT NULL THEN 'POLICY_AREA'
          ELSE 'CYCLE_DEFAULT'
        END AS capacity_source
      FROM (SELECT 1) _dummy
      LEFT JOIN app.plan_course_policy pol_bc 
        ON pol_bc.cycle_id = o.cycle_id 
        AND pol_bc.batch = o.batch 
        AND pol_bc.course_code = o.course_code 
        AND pol_bc.capacity > 0
      LEFT JOIN app.plan_course_policy pol_c 
        ON pol_c.cycle_id = o.cycle_id 
        AND (pol_c.batch IS NULL OR pol_c.batch = '') 
        AND pol_c.course_code = o.course_code 
        AND pol_c.capacity > 0
      LEFT JOIN app.plan_course_policy pol_a 
        ON pol_a.cycle_id = o.cycle_id 
        AND (pol_a.course_code IS NULL OR pol_a.course_code = '') 
        AND LOWER(TRIM(pol_a.area)) = LOWER(TRIM(o.area)) 
        AND pol_a.capacity > 0
      LIMIT 1
    ) pol ON true
  `;

  const dataSql = `
    SELECT 
      o.id,
      o.batch,
      o.semester,
      o.semester_no,
      o.course_code,
      o.course_title,
      o.credits::float8 AS credits,
      o.area,
      o.department,
      o.school,
      o.department_id,
      o.school_id,
      o.major_attribute AS major,
      o.minor_attribute AS minor,
      o.demand_count,
      o.major_demand,
      o.secondary_major_demand,
      o.minor_demand,
      COALESCE(lat.sections_count, 0) AS sections_count,
      COALESCE(lat.capacity_total, 0) AS capacity_total,
      COALESCE(lat.enrolled_total, 0) AS enrolled_total,
      (COALESCE(lat.capacity_total, 0) - o.demand_count) AS gap,
      o.capacity_resolved,
      pol.capacity_source,
      o.source,
      o.status,
      o.flags,
      o.updated_at
    FROM app.plan_offering o
    ${lateralJoinSql}
    ${policySourceJoinSql}
    WHERE ${whereSql}
    ${orderSql}
    LIMIT :limit OFFSET :offset
  `;

  const countSql = `
    SELECT 
      COUNT(*)::int AS total,
      COALESCE(SUM(o.demand_count), 0)::int AS demand,
      COALESCE(SUM(lat.capacity_total), 0)::int AS capacity,
      COALESCE(SUM(lat.sections_count), 0)::int AS sections
    FROM app.plan_offering o
    ${lateralJoinSql}
    WHERE ${whereSql}
  `;

  return {
    dataSql,
    countSql,
    replacements,
    limit,
    offset,
    page,
  };
}

/**
 * Builds parameterised SQL query for Sections list (Excel-shaped grid) + aggregates.
 * @param {object} params
 * @param {number} params.cycleId
 * @param {object} params.query - req.query
 * @param {object} [params.req] - Express request for scope checking
 * @returns {{ dataSql: string, countSql: string, replacements: object, limit: number, offset: number, page: number }}
 */
function buildSectionsQuery({ cycleId, query = {}, req = null }) {
  const replacements = { cycle_id: parseInt(cycleId, 10) };
  const whereClauses = ['sec.cycle_id = :cycle_id'];

  // Search 'q' on course_code or course_title
  if (query.q && String(query.q).trim()) {
    replacements.q = `%${String(query.q).trim()}%`;
    whereClauses.push('(sec.course_code ILIKE :q OR o.course_title ILIKE :q)');
  }

  // Offering ID filter
  if (query.offering_id) {
    replacements.offering_id = parseInt(query.offering_id, 10);
    whereClauses.push('sec.offering_id = :offering_id');
  }

  // Section ID missing filter
  if (query.section_id_missing === 'true') {
    whereClauses.push('(sec.section_id IS NULL OR TRIM(sec.section_id) = \'\')');
  } else if (query.section_id_missing === 'false') {
    whereClauses.push('(sec.section_id IS NOT NULL AND TRIM(sec.section_id) != \'\')');
  }

  // Section ID prefix search
  if (query.section_id && String(query.section_id).trim()) {
    replacements.section_id_prefix = `${String(query.section_id).trim()}%`;
    whereClauses.push('sec.section_id ILIKE :section_id_prefix');
  }

  // Batch multi-filter
  const batches = parseCommaList(query.batch);
  if (batches.length > 0) {
    replacements.batch_in = batches;
    whereClauses.push('sec.batch IN (:batch_in)');
  }

  // Semester multi-filter
  const semesters = parseCommaList(query.semester);
  if (semesters.length > 0) {
    replacements.semester_in = semesters;
    whereClauses.push('sec.semester IN (:semester_in)');
  }

  // Department ID multi-filter
  const deptIds = parseCommaList(query.department_id).map(n => parseInt(n, 10)).filter(n => !isNaN(n));
  if (deptIds.length > 0) {
    replacements.dept_id_in = deptIds;
    whereClauses.push('o.department_id IN (:dept_id_in)');
  }

  // School ID multi-filter
  const schoolIds = parseCommaList(query.school_id).map(n => parseInt(n, 10)).filter(n => !isNaN(n));
  if (schoolIds.length > 0) {
    replacements.school_id_in = schoolIds;
    whereClauses.push('o.school_id IN (:school_id_in)');
  }

  // Source multi-filter
  const sources = parseCommaList(query.source);
  if (sources.length > 0) {
    replacements.source_in = sources;
    whereClauses.push('sec.source IN (:source_in)');
  }

  // Status multi-filter
  const statuses = parseCommaList(query.status);
  if (statuses.length > 0) {
    replacements.status_in = statuses;
    whereClauses.push('sec.status IN (:status_in)');
  }

  // Faculty status filter
  if (query.faculty_status) {
    const fStatuses = parseCommaList(query.faculty_status);
    const fConditions = [];
    for (const fs of fStatuses) {
      if (fs === 'tbd') {
        fConditions.push('p.is_tbd = true');
      } else if (fs === 'assigned') {
        fConditions.push("(p.id IS NOT NULL AND p.is_tbd = false AND (p.faculty_id IS NOT NULL OR (p.faculty_name_raw IS NOT NULL AND TRIM(p.faculty_name_raw) != '')))");
      } else if (fs === 'missing') {
        fConditions.push('p.id IS NULL');
      }
    }
    if (fConditions.length > 0) {
      whereClauses.push(`(${fConditions.join(' OR ')})`);
    }
  }

  // Employment type filter
  const empTypes = parseCommaList(query.employment_type);
  if (empTypes.length > 0) {
    replacements.emp_type_in = empTypes;
    whereClauses.push('p.employment_type IN (:emp_type_in)');
  }

  // has_remark filter
  if (query.has_remark === 'true') {
    whereClauses.push("(sec.remark IS NOT NULL AND TRIM(sec.remark) != '')");
  } else if (query.has_remark === 'false') {
    whereClauses.push("(sec.remark IS NULL OR TRIM(sec.remark) = '')");
  }

  // locked filter
  if (query.locked === 'true') {
    whereClauses.push('sec.locked = true');
  } else if (query.locked === 'false') {
    whereClauses.push('sec.locked = false');
  }

  // merged filter
  if (query.merged === 'true') {
    whereClauses.push('sec.is_merged = true');
  } else if (query.merged === 'false') {
    whereClauses.push('sec.is_merged = false');
  }

  // under_capacity filter
  if (query.under_capacity === 'true') {
    whereClauses.push('sec.capacity < o.demand_count');
  }

  // Flag filter
  if (query.flag) {
    const flags = parseCommaList(query.flag);
    const flagConditions = [];
    for (const flag of flags) {
      if (flag === 'needs_resection') {
        flagConditions.push("(o.flags->>'needs_resection')::boolean = true");
      } else if (flag === 'no_demand') {
        flagConditions.push('o.demand_count = 0');
      } else if (flag === 'owner_unresolved') {
        flagConditions.push("((o.flags->>'owner_unresolved')::boolean = true OR o.department_id IS NULL)");
      } else if (flag === 'capacity_conflict') {
        flagConditions.push("(o.flags->>'capacity_conflict')::boolean = true");
      } else if (flag === 'attribute_mixed') {
        flagConditions.push("(o.flags->>'attribute_mixed')::boolean = true");
      }
    }
    if (flagConditions.length > 0) {
      whereClauses.push(`(${flagConditions.join(' OR ')})`);
    }
  }

  // Append department scope from permissionGate
  if (req) {
    const scope = permissionGate.scopeWhere(req, 'o');
    if (scope.sql) {
      whereClauses.push(scope.sql.replace(/^ AND /i, ''));
      Object.assign(replacements, scope.replacements);
    }
  }

  const whereSql = whereClauses.join(' AND ');

  // Sorting
  const sortCol = SECTION_SORT_MAP[query.sortField] || null;
  const sortDir = String(query.sortDir || '').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
  let orderSql;
  if (sortCol) {
    const nullsOrder = sortDir === 'ASC' ? 'NULLS LAST' : 'NULLS FIRST';
    orderSql = `ORDER BY ${sortCol} ${sortDir} ${nullsOrder}, sec.id ASC`;
  } else {
    orderSql = 'ORDER BY sec.batch ASC, o.semester_no ASC NULLS LAST, sec.course_code ASC, sec.seq ASC, sec.id ASC';
  }

  // Pagination
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(500, Math.max(1, parseInt(query.limit, 10) || 50));
  const offset = (page - 1) * limit;
  replacements.limit = limit;
  replacements.offset = offset;

  const fromJoinsSql = `
    FROM app.plan_section sec
    JOIN app.plan_offering o ON o.id = sec.offering_id
    JOIN app.plan_cycle c ON c.id = sec.cycle_id
    LEFT JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
    LEFT JOIN app.faculty pf_fac ON pf_fac.id = p.faculty_id
    LEFT JOIN app.plan_section_faculty s ON s.section_pk = sec.id AND s.role = 'SECONDARY'
    LEFT JOIN app.faculty sf_fac ON sf_fac.id = s.faculty_id
  `;

  const dataSql = `
    SELECT 
      sec.id AS section_pk,
      sec.offering_id,
      c.academic_year,
      sec.batch,
      sec.semester,
      sec.course_code,
      o.course_title,
      o.credits::float8 AS credits,
      sec.section_id,
      sec.capacity,
      sec.enrolled,
      COALESCE(sec.major_attribute, o.major_attribute) AS major,
      COALESCE(sec.minor_attribute, o.minor_attribute) AS minor,
      o.area,
      o.department,
      o.school,
      o.department_id,
      CASE 
        WHEN p.id IS NOT NULL THEN
          json_build_object(
            'faculty_id', p.faculty_id,
            'name', COALESCE(pf_fac.name, p.faculty_name_raw),
            'type', p.employment_type,
            'credits', p.credits::float8,
            'is_tbd', p.is_tbd,
            'is_new', p.is_new
          )
        ELSE NULL
      END AS pf,
      CASE 
        WHEN s.id IS NOT NULL THEN
          json_build_object(
            'faculty_id', s.faculty_id,
            'name', COALESCE(sf_fac.name, s.faculty_name_raw),
            'type', s.employment_type,
            'credits', s.credits::float8,
            'is_tbd', s.is_tbd,
            'is_new', s.is_new
          )
        ELSE NULL
      END AS sf,
      COALESCE(pf_fac.name, p.faculty_name_raw) AS pf_name,
      p.employment_type AS pf_type,
      p.credits::float8 AS pf_credits,
      COALESCE(sf_fac.name, s.faculty_name_raw) AS sf_name,
      s.employment_type AS sf_type,
      s.credits::float8 AS sf_credits,
      (COALESCE(p.credits, 0) + COALESCE(s.credits, 0))::float8 AS total_faculty_credits,
      CASE 
        WHEN p.id IS NOT NULL THEN
          ((COALESCE(p.credits, 0) + COALESCE(s.credits, 0)) = o.credits)
        ELSE NULL
      END AS credits_ok,
      sec.remark,
      sec.is_merged,
      sec.merged_letters,
      sec.locked,
      sec.source,
      sec.status,
      sec.updated_at
    ${fromJoinsSql}
    WHERE ${whereSql}
    ${orderSql}
    LIMIT :limit OFFSET :offset
  `;

  const countSql = `
    SELECT 
      COUNT(*)::int AS sections,
      COALESCE(SUM(o.credits), 0)::float8 AS credits,
      COALESCE(SUM(sec.capacity), 0)::int AS capacity,
      COUNT(CASE WHEN p.id IS NOT NULL AND p.is_tbd = true THEN 1 END)::int AS tbd_primary,
      COUNT(CASE WHEN p.id IS NULL THEN 1 END)::int AS missing_primary
    ${fromJoinsSql}
    WHERE ${whereSql}
  `;

  return {
    dataSql,
    countSql,
    replacements,
    limit,
    offset,
    page,
  };
}

/**
 * Builds parameterised SQL query for distinct column values in sections.
 * @param {object} params
 * @param {number} params.cycleId
 * @param {string} params.column
 * @param {string} [params.search]
 * @param {object} [params.req]
 * @returns {{ sql: string, replacements: object }|null}
 */
function buildUniqueQuery({ cycleId, column, search = '', req = null }) {
  const colExpr = UNIQUE_COLUMNS_MAP[column];
  if (!colExpr) {
    return null;
  }

  const replacements = { cycle_id: parseInt(cycleId, 10) };
  const whereClauses = ['sec.cycle_id = :cycle_id', `${colExpr} IS NOT NULL`, `TRIM(${colExpr}) != ''`];

  if (search && String(search).trim()) {
    replacements.search = `%${String(search).trim()}%`;
    whereClauses.push(`${colExpr} ILIKE :search`);
  }

  if (req) {
    const scope = permissionGate.scopeWhere(req, 'o');
    if (scope.sql) {
      whereClauses.push(scope.sql.replace(/^ AND /i, ''));
      Object.assign(replacements, scope.replacements);
    }
  }

  const whereSql = whereClauses.join(' AND ');

  const sql = `
    SELECT DISTINCT ${colExpr} AS val
    FROM app.plan_section sec
    JOIN app.plan_offering o ON o.id = sec.offering_id
    LEFT JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
    WHERE ${whereSql}
    ORDER BY val ASC
    LIMIT 200
  `;

  return { sql, replacements };
}

module.exports = {
  OFFERING_SORT_MAP,
  SECTION_SORT_MAP,
  UNIQUE_COLUMNS_MAP,
  buildOfferingsQuery,
  buildSectionsQuery,
  buildUniqueQuery,
};
