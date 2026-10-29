// server/service/planning/workflow/setupService.js
'use strict';

const { assertEditable } = require('./stageGuard');
const { bumpVersion } = require('./stageService');
const { logAudit } = require('../auditLogger');
const {
  validateConfig,
  DEFAULT_CONFIG,
  getCycleAcademicYear,
} = require('../planningConfig');
const { normalizeAreaName, normalizeBatch } = require('../normalizers');
const { registerStageExport, addTableSheet } = require('./exportKit');
const { STUDENT_PROFILE_CTE } = require('../studentProfileSql');

/**
 * Pure function: calculates scope batches and categorizes them.
 *
 * @param {Array<{batch: string}>} annexureBatches
 * @param {Array<{batch: string, total_students: number, with_major: number, without_major: number}>} studentBatches
 * @param {Array<{batch: string, valid_academic_years: string[]}>} batchAyRows
 * @param {string} academicYear
 * @param {string[]} [configuredBatches]
 * @returns {object} scope details
 */
function computeScope(annexureBatches, studentBatches, batchAyRows, academicYear, configuredBatches = null) {
  const annexureBatchSet = new Set((annexureBatches || []).map(r => normalizeBatch(r.batch)).filter(Boolean));
  const studentMap = new Map();
  for (const s of (studentBatches || [])) {
    const b = normalizeBatch(s.batch);
    if (b) {
      const prev = studentMap.get(b) || { total_students: 0, with_major: 0, without_major: 0 };
      studentMap.set(b, {
        total_students: prev.total_students + (parseInt(s.total_students, 10) || 0),
        with_major: prev.with_major + (parseInt(s.with_major, 10) || 0),
        without_major: prev.without_major + (parseInt(s.without_major, 10) || 0),
      });
    }
  }

  const batchAyMap = new Map();
  for (const r of (batchAyRows || [])) {
    const b = normalizeBatch(r.batch);
    if (b) {
      const existing = batchAyMap.get(b) || [];
      const newAys = Array.isArray(r.valid_academic_years) ? r.valid_academic_years : [];
      batchAyMap.set(b, Array.from(new Set([...existing, ...newAys])));
    }
  }

  // All distinct batches seen anywhere (canonically normalized)
  const allBatches = Array.from(new Set([
    ...annexureBatchSet,
    ...studentMap.keys(),
    ...batchAyMap.keys(),
  ])).sort();

  const inScope = [];
  const missingAnnexure = [];
  const missingStudents = [];

  const configuredSet = Array.isArray(configuredBatches) && configuredBatches.length > 0
    ? new Set(configuredBatches.map(normalizeBatch))
    : null;

  for (const b of allBatches) {
    const hasAnnexure = annexureBatchSet.has(b);
    const stu = studentMap.get(b) || { total_students: 0, with_major: 0, without_major: 0 };
    const hasStudents = stu.total_students > 0;
    const validAys = batchAyMap.get(b) || [];
    const validForAy = validAys.length === 0 || (academicYear && validAys.includes(academicYear));

    const selected = configuredSet !== null ? configuredSet.has(b) : (hasAnnexure && hasStudents);

    const item = {
      batch: b,
      has_annexure: hasAnnexure,
      has_students: hasStudents,
      valid_for_ay: validForAy,
      total_students: stu.total_students,
      with_major: stu.with_major,
      without_major: stu.without_major,
      selected,
    };

    if (hasAnnexure && hasStudents) {
      inScope.push(item);
    } else if (hasStudents && !hasAnnexure) {
      missingAnnexure.push(item);
    } else if (hasAnnexure && !hasStudents) {
      missingStudents.push(item);
    }
  }

  return {
    all_batches: allBatches,
    in_scope: inScope,
    missing_annexure: missingAnnexure,
    missing_students: missingStudents,
    selected_batches: (configuredBatches && configuredBatches.length > 0)
      ? configuredBatches
      : inScope.map(i => i.batch),
  };
}

/**
 * Pure function: runs data readiness checks and returns findings list.
 *
 * @param {object} params
 * @param {number} params.annexureCount
 * @param {Array<object>} params.scopeSummary
 * @param {Array<{student_id: string, name: string, batch: string}>} params.undeclaredStudents
 * @param {Array<string|{area: string, batch: string}>} params.annexureAreas
 * @param {Array<string>} params.declaredMajorsMinors
 * @param {Array<string>} params.negativeRuleCourses
 * @param {Set<string>} params.annexureCourseCodes
 * @param {object|null} params.priorCycle
 * @returns {Array<object>} findings list
 */
function evaluateReadiness({
  annexureCount,
  scopeSummary,
  undeclaredStudents = [],
  undeclaredStudentCount = null,
  annexureAreas = [],
  declaredMajorsMinors = [],
  negativeRuleCourses = [],
  annexureCourseCodes = new Set(),
  priorCycle = null,
}) {
  const findings = [];

  // 1. Annexure rows exist
  if (!annexureCount || annexureCount === 0) {
    findings.push({
      code: 'NO_ANNEXURE',
      title: 'Missing Annexure Offerings',
      severity: 'BLOCKER',
      count: 0,
      sample: [],
      message: 'No course offerings found in Annexure for this academic year. Course allocation cannot proceed.',
    });
  }

  // 2. Student scope count
  const totalStudentsInScope = (scopeSummary || []).reduce((acc, b) => acc + (b.total_students || 0), 0);
  if (totalStudentsInScope === 0) {
    findings.push({
      code: 'NO_STUDENTS_IN_SCOPE',
      title: 'No Students in Selected Scope',
      severity: 'BLOCKER',
      count: 0,
      sample: [],
      message: 'Selected batches contain 0 students in StudentsMajorMinor.',
    });
  }

  // 3. Undeclared students (A3 rule, e.g. 7 of 853 undeclared)
  if (undeclaredStudents && undeclaredStudents.length > 0) {
    const count = undeclaredStudentCount ?? undeclaredStudents.length;
    findings.push({
      code: 'UNDECLARED_STUDENTS',
      title: 'Students Without Declared Major',
      severity: 'WARNING',
      count,
      sample: undeclaredStudents.slice(0, 10).map(s => `${s.student_id} - ${s.name || 'Unnamed'} (${s.batch})`),
      message: `${count} student(s) in scope have no major assigned. They will only receive common/core courses.`,
    });
  }

  // 4. Annexure Areas not matching any student major/minor (alias problem)
  // Exclude common universal categories like Core, Foundation, Liberal Education, General
  const ignoredAreaPrefixes = new Set(['CORE', 'FOUNDATION', 'GENERAL', 'LIBERAL', 'VALUE ADDED', 'EXPERIENTIAL', 'CAPSTONE']);
  const normalizedMajorsMinors = new Set(
    declaredMajorsMinors.map(m => normalizeAreaName(m)).filter(Boolean)
  );

  const unmatchedAreas = [];
  for (const entry of annexureAreas) {
    const area = typeof entry === 'string' ? entry : entry?.area;
    const norm = normalizeAreaName(area);
    if (!norm) continue;
    const isIgnored = Array.from(ignoredAreaPrefixes).some(p => norm.startsWith(p));
    if (!isIgnored && !normalizedMajorsMinors.has(norm)) {
      unmatchedAreas.push(typeof entry === 'string'
        ? area
        : { area, batch: entry.batch });
    }
  }

  if (unmatchedAreas.length > 0) {
    const unmatchedAreaLabels = unmatchedAreas.map(entry =>
      typeof entry === 'string' ? entry : `${entry.area} (${entry.batch})`
    );
    findings.push({
      code: 'UNMATCHED_AREA',
      title: 'Annexure Areas With No Matching Major/Minor',
      severity: 'WARNING',
      count: unmatchedAreas.length,
      sample: unmatchedAreaLabels.slice(0, 10),
      items: unmatchedAreaLabels,
      message: `${unmatchedAreas.length} Annexure Area value(s) do not match any declared student major or minor (possible alias/spelling mismatch).`,
    });
  }

  // 5. Negative rules referencing course codes not in Annexure
  const missingNegativeCourses = [];
  for (const c of negativeRuleCourses) {
    const code = String(c).trim().toUpperCase();
    if (code && !annexureCourseCodes.has(code)) {
      missingNegativeCourses.push(code);
    }
  }

  if (missingNegativeCourses.length > 0) {
    findings.push({
      code: 'NEGATIVE_RULES_MISSING_COURSE',
      title: 'Negative Prerequisite Rules Missing in Annexure',
      severity: 'WARNING',
      count: missingNegativeCourses.length,
      sample: missingNegativeCourses.slice(0, 10),
      items: missingNegativeCourses,
      message: `${missingNegativeCourses.length} negative prerequisite rule(s) reference course codes not offered in this cycle's Annexure.`,
    });
  }

  // 6. Prior cycle presence check
  if (!priorCycle) {
    findings.push({
      code: 'NO_PRIOR_CYCLE',
      title: 'No Prior Planning Cycle',
      severity: 'INFO',
      count: 0,
      sample: [],
      message: 'No prior planning cycle or baseline found. This cycle will establish initial baseline figures.',
    });
  }

  return findings;
}

/**
 * Loads setup configuration, scope, and readiness findings for a cycle.
 */
async function getSetup(cycleId) {
  const sequelize = require('../../../config/connection');
  const { QueryTypes, Op } = require('sequelize');
  const { PlanCycle } = require('../../../models/planning');

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error(`Cycle ${cycleId} not found`);
    err.status = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }

  const ay = getCycleAcademicYear(cycle);
  const cycleConfig = cycle.config || {};
  const allocConfig = cycleConfig.allocation || DEFAULT_CONFIG.allocation;
  const configuredBatches = Array.isArray(allocConfig.batches) && allocConfig.batches.length > 0
    ? allocConfig.batches
    : null;

  // 1. Annexure distinct batches and course codes
  const [annexureBatchRows, annexureCourseRows, annexureAreaRows] = await Promise.all([
    sequelize.query(
      `SELECT DISTINCT batch FROM app.annexure WHERE academic_year = :ay AND batch IS NOT NULL`,
      { replacements: { ay }, type: QueryTypes.SELECT }
    ),
    sequelize.query(
      `SELECT DISTINCT UPPER(TRIM(course_code)) as course_code FROM app.annexure WHERE academic_year = :ay`,
      { replacements: { ay }, type: QueryTypes.SELECT }
    ),
    sequelize.query(
      `SELECT DISTINCT batch, TRIM(area) AS area
       FROM app.annexure
       WHERE academic_year = :ay AND area IS NOT NULL AND TRIM(area) != ''
         AND UPPER(TRIM(COALESCE(category, ''))) IN ('MAJOR', 'MINOR')`,
      { replacements: { ay }, type: QueryTypes.SELECT }
    ),
  ]);

  const annexureCourseCodes = new Set(annexureCourseRows.map(r => r.course_code).filter(Boolean));

  // 2. Student major/minor stats
  const studentBatchRows = await sequelize.query(
    `${STUDENT_PROFILE_CTE}
     SELECT
       batch,
       COUNT(*) AS total_students,
       COUNT(*) FILTER (WHERE major IS NOT NULL AND TRIM(major) != '' AND TRIM(major) NOT IN ('N/A', '#N/A', 'null')) AS with_major,
       COUNT(*) FILTER (WHERE major IS NULL OR TRIM(major) = '' OR TRIM(major) IN ('N/A', '#N/A', 'null')) AS without_major
     FROM student_profiles
     GROUP BY batch
     ORDER BY batch`,
    { type: QueryTypes.SELECT }
  );

  // 3. Batch academic years
  const batchAyRows = await sequelize.query(
    `SELECT batch, valid_academic_years FROM app.batch_academic_years`,
    { type: QueryTypes.SELECT }
  );

  // 4. Negative prerequisites
  const negativeRuleRows = await sequelize.query(
    `SELECT DISTINCT TRIM(course_code) as course_code FROM app.negative_prerequisites WHERE course_code IS NOT NULL`,
    { type: QueryTypes.SELECT }
  );
  const negativeRuleCourses = negativeRuleRows.map(r => r.course_code).filter(Boolean);

  // 5. Prior cycle lookup
  const priorCycle = await PlanCycle.findOne({
    where: {
      id: { [Op.ne]: cycleId },
      status: { [Op.in]: ['LOCKED', 'FINAL', 'COMPLETED', 'UNDER_REVIEW'] },
    },
    order: [['created_at', 'DESC']],
  });

  // Compute scope
  const scope = computeScope(
    annexureBatchRows,
    studentBatchRows,
    batchAyRows,
    ay,
    configuredBatches
  );

  const selectedStudentBatches = scope.selected_batches;
  const selectedBatchPredicate = selectedStudentBatches.length > 0
    ? 'AND batch IN (:selectedBatches)'
    : 'AND false';
  const [declaredMajorsMinorsRows, undeclaredStudentRows, undeclaredStudentCountRows] = await Promise.all([
    sequelize.query(
      `${STUDENT_PROFILE_CTE}
       SELECT DISTINCT TRIM(val) AS name
       FROM (
         SELECT major AS val
         FROM student_profiles
         WHERE major IS NOT NULL AND TRIM(major) != '' ${selectedBatchPredicate}
         UNION
         SELECT secondary_major AS val
         FROM student_profiles
         WHERE secondary_major IS NOT NULL AND TRIM(secondary_major) != '' ${selectedBatchPredicate}
         UNION
         SELECT minor AS val
         FROM student_profiles
         WHERE minor IS NOT NULL AND TRIM(minor) != '' ${selectedBatchPredicate}
       ) sub`,
      {
        replacements: selectedStudentBatches.length > 0 ? { selectedBatches: selectedStudentBatches } : {},
        type: QueryTypes.SELECT,
      }
    ),
    sequelize.query(
      `${STUDENT_PROFILE_CTE}
       SELECT student_id, student_name AS name, batch
       FROM student_profiles
       WHERE (major IS NULL OR TRIM(major) = '' OR TRIM(major) IN ('N/A', '#N/A', 'null'))
         ${selectedBatchPredicate}
       ORDER BY batch, student_id
       LIMIT 50`,
      {
        replacements: selectedStudentBatches.length > 0 ? { selectedBatches: selectedStudentBatches } : {},
        type: QueryTypes.SELECT,
      }
    ),
    sequelize.query(
      `${STUDENT_PROFILE_CTE}
       SELECT COUNT(*)::int AS count
       FROM student_profiles
       WHERE (major IS NULL OR TRIM(major) = '' OR TRIM(major) IN ('N/A', '#N/A', 'null'))
         ${selectedBatchPredicate}`,
      {
        replacements: selectedStudentBatches.length > 0 ? { selectedBatches: selectedStudentBatches } : {},
        type: QueryTypes.SELECT,
      }
    ),
  ]);
  const declaredMajorsMinors = declaredMajorsMinorsRows.map(r => r.name).filter(Boolean);
  const annexureAreas = annexureAreaRows
    .filter(row => scope.selected_batches.includes(row.batch))
    .map(row => ({ area: row.area, batch: row.batch }))
    .filter(row => row.area);

  // Readiness evaluation
  const readiness = evaluateReadiness({
    annexureCount: annexureCourseCodes.size,
    scopeSummary: scope.in_scope.filter(batch => scope.selected_batches.includes(batch.batch)),
    undeclaredStudents: undeclaredStudentRows,
    undeclaredStudentCount: undeclaredStudentCountRows[0]?.count || 0,
    annexureAreas,
    declaredMajorsMinors,
    negativeRuleCourses,
    annexureCourseCodes,
    priorCycle,
  });

  return {
    cycle_id: cycle.id,
    academic_year: ay,
    scope,
    attributeRules: allocConfig.attributeRules || DEFAULT_CONFIG.allocation.attributeRules,
    batchWideCategories: allocConfig.batchWideCategories || DEFAULT_CONFIG.allocation.batchWideCategories,
    excludeCompleted: true,
    minTermCredits: allocConfig.minTermCredits || { UG: null, PG: null },
    prior_cycle: priorCycle ? { id: priorCycle.id, name: priorCycle.name, academic_year: priorCycle.academic_year } : null,
    readiness,
  };
}

/**
 * Updates setup configuration for a cycle.
 */
async function saveSetup(cycleId, setupPayload, user) {
  const { PlanCycle, PlanStageState } = require('../../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error(`Cycle ${cycleId} not found`);
    err.status = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }

  const existingConfig = cycle.config || {};
  const currentAlloc = existingConfig.allocation || DEFAULT_CONFIG.allocation;
  const isUnconfigured = !Array.isArray(currentAlloc.batches) || currentAlloc.batches.length === 0;

  const stage = await PlanStageState.findOne({ where: { cycle_id: cycleId, stage_key: 'SETUP' } });
  if (stage && stage.status === 'COMPLETED') {
    if (!isUnconfigured) {
      // Reopen stage so downstream dependencies know setup was altered
      stage.status = 'REOPENED';
      stage.reopened_at = new Date();
      stage.reopened_by = user?.userId ? parseInt(user.userId, 10) : (user?.id || null);
      stage.note = 'Setup modified after completion';
      stage.data_version = (stage.data_version || 0) + 1;
      await stage.save();
    }
  } else {
    // Stage edit guard: R6 enforcement
    await assertEditable(cycleId, 'SETUP');
  }

  const newAllocationConfig = {
    ...currentAlloc,
    batches: setupPayload.batches !== undefined
      ? Array.from(new Set((setupPayload.batches || []).map(normalizeBatch).filter(Boolean)))
      : currentAlloc.batches,
    academicYear: getCycleAcademicYear(cycle),
    attributeRules: setupPayload.attributeRules || currentAlloc.attributeRules,
    batchWideCategories: setupPayload.batchWideCategories || currentAlloc.batchWideCategories,
    excludeCompleted: true,
    minTermCredits: setupPayload.minTermCredits || currentAlloc.minTermCredits,
  };

  const updatedConfig = {
    ...existingConfig,
    allocation: newAllocationConfig,
  };

  // Validate the resulting config
  validateConfig(updatedConfig);

  const before = cycle.toJSON();
  cycle.config = updatedConfig;
  cycle.updated_at = new Date();
  await cycle.save();

  // Bump version on SETUP so downstream stages become aware of edits
  await bumpVersion(cycleId, 'SETUP');

  await logAudit({
    cycleId,
    entity: 'CYCLE_CONFIG',
    entityId: cycle.id,
    action: 'SETUP_UPDATE',
    before: before.config?.allocation || {},
    after: newAllocationConfig,
    user,
  });

  return await getSetup(cycleId);
}

// ---------------------------------------------------------------------------
// Register Stage Export for SETUP
// ---------------------------------------------------------------------------
registerStageExport('SETUP', async (cycle, _query, wb) => {
  const setupData = await getSetup(cycle.id);

  // Sheet 1: Scope
  const scopeRows = (setupData.scope?.in_scope || []).map(b => ({
    batch: b.batch,
    selected: b.selected ? 'YES' : 'NO',
    total_students: b.total_students,
    with_major: b.with_major,
    without_major: b.without_major,
    has_annexure: b.has_annexure ? 'YES' : 'NO',
    valid_for_ay: b.valid_for_ay ? 'YES' : 'NO',
  }));

  await addTableSheet(wb, 'Scope Batches', [
    { header: 'Batch', key: 'batch', width: 16 },
    { header: 'Selected', key: 'selected', width: 12 },
    { header: 'Total Students', key: 'total_students', width: 15 },
    { header: 'With Major', key: 'with_major', width: 14 },
    { header: 'Without Major', key: 'without_major', width: 16 },
    { header: 'In Annexure', key: 'has_annexure', width: 14 },
    { header: 'Valid For AY', key: 'valid_for_ay', width: 14 },
  ], scopeRows);

  // Sheet 2: Readiness Findings
  const readinessRows = (setupData.readiness || []).map(f => ({
    code: f.code,
    title: f.title,
    severity: f.severity,
    count: f.count,
    sample: (f.items || f.sample || []).join('; '),
    message: f.message,
  }));

  await addTableSheet(wb, 'Readiness Findings', [
    { header: 'Code', key: 'code', width: 22 },
    { header: 'Title', key: 'title', width: 28 },
    { header: 'Severity', key: 'severity', width: 14 },
    { header: 'Count', key: 'count', width: 12 },
    { header: 'Sample', key: 'sample', width: 35 },
    { header: 'Message', key: 'message', width: 50 },
  ], readinessRows);

  // Sheet 3: Batches with missing data
  const missingRows = [
    ...(setupData.scope?.missing_annexure || []).map(m => ({
      batch: m.batch,
      issue: 'Has students but NO Annexure offerings',
      total_students: m.total_students,
    })),
    ...(setupData.scope?.missing_students || []).map(m => ({
      batch: m.batch,
      issue: 'In Annexure offerings but NO students',
      total_students: 0,
    })),
  ];

  await addTableSheet(wb, 'Scope Anomalies', [
    { header: 'Batch', key: 'batch', width: 18 },
    { header: 'Issue', key: 'issue', width: 40 },
    { header: 'Total Students', key: 'total_students', width: 16 },
  ], missingRows);
});

module.exports = {
  computeScope,
  evaluateReadiness,
  getSetup,
  saveSetup,
};
