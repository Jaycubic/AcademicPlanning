const { normalizeBatchSql } = require('./normalizers');

const STUDENT_PROFILE_CTE = `
  WITH student_profiles AS (
    SELECT
      s.student_id,
      s.student_name,
      ${normalizeBatchSql('s.batch')} AS batch,
      COALESCE(
        ${usableProfileValue('audit.major')},
        ${usableProfileValue('s.major')},
        ${usableProfileValue('discipline.major_values[1]')}
      ) AS major,
      COALESCE(
        ${usableProfileValue('s.secondary_major')},
        ${usableProfileValue('discipline.major_values[2]')}
      ) AS secondary_major,
      COALESCE(
        ${usableProfileValue('audit.minor')},
        ${usableProfileValue('s.minor')},
        ${usableProfileValue('discipline.minor_values[1]')}
      ) AS minor
    FROM app.studentsmajorminor s
    LEFT JOIN LATERAL (
      SELECT audit.major, audit.minor
      FROM (
        SELECT major, minor, created_at, id, 0 AS source_priority
        FROM app.degreeprogressaudit
        WHERE student_id = s.student_id
          AND ${normalizeBatchSql('class_year')} = ${normalizeBatchSql('s.batch')}
        UNION ALL
        SELECT major, minor, created_at, id, 1 AS source_priority
        FROM app.pg_degree_progress_audit
        WHERE student_id = s.student_id
          AND ${normalizeBatchSql('class_year')} = ${normalizeBatchSql('s.batch')}
      ) audit
      ORDER BY audit.created_at DESC NULLS LAST, audit.id DESC, audit.source_priority ASC
      LIMIT 1
    ) audit ON true
    LEFT JOIN LATERAL (
      SELECT
        ARRAY(
          SELECT TRIM(matches.match_values[3])
          FROM regexp_matches(
            COALESCE(s.discipline_description, ''),
            '(^|[[:space:]])(Secondary[[:space:]]+)?Major[[:space:]]+in[[:space:]]*([^' || chr(10) || chr(13) || ']+)',
            'gi'
          ) WITH ORDINALITY AS matches(match_values, ordinality)
          ORDER BY matches.ordinality
        ) AS major_values,
        ARRAY(
          SELECT TRIM(matches.match_values[2])
          FROM regexp_matches(
            COALESCE(s.discipline_description, ''),
            '(^|[[:space:]])Minor[[:space:]]+in[[:space:]]*([^' || chr(10) || chr(13) || ']+)',
            'gi'
          ) WITH ORDINALITY AS matches(match_values, ordinality)
          ORDER BY matches.ordinality
        ) AS minor_values
    ) discipline ON true
  )
`;

function usableProfileValue(expression) {
  return `CASE
          WHEN UPPER(TRIM(COALESCE(${expression}, ''))) IN (
            '', 'OPEN', 'UNDECLARED', 'UNDECLARED MINOR', 'UNDECLARED MAJOR',
            'N/A', '#N/A', 'NULL', 'NONE', '-', 'TBD'
          ) THEN NULL
          ELSE NULLIF(TRIM(${expression}), '')
        END`;
}

module.exports = { STUDENT_PROFILE_CTE };
