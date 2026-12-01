// server/service/planning/allocation/allocationService.js
'use strict';

const { Op, QueryTypes } = require('sequelize');
const { assertEditable } = require('../workflow/stageGuard');
const { bumpVersion } = require('../workflow/stageService');
const { logAudit } = require('../auditLogger');
const {
  buildAllocationInsertSql,
  buildAllocationYearMismatchCleanupSql,
} = require('./allocationSql');
const { enforceNegativeCrossListing } = require('./negativeEnforcer');
const { buildAllocationWhereClause } = require('./allocationQueryBuilder');
const { registerStageExport, addTableSheet } = require('../workflow/exportKit');
const { getCycleAcademicYear } = require('../planningConfig');
const { expandBatchVariants, normalizeBatch } = require('../normalizers');
const { syncYear1Blueprint } = require('./year1Blueprint');
const { getBatchAcademicYearStanding } = require('./batchAcademicYear');

function getUserId(user) {
  if (!user) return null;
  return user.userId ? parseInt(user.userId, 10) : (user.id ? parseInt(user.id, 10) : null);
}

/**
 * Runs the complete course allocation engine.
 *
 * 1. Checks that stage ALLOCATION is editable and combined SETUP is COMPLETED.
 * 2. Creates a PlanAllocationRun record.
 * 3. Executes set-based SQL to allocate Core courses and tag Electives.
 * 4. Enforces negative cross-listing rules and degree-audit history before retaining allocations.
 * 5. Identifies and handles orphaned/removed rows (Core is never removed, flagged as orphaned_core).
 * 6. Computes comprehensive run statistics.
 * 7. Bumps data_version for stage ALLOCATION and logs audit.
 */
async function runAllocation(cycleId, user = null, opts = {}) {
  await assertEditable(cycleId, 'ALLOCATION');

  const {
    PlanCycle,
    PlanStageState,
    PlanAllocation,
    PlanAllocationRun,
  } = require('../../../models/planning');
  const StudentsMajorMinor = require('../../../models/StudentsMajorMinor');
  const sequelize = PlanAllocation.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  // Setup, including negative cross-listing review, must be completed.
  const setupStage = await PlanStageState.findOne({
    where: { cycle_id: cycleId, stage_key: 'SETUP' },
  });
  if (!setupStage || setupStage.status !== 'COMPLETED') {
    const error = new Error('Setup must be COMPLETED before running Allocation');
    error.status = 409;
    error.code = 'STAGE_BLOCKED';
    throw error;
  }

  const allocConfig = cycle.config?.allocation || {};
  const academicYear = getCycleAcademicYear(cycle);
  let batches = allocConfig.batches || [];
  const attributeRules = allocConfig.attributeRules || {};
  const excludeCompleted = true;

  // Fallback: if batches were not explicitly saved, resolve the in-scope batches from Setup stage
  if (!batches || batches.length === 0) {
    const setupService = require('../workflow/setupService');
    const setupData = await setupService.getSetup(cycleId);
    batches = setupData?.scope?.selected_batches || setupData?.scope?.in_scope?.map(b => b.batch) || [];

    if (batches.length > 0) {
      cycle.config = {
        ...(cycle.config || {}),
        allocation: {
          ...(cycle.config?.allocation || {}),
          batches,
          academicYear,
          attributeRules: allocConfig.attributeRules || setupData.attributeRules,
          excludeCompleted: true,
        },
      };
      await cycle.save({ transaction: opts.transaction });
    }
  }

  if (!batches || batches.length === 0) {
    const error = new Error('No batches configured for allocation in Setup stage');
    error.status = 400;
    throw error;
  }

  const BatchAcademicYears = require('../../../models/BatchAcademicYears');
  const PgAcademicYears = require('../../../models/PgAcademicYears');
  const getBatchYearQuery = () => ({
    where: { batch: { [Op.in]: expandBatchVariants(batches) } },
    attributes: ['batch', 'valid_academic_years'],
    raw: true,
  });
  const [ugBatchYearRows, pgBatchYearRows] = await Promise.all([
    BatchAcademicYears.findAll(getBatchYearQuery()),
    PgAcademicYears.findAll(getBatchYearQuery()),
  ]);
  const batchYearRows = [...ugBatchYearRows, ...pgBatchYearRows];
  const batchStanding = getBatchAcademicYearStanding(batchYearRows, batches, academicYear);
  if (batchStanding.missingBatches.length > 0) {
    const error = new Error(
      `Cannot allocate because the selected academic year is not mapped for these batches: ${batchStanding.missingBatches.join(', ')}. Update batch academic years and retry.`
    );
    error.status = 409;
    error.code = 'BATCH_ACADEMIC_YEAR_NOT_CONFIGURED';
    throw error;
  }
  if (batchStanding.conflictingBatches.length > 0) {
    const error = new Error(
      `Cannot allocate because batch academic-year mappings conflict for: ${batchStanding.conflictingBatches.join(', ')}. Resolve duplicate batch mappings and retry.`
    );
    error.status = 409;
    error.code = 'BATCH_ACADEMIC_YEAR_CONFLICT';
    throw error;
  }

  // Phase 12B Concurrency: check for existing QUEUED or RUNNING run
  const activeRun = await PlanAllocationRun.findOne({
    where: {
      cycle_id: cycleId,
      status: { [Op.in]: ['QUEUED', 'RUNNING'] },
    },
    order: [['id', 'DESC']],
  });
  if (activeRun) {
    const elapsedMs = Date.now() - new Date(activeRun.started_at || activeRun.created_at).getTime();
    // If the active run has been in RUNNING/QUEUED state for > 3 minutes, it is an orphaned run from a past abort/restart
    if (elapsedMs > 180000) {
      console.warn(`[allocationService] Found stale active run #${activeRun.id} (${Math.round(elapsedMs / 1000)}s old). Marking FAILED to permit retry.`);
      await activeRun.update({
        status: 'FAILED',
        error: 'Run timed out or worker process was restarted',
        finished_at: new Date(),
      });
    } else {
      const error = new Error(`An allocation run (#${activeRun.id}) is already ${activeRun.status} for cycle ${cycleId}`);
      error.status = 409;
      error.code = 'ALLOCATION_RUN_IN_PROGRESS';
      throw error;
    }
  }

  // 1. Create run record
  const run = await PlanAllocationRun.create({
    cycle_id: cycleId,
    status: 'RUNNING',
    params: {
      academicYear,
      batches,
      cohortYears: batchStanding.standingByBatch,
      attributeRules,
      excludeCompleted,
    },
    requested_by: getUserId(user),
    job_id: opts.jobId || null,
    started_at: new Date(),
    created_at: new Date(),
  });

  try {
    opts.onProgress?.(10);

    // 1b. First-year batches: refresh the year-1 blueprint from their real Annexure, or copy the blueprint forward
    //     into the Annexure when the new intake's own rows have not been loaded yet.
    const cohortYearByBatch = {};
    for (const b of batches) cohortYearByBatch[b] = batchStanding.standingByBatch[normalizeBatch(b)];
    const blueprintSync = await syncYear1Blueprint(sequelize, { academicYear, batches, cohortYearByBatch });
    if (blueprintSync.missing.length > 0) {
      console.warn(`[allocationService] No year-1 blueprint to copy forward for: ${blueprintSync.missing.join(', ')}`);
    }

    // 2. Execute set-based insert / upsert statement
    const { sql, replacements } = buildAllocationInsertSql({
      cycleId,
      runId: run.id,
      academicYear,
      batches,
      mandatoryAttributes: attributeRules.mandatory,
      excludeCompleted,
    });

    await sequelize.query(sql, {
      replacements,
      type: QueryTypes.INSERT,
    });

    const yearMismatchCleanup = buildAllocationYearMismatchCleanupSql({
      cycleId,
      academicYear,
      batches,
    });
    await sequelize.query(yearMismatchCleanup.sql, {
      replacements: yearMismatchCleanup.replacements,
      type: QueryTypes.UPDATE,
    });

    await PlanAllocation.update(
      {
        status: 'REMOVED',
        locked: false,
        status_reason: 'Allocation is outside the cycle academic year',
        updated_at: new Date(),
      },
      {
        where: {
          cycle_id: cycleId,
          [Op.or]: [
            { academic_year: { [Op.ne]: academicYear } },
            { academic_year: { [Op.is]: null } },
          ],
        },
      }
    );

    if (excludeCompleted) {
      await sequelize.query(
        `UPDATE app.plan_allocation pa
         SET status = 'REMOVED',
             locked = false,
             status_reason = 'Course is already enrolled or completed according to degree audit',
             updated_at = now()
         WHERE pa.cycle_id = :cycleId
           AND (
             EXISTS (
               SELECT 1
               FROM app.degreeprogressaudit d
               WHERE d.student_id = pa.student_id
                 AND UPPER(TRIM(d.course_code)) = UPPER(TRIM(pa.course_code))
                 AND UPPER(TRIM(COALESCE(d.enrollment_status, ''))) IN ('COMPLETED', 'ENROLLED')
             )
             OR EXISTS (
               SELECT 1
               FROM app.pg_degree_progress_audit d
               WHERE d.student_id = pa.student_id
                 AND UPPER(TRIM(d.course_code)) = UPPER(TRIM(pa.course_code))
                 AND UPPER(TRIM(COALESCE(d.enrollment_status, ''))) IN ('COMPLETED', 'ENROLLED')
             )
           )`,
        { replacements: { cycleId }, type: QueryTypes.UPDATE }
      );
    }

    opts.onProgress?.(50);

    // 3. Enforce negative cross-listing rules & past degree audit
    await enforceNegativeCrossListing({
      cycleId,
      excludeCompleted,
      onProgress: (pct) => {
        const mappedPct = 50 + Math.round((pct * 0.35));
        opts.onProgress?.(mappedPct);
      },
    });

    opts.onProgress?.(85);

    // 4. Handle rows from previous runs no longer matching scope
    // Rules:
    // - Non-core, unlocked rows: status = 'REMOVED'
    // - Core rows that disappeared: NEVER removed! Counted as orphaned_core
    // Use SQL subquery instead of loading all annexure IDs into JS array
    // This avoids a huge NOT IN (...thousands of IDs...) clause and saves memory
    await sequelize.query(
      `UPDATE app.plan_allocation
       SET status = 'REMOVED',
           locked = false,
           status_reason = 'Course no longer present in Annexure for scoped batches',
           updated_at = now()
       WHERE cycle_id = :cycleId
         AND locked = false
         AND alloc_class = 'ELECTIVE'
         AND annexure_id NOT IN (
           SELECT id FROM app.annexure
           WHERE academic_year = :academicYear
             AND batch IN (:batches)
         )`,
      { replacements: { cycleId, academicYear, batches }, type: QueryTypes.UPDATE }
    );

    // Count orphaned Core rows (kept ALLOCATED) — also via subquery
    const [orphanedResult] = await sequelize.query(
      `SELECT count(*)::int AS count
       FROM app.plan_allocation
       WHERE cycle_id = :cycleId
         AND alloc_class = 'CORE'
         AND annexure_id NOT IN (
           SELECT id FROM app.annexure
           WHERE academic_year = :academicYear
             AND batch IN (:batches)
         )`,
      { replacements: { cycleId, academicYear, batches }, type: QueryTypes.SELECT }
    );
    const orphanedCoreCount = orphanedResult?.count || 0;

    // Auto-seed all allocated curriculum electives as ACTIVE by default
    await sequelize.query(
      `INSERT INTO app.plan_course_decision
         (cycle_id, batch, semester_norm, course_code, decision, reason_code, reason, decided_at)
       SELECT DISTINCT a.cycle_id, a.batch, a.semester_norm, a.course_code,
              'ACTIVE', 'CURRICULUM', 'Auto-approved curriculum elective from allocation', now()
       FROM app.plan_allocation a
       LEFT JOIN app.plan_course_decision d
         ON d.cycle_id = a.cycle_id
        AND d.batch = a.batch
        AND d.semester_norm = a.semester_norm
        AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
       WHERE a.cycle_id = :cycleId
         AND a.alloc_class = 'ELECTIVE'
         AND a.status != 'REMOVED'
         AND d.id IS NULL
       ON CONFLICT (cycle_id, batch, semester_norm, course_code)
       DO NOTHING`,
      { replacements: { cycleId }, type: QueryTypes.INSERT }
    );

    opts.onProgress?.(92);

    // 5. Compute comprehensive stats via set-based SQL aggregation (prevents allocating 300k+ objects in memory)
    const [overallStats] = await sequelize.query(`
      SELECT
        COUNT(*) FILTER (WHERE status != 'REMOVED' AND alloc_class = 'CORE')::int AS core_rows,
        COUNT(*) FILTER (WHERE status != 'REMOVED' AND alloc_class != 'CORE')::int AS elective_tags,
        COUNT(*) FILTER (WHERE status != 'REMOVED' AND source_type = 'BATCH_WIDE')::int AS batch_wide_rows,
        COUNT(*) FILTER (WHERE status = 'BLOCKED_NEGATIVE')::int AS blocked,
        COUNT(*) FILTER (WHERE status != 'REMOVED' AND alloc_class = 'CORE' AND conflict_with IS NOT NULL AND array_length(conflict_with, 1) > 0)::int AS core_conflicts,
        COUNT(*) FILTER (WHERE status != 'REMOVED')::int AS total_rows,
        COUNT(DISTINCT student_id) FILTER (WHERE status != 'REMOVED')::int AS distinct_students_with_rows
      FROM app.plan_allocation
      WHERE cycle_id = :cycleId
    `, {
      replacements: { cycleId },
      type: QueryTypes.SELECT,
    });

    const perBatchRows = await sequelize.query(`
      SELECT
        batch,
        COUNT(*) FILTER (WHERE status != 'REMOVED' AND alloc_class = 'CORE')::int AS core,
        COUNT(*) FILTER (WHERE status != 'REMOVED' AND alloc_class != 'CORE')::int AS elective,
        COUNT(*) FILTER (WHERE status = 'BLOCKED_NEGATIVE')::int AS blocked,
        COUNT(*) FILTER (WHERE status != 'REMOVED')::int AS total
      FROM app.plan_allocation
      WHERE cycle_id = :cycleId
      GROUP BY batch
    `, {
      replacements: { cycleId },
      type: QueryTypes.SELECT,
    });

    const perBatch = {};
    for (const b of batches) {
      perBatch[b] = { core: 0, elective: 0, blocked: 0, total: 0 };
    }
    for (const row of perBatchRows) {
      if (row.batch) {
        perBatch[row.batch] = {
          core: row.core || 0,
          elective: row.elective || 0,
          blocked: row.blocked || 0,
          total: row.total || 0,
        };
      }
    }

    const totalScopedStudents = await StudentsMajorMinor.count({
      where: { batch: { [Op.in]: batches } },
    });
    const studentsWithRowsCount = overallStats?.distinct_students_with_rows || 0;
    const studentsWithoutRows = Math.max(0, totalScopedStudents - studentsWithRowsCount);

    const stats = {
      year1_blueprint: blueprintSync,
      core_rows: overallStats?.core_rows || 0,
      elective_tags: overallStats?.elective_tags || 0,
      batch_wide_rows: overallStats?.batch_wide_rows || 0,
      blocked: overallStats?.blocked || 0,
      core_conflicts: overallStats?.core_conflicts || 0,
      students_without_rows: studentsWithoutRows,
      orphaned_core: orphanedCoreCount,
      total_rows: overallStats?.total_rows || 0,
      per_batch: perBatch,
    };

    // 6. Complete run record
    run.status = 'SUCCEEDED';
    run.stats = stats;
    run.finished_at = new Date();
    await run.save();

    await bumpVersion(cycleId, 'ALLOCATION');

    await logAudit({
      cycleId,
      entity: 'ALLOCATION_RUN',
      entityId: run.id,
      action: 'RUN_ALLOCATION',
      after: { runId: run.id, stats },
      user,
    });

    opts.onProgress?.(100);

    return run;
  } catch (err) {
    run.status = 'FAILED';
    run.error = err.message;
    run.finished_at = new Date();
    await run.save();
    throw err;
  }
}

/**
 * Lists allocation runs for a cycle.
 */
async function getRuns(cycleId) {
  const { PlanAllocationRun } = require('../../../models/planning');
  return await PlanAllocationRun.findAll({
    where: { cycle_id: cycleId },
    order: [['created_at', 'DESC']],
  });
}

/**
 * Gets a single allocation run.
 */
async function getRun(cycleId, runId) {
  const { PlanAllocationRun } = require('../../../models/planning');
  const run = await PlanAllocationRun.findOne({
    where: { id: runId, cycle_id: cycleId },
  });
  if (!run) {
    const error = new Error(`Allocation run ${runId} not found`);
    error.status = 404;
    throw error;
  }
  return run;
}

/**
 * Returns paginated allocation rows using query builder.
 */
async function getRows(cycleId, query = {}) {
  const { PlanAllocation } = require('../../../models/planning');
  const { buildAllocationWhereClause } = require('./allocationQueryBuilder');

  const { whereSql, replacements } = buildAllocationWhereClause(cycleId, query);

  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(parseInt(query.limit, 10) || 50, 200);
  const offset = (page - 1) * limit;

  const sortField = query.sortField || 'student_name';
  const sortDir = (query.sortDir || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';

  const countQuery = `SELECT count(*)::int AS count FROM app.plan_allocation ${whereSql};`;
  const [countResult] = await PlanAllocation.sequelize.query(countQuery, {
    replacements,
    type: QueryTypes.SELECT,
  });
  const total = countResult?.count || 0;

  const dataQuery = `
    SELECT * FROM app.plan_allocation
    ${whereSql}
    ORDER BY ${sortField} ${sortDir}, course_code ASC
    LIMIT :limit OFFSET :offset;
  `;

  const rows = await PlanAllocation.sequelize.query(dataQuery, {
    replacements: { ...replacements, limit, offset },
    type: QueryTypes.SELECT,
  });

  return {
    data: rows,
    total,
    page,
    pages: Math.ceil(total / limit) || 1,
  };
}

/**
 * Returns allocations for a specific student grouped into Core, Elective, and Conflicts.
 */
async function getStudentAllocations(cycleId, studentId) {
  const { PlanAllocation } = require('../../../models/planning');

  const rows = await PlanAllocation.findAll({
    where: { cycle_id: cycleId, student_id: String(studentId) },
    order: [['alloc_class', 'ASC'], ['course_code', 'ASC']],
  });

  const allocatedCore = [];
  const electiveOptions = [];
  const conflicts = [];

  for (const r of rows) {
    if (r.status === 'REMOVED') continue;

    if (r.alloc_class === 'CORE') {
      allocatedCore.push(r);
    } else {
      electiveOptions.push(r);
    }

    if (Array.isArray(r.conflict_with) && r.conflict_with.length > 0) {
      conflicts.push(r);
    }
  }

  // Same student profile on every row of a run; take the first row that has a value.
  const profile = (field) => rows.find(r => r[field])?.[field] || null;

  return {
    student_id: studentId,
    student_name: rows[0]?.student_name || null,
    batch: rows[0]?.batch || null,
    student_major: profile('student_major'),
    student_secondary_major: profile('student_secondary_major'),
    student_minor: profile('student_minor'),
    allocatedCore,
    electiveOptions,
    conflicts,
  };
}

/**
 * Returns all unacknowledged conflicts in the cycle.
 * Uses SQL-side filtering to avoid loading 100K+ rows into Node memory.
 */
async function getConflicts(cycleId, query = {}) {
  const { PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;

  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(parseInt(query.limit, 10) || 100, 500);
  const offset = (page - 1) * limit;

  const baseSql = `
    FROM app.plan_allocation
    WHERE cycle_id = :cycleId
      AND conflict_ack = false
      AND status NOT IN ('REMOVED', 'BLOCKED_NEGATIVE')
      AND conflict_with IS NOT NULL
      AND array_length(conflict_with, 1) > 0
  `;

  const [countResult] = await sequelize.query(
    `SELECT count(*)::int AS count ${baseSql}`,
    { replacements: { cycleId }, type: QueryTypes.SELECT }
  );

  const conflicts = await sequelize.query(
    `SELECT * ${baseSql} ORDER BY batch ASC, student_name ASC LIMIT :limit OFFSET :offset`,
    { replacements: { cycleId, limit, offset }, type: QueryTypes.SELECT }
  );

  return {
    count: countResult?.count || 0,
    conflicts,
    page,
    pages: Math.ceil((countResult?.count || 0) / limit) || 1,
  };
}

/**
 * Admin confirms retention of an allocated core row with a conflicting alternative.
 */
async function acknowledgeConflict(cycleId, allocationId, user) {
  await assertEditable(cycleId, 'ALLOCATION');

  const { PlanAllocation } = require('../../../models/planning');

  const row = await PlanAllocation.findOne({
    where: { id: allocationId, cycle_id: cycleId },
  });

  if (!row) {
    const error = new Error(`Allocation row ${allocationId} not found in cycle ${cycleId}`);
    error.status = 404;
    throw error;
  }
  if (
    row.alloc_class !== 'CORE'
    || row.status === 'BLOCKED_NEGATIVE'
    || !Array.isArray(row.conflict_with)
    || row.conflict_with.length === 0
  ) {
    const error = new Error('Only an allocated core course with a current conflict can be acknowledged');
    error.status = 409;
    error.code = 'CONFLICT_NOT_ACKNOWLEDGEABLE';
    throw error;
  }

  row.conflict_ack = true;
  row.locked = true; // Lock decision so subsequent runs preserve it
  row.decided_by = getUserId(user);
  row.decided_at = new Date();
  row.updated_at = new Date();
  await row.save();

  await bumpVersion(cycleId, 'ALLOCATION');

  await logAudit({
    cycleId,
    entity: 'PLAN_ALLOCATION',
    entityId: row.id,
    action: 'ACKNOWLEDGE_CONFLICT',
    after: row.toJSON(),
    user,
  });

  return row;
}

// ── Register Allocation Export ──────────────────────────────────────────────
registerStageExport('ALLOCATION', async (cycle, query, wb) => {
  const { PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;

  // Sheet 1: Allocated Core (~11,500 rows)
  const coreRows = await PlanAllocation.findAll({
    attributes: [
      'student_id', 'student_name', 'batch', 'semester_norm',
      'course_code', 'course_title', 'credits', 'attribute',
      'short_name', 'student_major', 'student_secondary_major', 'student_minor',
      'source_type', 'status', 'conflict_with',
    ],
    where: { cycle_id: cycle.id, alloc_class: 'CORE', status: { [Op.ne]: 'REMOVED' } },
    order: [['batch', 'ASC'], ['student_name', 'ASC'], ['course_code', 'ASC']],
    raw: true,
  });

  await addTableSheet(wb, 'Allocated Core', [
    { header: 'Student ID', key: 'student_id', width: 14 },
    { header: 'Student Name', key: 'student_name', width: 22 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Semester', key: 'semester_norm', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 14 },
    { header: 'Course Title', key: 'course_title', width: 28 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Attribute', key: 'attribute', width: 16 },
    { header: 'Short Name', key: 'short_name', width: 12 },
    { header: 'Major', key: 'student_major', width: 22 },
    { header: 'Secondary Major', key: 'student_secondary_major', width: 22 },
    { header: 'Minor', key: 'student_minor', width: 22 },
    { header: 'Source', key: 'source_type', width: 14 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Conflicts', key: 'conflict_with', width: 20 },
  ], coreRows.map(r => ({
    ...r,
    conflict_with: Array.isArray(r.conflict_with) ? r.conflict_with.join(', ') : (r.conflict_with || ''),
  })));

  // Sheet 2: Elective tags (~158,000 rows) - Streamed in chunks of 5000 to keep memory < 15MB
  async function* streamElectiveTags() {
    const limit = 5000;
    let offset = 0;
    while (true) {
      const rows = await PlanAllocation.findAll({
        attributes: [
          'student_id', 'student_name', 'batch', 'semester_norm',
          'course_code', 'course_title', 'credits', 'attribute',
      'short_name', 'student_major', 'student_secondary_major', 'student_minor',
          'source_type', 'status', 'status_reason',
        ],
        where: { cycle_id: cycle.id, alloc_class: 'ELECTIVE', status: { [Op.ne]: 'REMOVED' } },
        order: [['batch', 'ASC'], ['student_name', 'ASC'], ['course_code', 'ASC']],
        limit,
        offset,
        raw: true,
      });
      for (const r of rows) {
        yield r;
      }
      if (rows.length < limit) break;
      offset += limit;
    }
  }

  await addTableSheet(wb, 'Elective Tags', [
    { header: 'Student ID', key: 'student_id', width: 14 },
    { header: 'Student Name', key: 'student_name', width: 22 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Semester', key: 'semester_norm', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 14 },
    { header: 'Course Title', key: 'course_title', width: 28 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Attribute', key: 'attribute', width: 16 },
    { header: 'Short Name', key: 'short_name', width: 12 },
    { header: 'Major', key: 'student_major', width: 22 },
    { header: 'Secondary Major', key: 'student_secondary_major', width: 22 },
    { header: 'Minor', key: 'student_minor', width: 22 },
    { header: 'Source', key: 'source_type', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Reason / Conflicts', key: 'status_reason', width: 30 },
  ], streamElectiveTags());

  // Sheet 3: Conflicts (only the conflicting rows, queried directly in SQL)
  const conflictSql = `
    SELECT
      student_id,
      student_name,
      batch,
      alloc_class,
      course_code,
      conflict_with,
      conflict_ack,
      status
    FROM app.plan_allocation
    WHERE cycle_id = :cycleId
      AND status != 'REMOVED'
      AND conflict_with IS NOT NULL
      AND array_length(conflict_with, 1) > 0
    ORDER BY batch, student_name, course_code
  `;
  const conflictRows = await sequelize.query(conflictSql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId: cycle.id },
  });

  await addTableSheet(wb, 'Conflicts', [
    { header: 'Student ID', key: 'student_id', width: 14 },
    { header: 'Student Name', key: 'student_name', width: 22 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Class', key: 'alloc_class', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 14 },
    { header: 'Conflicting With', key: 'conflict_with', width: 25 },
    { header: 'Acknowledged', key: 'conflict_ack', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
  ], conflictRows.map(r => ({
    ...r,
    conflict_with: Array.isArray(r.conflict_with) ? r.conflict_with.join(', ') : (r.conflict_with || ''),
    conflict_ack: r.conflict_ack ? 'YES' : 'NO',
  })));

  // Sheet 4: Students without rows (queried directly with NOT EXISTS in SQL)
  let batches = cycle.config?.allocation?.batches || [];
  if (!batches || batches.length === 0) {
    const setupService = require('../workflow/setupService');
    const setupData = await setupService.getSetup(cycle.id);
    batches = setupData?.scope?.selected_batches || setupData?.scope?.in_scope?.map(b => b.batch) || [];
  }

  let withoutRows = [];
  if (batches && batches.length > 0) {
    const unallocatedSql = `
      SELECT
        s.student_id,
        s.student_name,
        s.batch,
        s.major,
        s.minor
      FROM app.studentsmajorminor s
      WHERE s.batch IN (:batches)
        AND NOT EXISTS (
          SELECT 1 FROM app.plan_allocation a
          WHERE a.cycle_id = :cycleId
            AND a.student_id = s.student_id
            AND a.status != 'REMOVED'
        )
      ORDER BY s.batch, s.student_name
    `;
    withoutRows = await sequelize.query(unallocatedSql, {
      type: QueryTypes.SELECT,
      replacements: { cycleId: cycle.id, batches },
    });
  }

  await addTableSheet(wb, 'Students Without Rows', [
    { header: 'Student ID', key: 'student_id', width: 14 },
    { header: 'Student Name', key: 'student_name', width: 22 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Major', key: 'major', width: 20 },
    { header: 'Minor', key: 'minor', width: 18 },
  ], withoutRows);
});

module.exports = {
  runAllocation,
  getRuns,
  getRun,
  getRows,
  getStudentAllocations,
  getConflicts,
  acknowledgeConflict,
};
