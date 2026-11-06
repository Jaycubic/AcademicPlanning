'use strict';

const { normalizeBatch, normalizeBatchSql } = require('../normalizers');

function normalizeAcademicYear(value) {
  const normalized = String(value || '').trim().replace(/^AY\s*/i, '');
  const match = normalized.match(/^(20\d{2})-(\d{2}|20\d{2})$/);
  if (!match) return null;

  const startYear = Number(match[1]);
  const expectedEndYear = startYear + 1;
  const matchesFollowingYear = match[2].length === 2
    ? Number(match[2]) === expectedEndYear % 100
    : Number(match[2]) === expectedEndYear;
  if (!matchesFollowingYear) return null;

  return `${match[1]}-${String(expectedEndYear).slice(-2)}`;
}

function getAcademicYearSqlValues(academicYear) {
  const normalized = normalizeAcademicYear(academicYear);
  if (!normalized) {
    throw new TypeError(`Invalid academic year "${academicYear}".`);
  }
  const startYear = Number(normalized.slice(0, 4));
  return {
    academicYear: normalized,
    longAcademicYear: `${startYear}-${startYear + 1}`,
  };
}

function getBatchAcademicYearStanding(rows, batches, academicYear) {
  const targetYear = normalizeAcademicYear(academicYear);
  if (!targetYear) {
    throw new TypeError(`Invalid academic year "${academicYear}".`);
  }

  const yearsByBatch = new Map();
  for (const row of rows || []) {
    const batchKey = normalizeBatch(row.batch);
    if (!batchKey) continue;

    const validYears = Array.isArray(row.valid_academic_years)
      ? row.valid_academic_years
      : [];
    const yearIndexes = validYears.reduce((indexes, value, index) => {
      if (normalizeAcademicYear(value) === targetYear) indexes.push(index);
      return indexes;
    }, []);

    if (yearIndexes.length > 0) {
      const standings = yearsByBatch.get(batchKey) || new Set();
      yearIndexes.forEach(index => standings.add(index + 1));
      yearsByBatch.set(batchKey, standings);
    }
  }

  const missingBatches = [];
  const conflictingBatches = [];
  const standingByBatch = {};
  for (const batch of batches || []) {
    const batchKey = normalizeBatch(batch);
    const standings = yearsByBatch.get(batchKey);
    if (!standings || standings.size === 0) {
      missingBatches.push(batch);
    } else if (standings.size > 1) {
      conflictingBatches.push(batch);
    } else {
      standingByBatch[batchKey] = [...standings][0];
    }
  }

  return { standingByBatch, missingBatches, conflictingBatches };
}

const BATCH_ACADEMIC_STANDING_CTE = `
  batch_academic_standing AS (
    SELECT
      ${normalizeBatchSql('batch_years.batch')} AS batch_key,
      year_entry.ordinality::integer AS cohort_year
    FROM (
      SELECT batch, valid_academic_years
      FROM app.batch_academic_years
      UNION ALL
      SELECT batch, valid_academic_years
      FROM app.pg_academic_years
    ) batch_years
    CROSS JOIN LATERAL jsonb_array_elements_text(
      CASE
        WHEN jsonb_typeof(batch_years.valid_academic_years) = 'array'
          THEN batch_years.valid_academic_years
        ELSE '[]'::jsonb
      END
    ) WITH ORDINALITY AS year_entry(academic_year, ordinality)
    WHERE REGEXP_REPLACE(UPPER(TRIM(year_entry.academic_year)), '^AY[[:space:]]*', '')
            IN (:academicYear, :longAcademicYear)
      AND ${normalizeBatchSql('batch_years.batch')} IN (:batches)
  )
`;

const annexureYearNumberSql = column => `
  CASE
    WHEN TRIM(COALESCE(${column}, ''))
      ~* '^(YEAR[[:space:]]*)?([1-4])(ST|ND|RD|TH)?([[:space:]]*YEAR)?$'
    THEN (regexp_match(
      TRIM(COALESCE(${column}, '')),
      '^(YEAR[[:space:]]*)?([1-4])(ST|ND|RD|TH)?([[:space:]]*YEAR)?$',
      'i'
    ))[2]::integer
    ELSE NULL
  END
`;

module.exports = {
  BATCH_ACADEMIC_STANDING_CTE,
  annexureYearNumberSql,
  getAcademicYearSqlValues,
  getBatchAcademicYearStanding,
  normalizeAcademicYear,
};
