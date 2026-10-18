'use strict';

const STUDENT_PROFILE_CTE = `
  WITH student_profiles AS (
    SELECT
      s.student_id,
      s.student_name,
      s.batch,
      COALESCE(
        CASE WHEN UPPER(TRIM(COALESCE(audit.major, ''))) NOT IN ('', 'N/A', '#N/A', 'NULL')
          THEN TRIM(audit.major) END,
        CASE WHEN UPPER(TRIM(COALESCE(s.major, ''))) NOT IN ('', 'N/A', '#N/A', 'NULL')
          THEN TRIM(s.major) END
      ) AS major,
      s.secondary_major,
      COALESCE(
        CASE WHEN UPPER(TRIM(COALESCE(audit.minor, ''))) NOT IN ('', 'N/A', '#N/A', 'NULL')
          THEN TRIM(audit.minor) END,
        CASE WHEN UPPER(TRIM(COALESCE(s.minor, ''))) NOT IN ('', 'N/A', '#N/A', 'NULL')
          THEN TRIM(s.minor) END
      ) AS minor
    FROM app.studentsmajorminor s
    LEFT JOIN LATERAL (
      SELECT audit.major, audit.minor
      FROM (
        SELECT major, minor, created_at, id, 0 AS source_priority
        FROM app.degreeprogressaudit
        WHERE student_id = s.student_id
          AND UPPER(TRIM(class_year)) = UPPER(TRIM(s.batch))
        UNION ALL
        SELECT major, minor, created_at, id, 1 AS source_priority
        FROM app.pg_degree_progress_audit
        WHERE student_id = s.student_id
          AND UPPER(TRIM(class_year)) = UPPER(TRIM(s.batch))
      ) audit
      ORDER BY audit.created_at DESC NULLS LAST, audit.id DESC, audit.source_priority ASC
      LIMIT 1
    ) audit ON true
  )
`;

module.exports = { STUDENT_PROFILE_CTE };
