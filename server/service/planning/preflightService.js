// server/service/planning/preflightService.js
'use strict';

const { QueryTypes } = require('sequelize');
const sequelize = require('../../config/connection');
const { academicYearStart, cohortYearIndex, getCycleAcademicYear } = require('./planningConfig');
const { isDemandDrivenBatch } = require('./yearShift');
const { STUDENT_PROFILE_CTE } = require('./studentProfileSql');

/**
 * Runs preflight validation on the database state before initiating a demand run.
 * Read-only. Never modifies database.
 * @param {object} cycle - PlanCycle instance or plain object
 * @returns {Promise<object>} preflight report
 */
async function runPreflight(cycle) {
  const ay = getCycleAcademicYear(cycle);
  const ayStart = academicYearStart(cycle.academic_year);

  const blockers = [];
  const warnings = [];

  const isV2 = cycle.workflow_version === 2;

  // 1. Ledger counts & source_type check
  const [ledgerStats] = isV2
    ? await sequelize.query(
        `SELECT 
           COUNT(*) AS total_rows,
           COUNT(*) FILTER (WHERE source_type IS NOT NULL) AS with_source_type,
           COUNT(*) FILTER (WHERE source_type IS NULL) AS null_source_type
         FROM app.plan_allocation
         WHERE cycle_id = :cycleId`,
        { replacements: { cycleId: cycle.id }, type: QueryTypes.SELECT }
      )
    : await sequelize.query(
        `SELECT 
           COUNT(*) AS total_rows,
           COUNT(*) FILTER (WHERE source_type IS NOT NULL) AS with_source_type,
           COUNT(*) FILTER (WHERE source_type IS NULL) AS null_source_type
         FROM app.annexurestudentcourses
         WHERE academic_year = :ay`,
        { replacements: { ay }, type: QueryTypes.SELECT }
      );

  const totalLedgerRows = parseInt(ledgerStats?.total_rows || '0', 10);
  const nullSourceTypeCount = parseInt(ledgerStats?.null_source_type || '0', 10);

  if (totalLedgerRows === 0) {
    blockers.push({
      code: 'LEDGER_EMPTY',
      message: isV2
        ? `No student allocation rows found in app.plan_allocation for cycle ${cycle.id}. Run Allocation stage first.`
        : `Enable "${ay}" in Criteria and run Populate (annexureStudentCourses) first.`,
    });
  } else if (nullSourceTypeCount > 0) {
    blockers.push({
      code: 'LEDGER_NO_SOURCE_TYPE',
      message: isV2
        ? `Plan allocation contains ${nullSourceTypeCount} rows with NULL source_type for cycle ${cycle.id}.`
        : `Ledger contains ${nullSourceTypeCount} rows with NULL source_type for academic year "${ay}". Re-run populate (Phase 1 Task 7 columns).`,
    });
  }

  const withSourceTypePct = totalLedgerRows > 0
    ? Math.round((parseInt(ledgerStats?.with_source_type || '0', 10) / totalLedgerRows) * 100)
    : 0;

  // 2. Criteria check (only applies to v1 legacy workflow)
  let criteriaEnabled = true;
  if (!isV2) {
    const criteriaRows = await sequelize.query(
      `SELECT enabled FROM app.criteria WHERE academic_year = :ay`,
      { replacements: { ay }, type: QueryTypes.SELECT }
    );
    criteriaEnabled = criteriaRows.length > 0 && Boolean(criteriaRows[0].enabled);
    if (!criteriaEnabled) {
      warnings.push({
        code: 'CRITERIA_DISABLED',
        message: `Criteria entry for academic year "${ay}" is not enabled or missing. (Ledger rows exist anyway).`,
      });
    }
  }

  // 3. Annexure rules check
  const [annexureStats] = await sequelize.query(
    `SELECT COUNT(*) AS total_rows FROM app.annexure WHERE academic_year = :ay`,
    { replacements: { ay }, type: QueryTypes.SELECT }
  );
  const totalAnnexureRows = parseInt(annexureStats?.total_rows || '0', 10);
  if (totalAnnexureRows === 0) {
    blockers.push({
      code: 'NO_ANNEXURE_RULES',
      message: `No curriculum rules found in app.annexure for academic year "${ay}".`,
    });
  }

  // 3b. Prior cycle check (Phase 2 / Defect D6)
  if (cycle.prior_cycle_id) {
    const [priorOfferingCount] = await sequelize.query(
      `SELECT COUNT(*) AS total FROM app.plan_offering WHERE cycle_id = :priorId AND status = 'ACTIVE'`,
      { replacements: { priorId: cycle.prior_cycle_id }, type: QueryTypes.SELECT }
    );
    const priorTotal = parseInt(priorOfferingCount?.total || '0', 10);
    if (priorTotal === 0) {
      blockers.push({
        code: 'PRIOR_CYCLE_EMPTY',
        message: `Prior cycle ${cycle.prior_cycle_id} exists but has 0 ACTIVE offerings.`,
      });
    }
  } else if (cycle.config?.generation?.requirePriorCycle !== false && cycle.config?.requirePriorCycle !== false) {
    blockers.push({
      code: 'PRIOR_CYCLE_EMPTY',
      message: 'No prior planning cycle configured for copy-forward cohorts. Link prior cycle or set requirePriorCycle=false.',
    });
  }

  // 4. Owner coverage check (Phase 13 §6)
  try {
    const { getDerivedOwnershipMap } = require('./ownership/ownershipQueries');
    const derivedMap = await getDerivedOwnershipMap(ay);
    const unresolvedList = [];
    for (const [code, res] of derivedMap.entries()) {
      if (res.unresolved) {
        unresolvedList.push({
          course_code: code,
          reason: res.reason || 'UNKNOWN_DEPARTMENT_TEXT',
        });
        if (unresolvedList.length >= 50) break;
      }
    }
    if (unresolvedList.length > 0) {
      warnings.push({
        code: 'OWNER_COVERAGE',
        message: `${unresolvedList.length} course(s) have unresolved ownership from Annexure. Review in Course Ownership.`,
        items: unresolvedList.map(u => `${u.course_code}: ${u.reason}`),
        unresolved: unresolvedList,
      });
    }
  } catch (err) {
    // In case tables/views are not yet created, do not block preflight
  }

  // 5. Batches in StudentsMajorMinor & Ledger analysis
  const smmBatches = await sequelize.query(
    `${STUDENT_PROFILE_CTE}
     SELECT
       batch,
       COUNT(*) AS total_students,
       COUNT(*) FILTER (WHERE major IS NOT NULL) AS with_major,
       COUNT(*) FILTER (WHERE major IS NULL) AS without_major
     FROM student_profiles
     GROUP BY batch
     ORDER BY batch`,
    { type: QueryTypes.SELECT }
  );

  const ledgerPerBatch = isV2
    ? await sequelize.query(
        `SELECT 
           batch,
           COUNT(DISTINCT student_id) AS ledger_students,
           COUNT(*) AS ledger_rows
         FROM app.plan_allocation
         WHERE cycle_id = :cycleId
         GROUP BY batch`,
        { replacements: { cycleId: cycle.id }, type: QueryTypes.SELECT }
      )
    : await sequelize.query(
        `SELECT 
           batch,
           COUNT(DISTINCT student_id) AS ledger_students,
           COUNT(*) AS ledger_rows
         FROM app.annexurestudentcourses
         WHERE academic_year = :ay
         GROUP BY batch`,
        { replacements: { ay }, type: QueryTypes.SELECT }
      );

  const ledgerBatchMap = new Map();
  for (const lb of ledgerPerBatch) {
    ledgerBatchMap.set(lb.batch, {
      ledger_students: parseInt(lb.ledger_students || '0', 10),
      ledger_rows: parseInt(lb.ledger_rows || '0', 10),
    });
  }

  const eligibleBatches = [];

  for (const bRow of smmBatches) {
    const batch = bRow.batch;
    if (!isDemandDrivenBatch(batch, cycle)) {
      continue;
    }

    const yearIdx = ayStart ? cohortYearIndex(batch, ayStart) : null;
    const lStats = ledgerBatchMap.get(batch) || { ledger_students: 0, ledger_rows: 0 };
    const withoutMajorCount = parseInt(bRow.without_major || '0', 10);

    eligibleBatches.push({
      batch,
      year_index: yearIdx,
      students: parseInt(bRow.total_students || '0', 10),
      with_major: parseInt(bRow.with_major || '0', 10),
      without_major: withoutMajorCount,
      ledger_students: lStats.ledger_students,
      ledger_rows: lStats.ledger_rows,
    });

    if (lStats.ledger_rows === 0) {
      blockers.push({
        code: isV2 ? 'DEMAND_BATCH_NO_ROWS' : 'DEMAND_BATCH_NO_LEDGER',
        message: isV2
          ? `Eligible demand batch "${batch}" has 0 allocation rows in plan_allocation for cycle ${cycle.id}. Run Allocation stage.`
          : `Eligible demand batch "${batch}" has 0 rows in ledger for academic year "${ay}".`,
      });
      warnings.push({
        code: 'BATCH_NO_LEDGER',
        message: isV2
          ? `Eligible demand batch "${batch}" has 0 allocation rows in plan_allocation for cycle ${cycle.id}.`
          : `Eligible demand batch "${batch}" has 0 rows in ledger for academic year "${ay}".`,
      });
    }

    if (withoutMajorCount > 0) {
      warnings.push({
        code: 'STUDENTS_WITHOUT_MAJOR',
        message: `Batch "${batch}" has ${withoutMajorCount} students without a declared major.`,
        batch,
        count: withoutMajorCount,
      });
    }
  }

  // 6. Unmatched Major/Minor names check
  const unmatchedQuery = await sequelize.query(
    `${STUDENT_PROFILE_CTE},
     student_choices AS (
       SELECT batch, 'MAJOR' AS source_type, major AS choice
       FROM student_profiles WHERE major IS NOT NULL
       UNION
       SELECT batch, 'SECONDARY_MAJOR' AS source_type, secondary_major AS choice
       FROM student_profiles WHERE secondary_major IS NOT NULL
       UNION
       SELECT batch, 'MINOR' AS source_type, minor AS choice
       FROM student_profiles WHERE minor IS NOT NULL
     ),
     annexure_departments AS (
       SELECT DISTINCT batch, UPPER(TRIM(category)) AS category,
              REGEXP_REPLACE(REPLACE(UPPER(TRIM(COALESCE(department, ''))), '&', 'AND'), '\\s+', ' ', 'g') AS department
       FROM app.annexure
       WHERE academic_year = :ay
         AND UPPER(TRIM(COALESCE(category, ''))) IN ('MAJOR', 'MINOR')
         AND department IS NOT NULL AND TRIM(department) != ''
     )
     SELECT sc.batch, sc.choice AS department_choice
     FROM student_choices sc
     LEFT JOIN annexure_departments ad
       ON sc.batch = ad.batch
      AND (
        (sc.source_type IN ('MAJOR', 'SECONDARY_MAJOR') AND ad.category = 'MAJOR')
        OR (sc.source_type = 'MINOR' AND ad.category = 'MINOR')
      )
      AND REGEXP_REPLACE(REPLACE(UPPER(TRIM(COALESCE(sc.choice, ''))), '&', 'AND'), '\\s+', ' ', 'g') = ad.department
     WHERE ad.department IS NULL
     ORDER BY sc.batch, department_choice
     LIMIT 50`,
    { replacements: { ay }, type: QueryTypes.SELECT }
  );

  if (unmatchedQuery.length > 0) {
    const items = unmatchedQuery.map(u => `Batch ${u.batch}: "${u.department_choice}"`);
    warnings.push({
      code: 'MAJOR_NAME_UNMATCHED',
      message: `${unmatchedQuery.length} student major/minor selection(s) do not match an Annexure department for "${ay}". These students receive no course allocations for these departments.`,
      items,
    });
  }

  return {
    ok: blockers.length === 0,
    blockers,
    warnings,
    eligible_batches: eligibleBatches,
    criteria_enabled: criteriaEnabled,
    ledger: {
      rows: totalLedgerRows,
      with_source_type_pct: withSourceTypePct,
    },
    annexure_rows: totalAnnexureRows,
  };
}

module.exports = {
  runPreflight,
};
