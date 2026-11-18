// server/service/planning/allocation/allocationSql.js
'use strict';

const { DEFAULT_MANDATORY_ATTRIBUTES } = require('./allocationRules');
const { STUDENT_PROFILE_CTE } = require('../studentProfileSql');
const { normalizeBatchSql, expandBatchVariants } = require('../normalizers');
const {
  BATCH_ACADEMIC_STANDING_CTE,
  annexureYearNumberSql,
  getAcademicYearSqlValues,
} = require('./batchAcademicYear');

/**
 * Normalizes Annexure Area/profile names for Postgres SQL joins.
 */
const normalizeAreaSql = (col) =>
  `REGEXP_REPLACE(REPLACE(UPPER(TRIM(COALESCE(${col}, ''))), '&', 'AND'), '\\s+', ' ', 'g')`;

/**
 * Builds the set-based INSERT ... SELECT ... ON CONFLICT statement for plan_allocation.
 *
 * @param {object} params
 * @param {number} params.cycleId
 * @param {number} params.runId
 * @param {string} params.academicYear
 * @param {string[]} params.batches
 * @param {string[]} [params.mandatoryAttributes]
 * @returns {{ sql: string, replacements: object }}
 */
function buildAllocationInsertSql(params) {
  const {
    cycleId,
    runId,
    academicYear,
    batches = [],
    mandatoryAttributes = DEFAULT_MANDATORY_ATTRIBUTES,
  } = params;

  const expandedBatches = expandBatchVariants(batches);
  const academicYearValues = getAcademicYearSqlValues(academicYear);

  const mandatoryUpper = (mandatoryAttributes || DEFAULT_MANDATORY_ATTRIBUTES).map(a =>
    String(a).trim().toUpperCase()
  );

  const semesterNormSql = `
    CASE
      WHEN a.semester ~* '^sem(ester)?[- ]*([0-9]+)$'
        THEN 'Sem-' || (regexp_match(a.semester, '^sem(?:ester)?[- ]*([0-9]+)$', 'i'))[1]
      WHEN a.semester ~* '^term[- ]*([0-9]+)$'
        THEN 'Term ' || (regexp_match(a.semester, '^term[- ]*([0-9]+)$', 'i'))[1]
      WHEN a.semester ~* '^summer[ ]*term$'
        THEN 'Summer Term'
      ELSE TRIM(COALESCE(a.semester, ''))
    END
  `;

  const allocClassSql = `
    CASE
      WHEN UPPER(TRIM(COALESCE(a.attribute, ''))) IN (:mandatoryAttributes) THEN 'CORE'
      ELSE 'ELECTIVE'
    END
  `;

  const statusSql = `
    CASE
      WHEN UPPER(TRIM(COALESCE(a.attribute, ''))) IN (:mandatoryAttributes) THEN 'ALLOCATED'
      ELSE 'ELIGIBLE'
    END
  `;

  const annexureYearNumber = annexureYearNumberSql('a.year');
  const batchAcademicStandingJoin = `
    JOIN batch_academic_standing standing
      ON standing.batch_key = ${normalizeBatchSql('a.batch')}
  `;
  const academicYearStandingFilter = `
    AND ${annexureYearNumber} = standing.cohort_year
  `;

  const sql = `
    ${STUDENT_PROFILE_CTE.trimEnd()},
    ${BATCH_ACADEMIC_STANDING_CTE}
    INSERT INTO app.plan_allocation (
      cycle_id,
      run_id,
      student_id,
      student_name,
      batch,
      academic_year,
      semester,
      semester_norm,
      course_code,
      course_title,
      credits,
      annexure_id,
      attribute,
      category,
      area,
      department,
      short_name,
      student_major,
      student_secondary_major,
      student_minor,
      alloc_class,
      source_type,
      status,
      status_reason,
      conflict_with,
      conflict_ack,
      locked,
      created_at,
      updated_at
    )
    SELECT DISTINCT ON (sub.student_id, sub.annexure_id)
      :cycleId AS cycle_id,
      :runId AS run_id,
      sub.student_id,
      sub.student_name,
      sub.batch,
      sub.academic_year,
      sub.semester,
      sub.semester_norm,
      sub.course_code,
      sub.course_title,
      sub.credits,
      sub.annexure_id,
      sub.attribute,
      sub.category,
      sub.area,
      sub.department,
      sub.short_name,
      sub.student_major,
      sub.student_secondary_major,
      sub.student_minor,
      sub.alloc_class,
      sub.source_type,
      sub.status,
      NULL AS status_reason,
      '{}'::text[] AS conflict_with,
      false AS conflict_ack,
      false AS locked,
      now() AS created_at,
      now() AS updated_at
    FROM (
      -- 1. MAJOR MATCH
      SELECT
        s.student_id,
        s.student_name,
        s.batch,
        a.academic_year,
        a.semester,
        ${semesterNormSql} AS semester_norm,
        UPPER(TRIM(a.course_code)) AS course_code,
        a.course_title,
        a.credits,
        a.id AS annexure_id,
        a.attribute,
        a.category,
        a.area,
        a.department,
        NULLIF(BTRIM(a.short_name), '') AS short_name,
        s.major AS student_major,
        s.secondary_major AS student_secondary_major,
        s.minor AS student_minor,
        ${allocClassSql} AS alloc_class,
        'MAJOR' AS source_type,
        ${statusSql} AS status,
        1 AS source_priority
      FROM student_profiles s
      JOIN app.annexure a
        ON ${normalizeAreaSql('a.area')} = ${normalizeAreaSql('s.major')}
       AND ${normalizeBatchSql('a.batch')} = ${normalizeBatchSql('s.batch')}
      ${batchAcademicStandingJoin}
      WHERE s.major IS NOT NULL
        AND TRIM(s.major) != ''
        AND a.academic_year = :academicYear
        AND a.batch IN (:batches)
        AND UPPER(TRIM(COALESCE(a.category, ''))) = 'MAJOR'
        ${academicYearStandingFilter}

      UNION ALL

      -- 2. SECONDARY MAJOR MATCH
      SELECT
        s.student_id,
        s.student_name,
        s.batch,
        a.academic_year,
        a.semester,
        ${semesterNormSql} AS semester_norm,
        UPPER(TRIM(a.course_code)) AS course_code,
        a.course_title,
        a.credits,
        a.id AS annexure_id,
        a.attribute,
        a.category,
        a.area,
        a.department,
        NULLIF(BTRIM(a.short_name), '') AS short_name,
        s.major AS student_major,
        s.secondary_major AS student_secondary_major,
        s.minor AS student_minor,
        ${allocClassSql} AS alloc_class,
        'SECONDARY_MAJOR' AS source_type,
        ${statusSql} AS status,
        2 AS source_priority
      FROM student_profiles s
      JOIN app.annexure a
        ON ${normalizeAreaSql('a.area')} = ${normalizeAreaSql('s.secondary_major')}
       AND ${normalizeBatchSql('a.batch')} = ${normalizeBatchSql('s.batch')}
      ${batchAcademicStandingJoin}
      WHERE s.secondary_major IS NOT NULL
        AND TRIM(s.secondary_major) != ''
        AND a.academic_year = :academicYear
        AND a.batch IN (:batches)
        AND UPPER(TRIM(COALESCE(a.category, ''))) = 'MAJOR'
        ${academicYearStandingFilter}

      UNION ALL

      -- 3. MINOR MATCH
      SELECT
        s.student_id,
        s.student_name,
        s.batch,
        a.academic_year,
        a.semester,
        ${semesterNormSql} AS semester_norm,
        UPPER(TRIM(a.course_code)) AS course_code,
        a.course_title,
        a.credits,
        a.id AS annexure_id,
        a.attribute,
        a.category,
        a.area,
        a.department,
        NULLIF(BTRIM(a.short_name), '') AS short_name,
        s.major AS student_major,
        s.secondary_major AS student_secondary_major,
        s.minor AS student_minor,
        ${allocClassSql} AS alloc_class,
        'MINOR' AS source_type,
        ${statusSql} AS status,
        3 AS source_priority
      FROM student_profiles s
      JOIN app.annexure a
        ON ${normalizeAreaSql('a.area')} = ${normalizeAreaSql('s.minor')}
       AND ${normalizeBatchSql('a.batch')} = ${normalizeBatchSql('s.batch')}
      ${batchAcademicStandingJoin}
      WHERE s.minor IS NOT NULL
        AND TRIM(s.minor) != ''
        AND a.academic_year = :academicYear
        AND a.batch IN (:batches)
        AND UPPER(TRIM(COALESCE(a.category, ''))) = 'MINOR'
        ${academicYearStandingFilter}

      UNION ALL

      -- 4. BATCH-WIDE (Rule A2: any category that is NOT Major/Minor)
      SELECT
        s.student_id,
        s.student_name,
        s.batch,
        a.academic_year,
        a.semester,
        ${semesterNormSql} AS semester_norm,
        UPPER(TRIM(a.course_code)) AS course_code,
        a.course_title,
        a.credits,
        a.id AS annexure_id,
        a.attribute,
        a.category,
        a.area,
        a.department,
        NULLIF(BTRIM(a.short_name), '') AS short_name,
        s.major AS student_major,
        s.secondary_major AS student_secondary_major,
        s.minor AS student_minor,
        ${allocClassSql} AS alloc_class,
        'BATCH_WIDE' AS source_type,
        ${statusSql} AS status,
        4 AS source_priority
      FROM student_profiles s
      JOIN app.annexure a
        ON ${normalizeBatchSql('a.batch')} = ${normalizeBatchSql('s.batch')}
      ${batchAcademicStandingJoin}
      WHERE a.academic_year = :academicYear
        AND a.batch IN (:batches)
        ${academicYearStandingFilter}
        AND (
          a.category IS NULL
          OR UPPER(TRIM(a.category)) NOT IN ('MAJOR', 'MINOR')
        )
    ) sub
    WHERE NOT (
      EXISTS (
        SELECT 1
        FROM app.degreeprogressaudit d
        WHERE d.student_id = sub.student_id
          AND UPPER(TRIM(d.course_code)) = sub.course_code
          AND UPPER(TRIM(COALESCE(d.enrollment_status, ''))) IN ('COMPLETED', 'ENROLLED')
      )
      OR EXISTS (
        SELECT 1
        FROM app.pg_degree_progress_audit d
        WHERE d.student_id = sub.student_id
          AND UPPER(TRIM(d.course_code)) = sub.course_code
          AND UPPER(TRIM(COALESCE(d.enrollment_status, ''))) IN ('COMPLETED', 'ENROLLED')
      )
    )
    ORDER BY sub.student_id, sub.annexure_id, sub.source_priority ASC
    ON CONFLICT (cycle_id, student_id, annexure_id) DO UPDATE SET
      run_id = EXCLUDED.run_id,
      student_name = EXCLUDED.student_name,
      academic_year = EXCLUDED.academic_year,
      semester = EXCLUDED.semester,
      semester_norm = EXCLUDED.semester_norm,
      course_code = EXCLUDED.course_code,
      course_title = EXCLUDED.course_title,
      credits = EXCLUDED.credits,
      attribute = EXCLUDED.attribute,
      category = EXCLUDED.category,
      area = EXCLUDED.area,
      department = EXCLUDED.department,
      short_name = EXCLUDED.short_name,
      student_major = EXCLUDED.student_major,
      student_secondary_major = EXCLUDED.student_secondary_major,
      student_minor = EXCLUDED.student_minor,
      alloc_class = EXCLUDED.alloc_class,
      source_type = EXCLUDED.source_type,
      status = EXCLUDED.status,
      updated_at = now()
    WHERE plan_allocation.locked = false;
  `;

  return {
    sql,
    replacements: {
      cycleId,
      runId,
      ...academicYearValues,
      batches: expandedBatches,
      mandatoryAttributes: mandatoryUpper,
    },
  };
}

function buildAllocationYearMismatchCleanupSql({ cycleId, academicYear, batches = [] }) {
  return {
    sql: `
      WITH ${BATCH_ACADEMIC_STANDING_CTE}
      UPDATE app.plan_allocation allocation
      SET status = 'REMOVED',
          locked = false,
          status_reason = 'Annexure year does not match batch academic year',
          updated_at = now()
      FROM app.annexure annexure
      JOIN batch_academic_standing standing
        ON standing.batch_key = ${normalizeBatchSql('annexure.batch')}
      WHERE allocation.cycle_id = :cycleId
        AND allocation.annexure_id = annexure.id
        AND annexure.academic_year = :academicYear
        AND ${annexureYearNumberSql('annexure.year')} IS DISTINCT FROM standing.cohort_year
        AND allocation.status <> 'REMOVED'
    `,
    replacements: {
      cycleId,
      ...getAcademicYearSqlValues(academicYear),
      batches: expandBatchVariants(batches),
    },
  };
}

module.exports = {
  normalizeAreaSql,
  buildAllocationInsertSql,
  buildAllocationYearMismatchCleanupSql,
};
