// server/service/planning/allocation/allocationService.js
'use strict';

const { Op, QueryTypes } = require('sequelize');
const { assertEditable } = require('../workflow/stageGuard');
const { bumpVersion } = require('../workflow/stageService');
const { logAudit } = require('../auditLogger');
const { buildAllocationInsertSql } = require('./allocationSql');
const { enforceNegativeCrossListing } = require('./negativeEnforcer');
const { buildAllocationWhereClause } = require('./allocationQueryBuilder');
const { registerStageExport, addTableSheet } = require('../workflow/exportKit');
const { getCycleAcademicYear } = require('../planningConfig');

function getUserId(user) {
  if (!user) return null;
  return user.userId ? parseInt(user.userId, 10) : (user.id ? parseInt(user.id, 10) : null);
}

/**
 * Runs the complete course allocation engine.
 *
 * 1. Checks that stage ALLOCATION is editable and CROSSLIST is COMPLETED.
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
  const Annexure = require('../../../models/Annexure');
  const sequelize = PlanAllocation.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  // Crosslist must be completed
  const crosslistStage = await PlanStageState.findOne({
    where: { cycle_id: cycleId, stage_key: 'CROSSLIST' },
  });
  if (!crosslistStage || crosslistStage.status !== 'COMPLETED') {
    const error = new Error('Cross-Listing stage must be COMPLETED before running Allocation');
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

  // Phase 12B Concurrency: check for existing QUEUED or RUNNING run
  const activeRun = await PlanAllocationRun.findOne({
    where: {
      cycle_id: cycleId,
      status: { [Op.in]: ['QUEUED', 'RUNNING'] },
    },
  });
  if (activeRun) {
    const error = new Error(`An allocation run (#${activeRun.id}) is already ${activeRun.status} for cycle ${cycleId}`);
    error.status = 409;
    error.code = 'ALLOCATION_RUN_IN_PROGRESS';
    throw error;
  }

  // 1. Create run record
  const run = await PlanAllocationRun.create({
    cycle_id: cycleId,
    status: 'RUNNING',
    params: {
      academicYear,
      batches,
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
    const currentAnnexureIds = await Annexure.findAll({
      attributes: ['id'],
      where: {
        academic_year: academicYear,
        batch: { [Op.in]: batches },
      },
      raw: true,
    }).then(rows => rows.map(r => r.id));

    const outOfScopeWhere = {
      cycle_id: cycleId,
      annexure_id: { [Op.notIn]: currentAnnexureIds },
      locked: false,
    };

    // Mark non-core rows as REMOVED
    await PlanAllocation.update(
      {
        status: 'REMOVED',
        status_reason: 'Course no longer present in Annexure for scoped batches',
        updated_at: new Date(),
      },
      {
        where: {
          ...outOfScopeWhere,
          alloc_class: 'ELECTIVE',
        },
      }
    );

    // Count orphaned Core rows (kept ALLOCATED)
    const orphanedCoreCount = await PlanAllocation.count({
      where: {
        cycle_id: cycleId,
        annexure_id: { [Op.notIn]: currentAnnexureIds },
        alloc_class: 'CORE',
      },
    });

    opts.onProgress?.(92);

    // 5. Compute comprehensive stats
    const allAllocations = await PlanAllocation.findAll({
      where: { cycle_id: cycleId },
      attributes: [
        'student_id',
        'batch',
        'alloc_class',
        'status',
        'source_type',
        'conflict_with',
      ],
      raw: true,
    });

    let coreRows = 0;
    let electiveTags = 0;
    let batchWideRows = 0;
    let blockedRows = 0;
    let coreConflicts = 0;
    const perBatch = {};
    const studentsWithRows = new Set();

    for (const b of batches) {
      perBatch[b] = { core: 0, elective: 0, blocked: 0, total: 0 };
    }

    for (const a of allAllocations) {
      if (a.status === 'REMOVED') continue;

      studentsWithRows.add(a.student_id);

      if (!perBatch[a.batch]) {
        perBatch[a.batch] = { core: 0, elective: 0, blocked: 0, total: 0 };
      }
      perBatch[a.batch].total++;

      if (a.alloc_class === 'CORE') {
        coreRows++;
        perBatch[a.batch].core++;
        if (Array.isArray(a.conflict_with) && a.conflict_with.length > 0) {
          coreConflicts++;
        }
      } else {
        electiveTags++;
        perBatch[a.batch].elective++;
      }

      if (a.source_type === 'BATCH_WIDE') {
        batchWideRows++;
      }

      if (a.status === 'BLOCKED_NEGATIVE') {
        blockedRows++;
        perBatch[a.batch].blocked++;
      }
    }

    // Students in scope without rows
    const totalScopedStudents = await StudentsMajorMinor.count({
      where: { batch: { [Op.in]: batches } },
    });
    const studentsWithoutRows = Math.max(0, totalScopedStudents - studentsWithRows.size);

    const stats = {
      core_rows: coreRows,
      elective_tags: electiveTags,
      batch_wide_rows: batchWideRows,
      blocked: blockedRows,
      core_conflicts: coreConflicts,
      students_without_rows: studentsWithoutRows,
      orphaned_core: orphanedCoreCount,
      total_rows: allAllocations.length,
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

  return {
    student_id: studentId,
    student_name: rows[0]?.student_name || null,
    batch: rows[0]?.batch || null,
    allocatedCore,
    electiveOptions,
    conflicts,
  };
}

/**
 * Returns all unacknowledged conflicts in the cycle.
 */
async function getConflicts(cycleId, query = {}) {
  const { PlanAllocation } = require('../../../models/planning');

  const rows = await PlanAllocation.findAll({
    where: {
      cycle_id: cycleId,
      conflict_ack: false,
      status: { [Op.ne]: 'REMOVED' },
    },
    order: [['batch', 'ASC'], ['student_name', 'ASC']],
  });

  // Filter in JS or SQL for rows with non-empty conflict_with array
  const withConflicts = rows.filter(
    r => r.status !== 'BLOCKED_NEGATIVE'
      && Array.isArray(r.conflict_with)
      && r.conflict_with.length > 0
  );

  return {
    count: withConflicts.length,
    conflicts: withConflicts,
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
  const StudentsMajorMinor = require('../../../models/StudentsMajorMinor');

  // Sheet 1: Allocated Core
  const coreRows = await PlanAllocation.findAll({
    where: { cycle_id: cycle.id, alloc_class: 'CORE', status: { [Op.ne]: 'REMOVED' } },
    order: [['batch', 'ASC'], ['student_name', 'ASC']],
    raw: true,
  });

  addTableSheet(wb, 'Allocated Core', [
    { header: 'Student ID', key: 'student_id', width: 14 },
    { header: 'Student Name', key: 'student_name', width: 22 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Semester', key: 'semester_norm', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 14 },
    { header: 'Course Title', key: 'course_title', width: 28 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Attribute', key: 'attribute', width: 16 },
    { header: 'Source', key: 'source_type', width: 14 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Conflicts', key: 'conflict_with', width: 20 },
  ], coreRows.map(r => ({
    ...r,
    conflict_with: Array.isArray(r.conflict_with) ? r.conflict_with.join(', ') : '',
  })));

  // Sheet 2: Elective tags
  const electiveRows = await PlanAllocation.findAll({
    where: { cycle_id: cycle.id, alloc_class: 'ELECTIVE', status: { [Op.ne]: 'REMOVED' } },
    order: [['batch', 'ASC'], ['student_name', 'ASC']],
    raw: true,
  });

  addTableSheet(wb, 'Elective Tags', [
    { header: 'Student ID', key: 'student_id', width: 14 },
    { header: 'Student Name', key: 'student_name', width: 22 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Semester', key: 'semester_norm', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 14 },
    { header: 'Course Title', key: 'course_title', width: 28 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Attribute', key: 'attribute', width: 16 },
    { header: 'Source', key: 'source_type', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Reason / Conflicts', key: 'status_reason', width: 30 },
  ], electiveRows);

  // Sheet 3: Conflicts
  const conflictRows = await PlanAllocation.findAll({
    where: {
      cycle_id: cycle.id,
      status: { [Op.ne]: 'REMOVED' },
    },
    raw: true,
  }).then(rows =>
    rows.filter(r => Array.isArray(r.conflict_with) && r.conflict_with.length > 0)
  );

  addTableSheet(wb, 'Conflicts', [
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
    conflict_with: (r.conflict_with || []).join(', '),
    conflict_ack: r.conflict_ack ? 'YES' : 'NO',
  })));

  // Sheet 4: Students without rows
  let batches = cycle.config?.allocation?.batches || [];
  if (!batches || batches.length === 0) {
    const setupService = require('../workflow/setupService');
    const setupData = await setupService.getSetup(cycle.id);
    batches = setupData?.scope?.selected_batches || setupData?.scope?.in_scope?.map(b => b.batch) || [];
  }
  const scopedStudents = await StudentsMajorMinor.findAll({
    where: { batch: { [Op.in]: batches } },
    raw: true,
  });

  const studentIdsWithRows = new Set(
    await PlanAllocation.findAll({
      attributes: ['student_id'],
      where: { cycle_id: cycle.id, status: { [Op.ne]: 'REMOVED' } },
      raw: true,
    }).then(r => r.map(x => x.student_id))
  );

  const withoutRows = scopedStudents.filter(s => !studentIdsWithRows.has(s.student_id));

  addTableSheet(wb, 'Students Without Rows', [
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
