// server/service/planning/review/courseReviewService.js
'use strict';

const { Op, QueryTypes } = require('sequelize');
const { assertEditable } = require('../workflow/stageGuard');
const { bumpVersion } = require('../workflow/stageService');
const { logAudit, logChangeSet } = require('../auditLogger');
const { registerStageExport, addTableSheet } = require('../workflow/exportKit');

function getUserId(user) {
  if (!user) return null;
  return user.userId ? parseInt(user.userId, 10) : (user.id ? parseInt(user.id, 10) : null);
}

/**
 * Returns course review rows with headcount, decisions, and projections.
 *
 * Joins v_plan_course_headcount with plan_course_decision and plan_capacity_review.
 * Also left-joins prior cycle headcount from plan_offering.demand_count.
 *
 * @param {number} cycleId
 * @param {object} query - filters: batch, department, area, attribute, type, decision, search, groupByCourse
 * @returns {Promise<{data: array[], total: number, page: number, pages: number}>}
 */
async function getCourses(cycleId, query = {}, scope = null) {
  const {
    PlanCycle,
    PlanCourseDecision,
    PlanCapacityReview,
    PlanOffering,
  } = require('../../../models/planning');
  const sequelize = PlanCourseDecision.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const {
    batch,
    department,
    area,
    attribute,
    type,
    decision,
    search,
    groupByCourse = 'false',
    page = 1,
    limit = 100,
  } = query;

  const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
  const shouldGroupByCourse = groupByCourse === 'true';

  // Build WHERE clauses
  const whereClauses = ['v.cycle_id = :cycleId'];
  const replacements = { cycleId };

  if (batch) {
    whereClauses.push('v.batch = :batch');
    replacements.batch = batch;
  }
  if (department) {
    whereClauses.push('v.department = :department');
    replacements.department = department;
  }
  if (area) {
    whereClauses.push('v.area = :area');
    replacements.area = area;
  }
  if (attribute) {
    whereClauses.push('v.attribute = :attribute');
    replacements.attribute = attribute;
  }
  if (type) {
    whereClauses.push('v.alloc_class = :type');
    replacements.type = type;
  }
  if (decision) {
    if (decision === 'DROPPED') {
      whereClauses.push("COALESCE(dcd.decision, 'ACTIVE') IN ('DROPPED', 'FROZEN')");
    } else {
      whereClauses.push("COALESCE(dcd.decision, 'ACTIVE') = :decision");
      replacements.decision = decision;
    }
  }
  if (search) {
    whereClauses.push('(v.course_code ILIKE :search OR v.course_title ILIKE :search)');
    replacements.search = `%${search}%`;
  }

  // Phase 12B: Scope reads to dean/HOD assigned departments
  if (scope && !scope.is_admin) {
    const allowedDeptNames = (scope.departments || []).map(d => d.description || d.name).filter(Boolean);
    if (allowedDeptNames.length > 0) {
      whereClauses.push('v.department IN (:allowedDeptNames)');
      replacements.allowedDeptNames = allowedDeptNames;
    } else {
      whereClauses.push('FALSE');
    }
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  // Prior cycle headcount subquery
  const priorCycleId = cycle.prior_cycle_id;
  const priorJoin = priorCycleId
    ? `LEFT JOIN app.plan_offering po
       ON po.cycle_id = ${priorCycleId}
       AND po.course_code = v.course_code
       AND (po.batch_shifted = v.batch OR po.batch = v.batch)`
    : '';

  // Group by vs detail query
  let selectFields, groupByFields;

  if (shouldGroupByCourse) {
    // Group by course_code (roll up batches)
    selectFields = `
      v.course_code,
      MAX(v.course_title) AS course_title,
      MAX(v.credits) AS credits,
      MAX(v.attribute) AS attribute,
      MAX(v.department) AS department,
      MAX(v.area) AS area,
      MAX(v.alloc_class) AS alloc_class,
      BOOL_OR(v.has_core) AS has_core,
      BOOL_OR(v.has_elective) AS has_elective,
      SUM(v.core_headcount) AS core_headcount,
      SUM(v.elective_planning_headcount) AS elective_headcount,
      SUM(v.planning_headcount) AS headcount,
      SUM(v.allocated) AS allocated,
      SUM(v.eligible) AS eligible,
      SUM(v.selected) AS selected,
      SUM(v.forced) AS forced,
      SUM(v.conflicts) AS conflicts,
      SUM(COALESCE(bn.blocked_negative, 0)) AS blocked_negative,
      ${priorCycleId ? 'MAX(po.demand_count)' : 'NULL::int'} AS prior_headcount,
      ${priorCycleId ? 'SUM(v.planning_headcount) - COALESCE(MAX(po.demand_count), 0)' : 'NULL::int'} AS delta,
      COUNT(DISTINCT v.batch) AS batch_count,
      ARRAY_AGG(DISTINCT v.batch) AS batches,
      MAX(COALESCE(dcd.decision, 'ACTIVE')) AS decision,
      MAX(dcd.reason_code) AS reason_code,
      MAX(dcd.reason) AS reason
    `;
    groupByFields = 'GROUP BY v.course_code';
  } else {
    // Detail rows (batch + semester)
    selectFields = `
      v.batch,
      v.semester_norm,
      v.course_code,
      v.course_title,
      v.credits,
      v.attribute,
      v.department,
      v.area,
      v.alloc_class,
      v.has_core,
      v.has_elective,
      v.core_headcount,
      v.elective_planning_headcount AS elective_headcount,
      v.planning_headcount AS headcount,
      v.allocated,
      v.eligible,
      v.selected,
      v.forced,
      v.conflicts,
      COALESCE(bn.blocked_negative, 0) AS blocked_negative,
      ${priorCycleId ? 'po.demand_count' : 'NULL::int'} AS prior_headcount,
      ${priorCycleId ? 'v.planning_headcount - COALESCE(po.demand_count, 0)' : 'NULL::int'} AS delta,
      COALESCE(dcd.decision, 'ACTIVE') AS decision,
      dcd.reason_code,
      dcd.reason,
      pcr.projected_headcount,
      pcr.projection_source,
      CASE
        WHEN v.planning_headcount = 0 AND pcr.projected_headcount IS NOT NULL THEN pcr.projected_headcount
        ELSE v.planning_headcount
      END AS effective_headcount
    `;
    groupByFields = '';
  }

  const sql = `
    SELECT ${selectFields}
    FROM app.v_plan_course_headcount v
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = v.cycle_id
      AND dcd.batch = v.batch
      AND dcd.semester_norm = v.semester_norm
      AND dcd.course_code = v.course_code
    LEFT JOIN app.plan_capacity_review pcr
      ON pcr.cycle_id = v.cycle_id
      AND pcr.batch = v.batch
      AND pcr.semester_norm = v.semester_norm
      AND pcr.course_code = v.course_code
    LEFT JOIN (
      SELECT batch, semester_norm, course_code, COUNT(DISTINCT student_id)::int AS blocked_negative
      FROM app.plan_allocation
      WHERE cycle_id = :cycleId AND status = 'BLOCKED_NEGATIVE'
      GROUP BY batch, semester_norm, course_code
    ) bn
      ON bn.batch = v.batch
      AND bn.semester_norm = v.semester_norm
      AND bn.course_code = v.course_code
    ${priorJoin}
    ${whereSql}
    ${groupByFields}
    ORDER BY
      ${shouldGroupByCourse ? 'v.course_code' : 'v.batch, v.semester_norm, v.course_code'}
    LIMIT :limit OFFSET :offset
  `;

  replacements.limit = parseInt(limit, 10);
  replacements.offset = offset;

  const rows = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements,
  });

  // PostgreSQL aggregate views return numeric columns as strings – coerce to numbers
  const NUMERIC_FIELDS = [
    'headcount', 'allocated', 'eligible', 'selected', 'forced', 'conflicts',
    'prior_headcount', 'delta', 'batch_count', 'credits', 'core_headcount', 'elective_headcount',
    'projected_headcount', 'effective_headcount', 'blocked_negative',
  ];
  const parsedRows = rows.map((r) => {
    const out = { ...r };
    for (const f of NUMERIC_FIELDS) {
      if (out[f] !== undefined && out[f] !== null) {
        out[f] = Number(out[f]) || 0;
      }
    }
    return out;
  });

  // Count query
  const countSql = `
    SELECT ${shouldGroupByCourse ? 'COUNT(DISTINCT v.course_code)' : 'COUNT(*)'} AS total
    FROM app.v_plan_course_headcount v
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = v.cycle_id
      AND dcd.batch = v.batch
      AND dcd.semester_norm = v.semester_norm
      AND dcd.course_code = v.course_code
    ${whereSql}
  `;

  const countResult = await sequelize.query(countSql, {
    type: QueryTypes.SELECT,
    replacements: { ...replacements, limit: null, offset: null },
  });

  const total = parseInt(countResult[0]?.total || 0, 10);
  const pages = Math.ceil(total / parseInt(limit, 10));

  return {
    data: parsedRows,
    total,
    page: parseInt(page, 10),
    pages,
  };
}

/**
 * Returns summary statistics for the stats cards.
 *
 * @param {number} cycleId
 * @param {object} query - same filters as getCourses
 * @returns {Promise<object>}
 */
async function getSummary(cycleId, query = {}, scope = null) {
  const { PlanCycle, PlanCourseDecision } = require('../../../models/planning');
  const sequelize = PlanCourseDecision.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const {
    batch,
    department,
    area,
    attribute,
    type,
    search,
  } = query;

  const whereClauses = ['v.cycle_id = :cycleId'];
  const replacements = { cycleId };

  if (batch) {
    whereClauses.push('v.batch = :batch');
    replacements.batch = batch;
  }
  if (department) {
    whereClauses.push('v.department = :department');
    replacements.department = department;
  }
  if (area) {
    whereClauses.push('v.area = :area');
    replacements.area = area;
  }
  if (attribute) {
    whereClauses.push('v.attribute = :attribute');
    replacements.attribute = attribute;
  }
  if (type) {
    whereClauses.push('v.alloc_class = :type');
    replacements.type = type;
  }
  if (search) {
    whereClauses.push('(v.course_code ILIKE :search OR v.course_title ILIKE :search)');
    replacements.search = `%${search}%`;
  }
  if (scope && !scope.is_admin) {
    const allowedDeptNames = (scope.departments || []).map(d => d.description || d.name).filter(Boolean);
    if (allowedDeptNames.length > 0) {
      whereClauses.push('v.department IN (:allowedDeptNames)');
      replacements.allowedDeptNames = allowedDeptNames;
    } else {
      whereClauses.push('FALSE');
    }
  }

  const whereSql = whereClauses.join(' AND ');

  const sql = `
    WITH decisions AS (
      SELECT
        v.batch,
        v.semester_norm,
        v.course_code,
        v.alloc_class,
        v.planning_headcount AS headcount,
        COALESCE(dcd.decision, 'ACTIVE') AS decision
      FROM app.v_plan_course_headcount v
      LEFT JOIN app.plan_course_decision dcd
        ON dcd.cycle_id = v.cycle_id
        AND dcd.batch = v.batch
        AND dcd.semester_norm = v.semester_norm
        AND dcd.course_code = v.course_code
      WHERE ${whereSql}
    )
    SELECT
      COUNT(DISTINCT batch || '-' || semester_norm || '-' || course_code) AS total_courses,
      COUNT(DISTINCT CASE WHEN decision = 'ACTIVE' THEN batch || '-' || semester_norm || '-' || course_code END) AS active_courses,
      COUNT(DISTINCT CASE WHEN decision IN ('DROPPED', 'FROZEN') THEN batch || '-' || semester_norm || '-' || course_code END) AS dropped_courses,
      0 AS frozen_courses,
      COUNT(DISTINCT CASE WHEN alloc_class = 'CORE' AND decision = 'ACTIVE' THEN batch || '-' || semester_norm || '-' || course_code END) AS core_rows,
      COUNT(DISTINCT CASE WHEN alloc_class = 'ELECTIVE' AND decision = 'ACTIVE' THEN batch || '-' || semester_norm || '-' || course_code END) AS elective_tags,
      SUM(headcount) FILTER (WHERE decision = 'ACTIVE') AS total_students,
      COUNT(DISTINCT CASE WHEN headcount >= 80 AND decision = 'ACTIVE' THEN batch || '-' || semester_norm || '-' || course_code END) AS courses_over_80,
      COUNT(DISTINCT CASE WHEN headcount > 0 AND headcount < 10 AND decision = 'ACTIVE' THEN batch || '-' || semester_norm || '-' || course_code END) AS courses_under_10
    FROM decisions
  `;

  const result = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements,
  });

  return result[0] || {};
}

/**
 * Resolves decision rows to concrete {batch, semester_norm, course_code} keys.
 * Rows missing batch or semester_norm (course-level roll-ups) are expanded from
 * the cycle's headcount view; rows with no course_code are dropped. Result is
 * de-duplicated.
 */
async function expandCourseOnlyRows(sequelize, cycleId, rows) {
  const resolved = new Map();
  const add = (r, expanded = false) => {
    const key = `${r.batch}|${r.semester_norm}|${r.course_code}`;
    // An explicit row wins over an expanded duplicate of the same key.
    if (resolved.has(key) && expanded) return;
    resolved.set(key, {
      batch: r.batch,
      semester_norm: r.semester_norm,
      course_code: r.course_code,
      expanded,
    });
  };

  const incompleteCodes = new Set();
  for (const r of rows) {
    if (!r || !r.course_code) continue;
    if (r.batch && r.semester_norm) add(r);
    else incompleteCodes.add(r.course_code);
  }

  if (incompleteCodes.size > 0) {
    const expanded = await sequelize.query(
      `SELECT DISTINCT batch, semester_norm, course_code
         FROM app.v_plan_course_headcount
        WHERE cycle_id = :cycleId AND course_code IN (:codes)`,
      {
        type: QueryTypes.SELECT,
        replacements: { cycleId, codes: [...incompleteCodes] },
      }
    );
    expanded.forEach(r => add(r, true));
  }

  return [...resolved.values()];
}

/**
 * Upserts course decisions (ACTIVE, DROPPED).
 *
 * Rejects Core rows with 409 CORE_LOCKED (R1).
 * Bumps COURSE_REVIEW data_version and logs audit.
 *
 * @param {number} cycleId
 * @param {object} body - { rows: [{batch,semester_norm,course_code}], decision, reason_code, reason }
 * @param {object} user
 * @returns {Promise<{updated: number}>}
 */
async function setDecisions(cycleId, body, user = null) {
  await assertEditable(cycleId, 'COURSE_REVIEW');

  const { PlanCycle, PlanCourseDecision, PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanCourseDecision.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  let { rows = [] } = body;
  const { decision, reason_code, reason } = body;

  if (!decision || !['ACTIVE', 'DROPPED'].includes(decision)) {
    const error = new Error('Invalid decision. Must be ACTIVE or DROPPED');
    error.status = 400;
    throw error;
  }

  if (!Array.isArray(rows) || rows.length === 0) {
    const error = new Error('rows array is required');
    error.status = 400;
    throw error;
  }

  // The "By course" view sends roll-up rows ({course_code} only). Expand them
  // to every real batch/semester row so the decision applies where it exists.
  rows = await expandCourseOnlyRows(sequelize, cycleId, rows);
  if (rows.length === 0) {
    const error = new Error('No matching course rows found for this cycle');
    error.status = 400;
    throw error;
  }

  // R1: A drop only ever applies to the ELECTIVE side of a course. A course that
  // is Core for some students and Elective for others can be dropped: Core
  // students keep it. A course with no elective rows at all (pure Core) cannot.
  if (decision !== 'ACTIVE') {
    const classRows = await PlanAllocation.findAll({
      where: {
        cycle_id: cycleId,
        [Op.or]: rows.map(r => ({
          batch: r.batch,
          semester_norm: r.semester_norm,
          course_code: r.course_code,
        })),
      },
      attributes: [
        'batch', 'semester_norm', 'course_code',
        [sequelize.fn('bool_or', sequelize.literal(`alloc_class = 'CORE'`)), 'has_core'],
        [sequelize.fn('bool_or', sequelize.literal(`alloc_class = 'ELECTIVE'`)), 'has_elective'],
      ],
      group: ['batch', 'semester_norm', 'course_code'],
      raw: true,
    });

    const keyOf = r => `${r.batch}|${r.semester_norm}|${r.course_code}`;
    const pureCore = new Map(
      classRows.filter(r => r.has_core && !r.has_elective).map(r => [keyOf(r), r])
    );
    const explicitLocked = rows.filter(r => !r.expanded && pureCore.has(keyOf(r)));

    if (explicitLocked.length > 0) {
      const error = new Error('Core courses cannot be dropped (R1). Use the Cross-Listing stage to edit rules instead.');
      error.status = 409;
      error.code = 'CORE_LOCKED';
      error.details = explicitLocked.map(r => ({
        batch: r.batch, semester_norm: r.semester_norm, course_code: r.course_code,
      }));
      throw error;
    }

    // Roll-up (By course) rows: silently skip batches where the course is pure Core.
    rows = rows.filter(r => !pureCore.has(keyOf(r)));
    if (rows.length === 0) {
      const error = new Error('Core courses cannot be dropped (R1). Use the Cross-Listing stage to edit rules instead.');
      error.status = 409;
      error.code = 'CORE_LOCKED';
      throw error;
    }
  }

  // Upsert decisions
  let updatedCount = 0;
  const userId = getUserId(user);
  const transaction = await sequelize.transaction();

  try {
    for (const row of rows) {
      const { batch, semester_norm, course_code } = row;

      if (!batch || !semester_norm || !course_code) {
        continue;
      }

      const [decisionRow] = await PlanCourseDecision.findOrCreate({
        where: {
          cycle_id: cycleId,
          batch,
          semester_norm,
          course_code,
        },
        defaults: {
          decision,
          reason_code,
          reason,
          decided_by: userId,
          decided_at: new Date(),
        },
        transaction,
      });

      if (decisionRow.decision !== decision) {
        await decisionRow.update({
          decision,
          reason_code,
          reason,
          decided_by: userId,
          decided_at: new Date(),
        }, { transaction });
      }

      if (decision === 'DROPPED') {
        // Invalidate affected active student selections consistently
        await PlanAllocation.update({
          status: 'REMOVED',
          status_reason: 'COURSE_DROPPED',
          decided_at: new Date(),
        }, {
          where: {
            cycle_id: cycleId,
            batch,
            semester_norm,
            course_code,
            alloc_class: 'ELECTIVE',
            status: 'SELECTED',
          },
          transaction,
        });
      } else if (decision === 'ACTIVE') {
        // Restore previously dropped allocations back to ELIGIBLE
        await PlanAllocation.update({
          status: 'ELIGIBLE',
          status_reason: 'COURSE_REACTIVATED',
          decided_at: new Date(),
        }, {
          where: {
            cycle_id: cycleId,
            batch,
            semester_norm,
            course_code,
            alloc_class: 'ELECTIVE',
            status: 'REMOVED',
            status_reason: 'COURSE_DROPPED',
          },
          transaction,
        });
      }

      updatedCount++;
    }

    await bumpVersion(cycleId, 'COURSE_REVIEW', transaction);

    await logChangeSet({
      cycleId,
      changeSetId: `review-decisions-${Date.now()}`,
      actor: user,
      operationType: 'SET_COURSE_DECISION',
      reason: reason || `Bulk set ${decision}`,
      affectedCount: updatedCount,
      metadata: { decision, reason_code },
      transaction,
    });
    await transaction.commit();
  } catch (error) {
    if (!transaction.finished) {
      await transaction.rollback();
    }
    const databaseError = error.original || error.parent;
    if (
      databaseError?.code === '23514'
      && String(databaseError.message || '').includes('portal selection is locked')
    ) {
      const conflict = new Error(
        'A selected elective is locked by planning. Unlock or resolve that allocation before dropping the course.'
      );
      conflict.status = 409;
      conflict.code = 'PORTAL_SELECTION_LOCKED';
      throw conflict;
    }
    throw error;
  }

  return { updated: updatedCount };
}

/**
 * Sets projected headcount for courses with no allocation rows.
 *
 * @param {number} cycleId
 * @param {object} body - { rows: [{batch,semester_norm,course_code,projected_headcount}] }
 * @param {object} user
 * @returns {Promise<{updated: number}>}
 */
async function setProjections(cycleId, body, user = null) {
  await assertEditable(cycleId, 'COURSE_REVIEW');

  const { PlanCycle, PlanCapacityReview } = require('../../../models/planning');

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const { rows = [] } = body;

  if (!Array.isArray(rows) || rows.length === 0) {
    const error = new Error('rows array is required');
    error.status = 400;
    throw error;
  }

  let updatedCount = 0;
  const userId = getUserId(user);

  for (const row of rows) {
    const { batch, semester_norm, course_code, projected_headcount } = row;

    if (!batch || !semester_norm || !course_code) {
      continue;
    }

    const [reviewRow] = await PlanCapacityReview.findOrCreate({
      where: {
        cycle_id: cycleId,
        batch,
        semester_norm,
        course_code,
      },
      defaults: {
        projected_headcount,
        projection_source: 'MANUAL',
        reconciled: false,
        updated_at: new Date(),
      },
    });

    await reviewRow.update({
      projected_headcount,
      projection_source: 'MANUAL',
      updated_at: new Date(),
    });

    updatedCount++;
  }

  await bumpVersion(cycleId, 'COURSE_REVIEW');

  await logChangeSet({
    cycleId,
    changeSetId: `review-projections-${Date.now()}`,
    actor: user,
    operationType: 'SET_PROJECTION',
    reason: 'Manual projection entry',
    affectedCount: updatedCount,
  });

  return { updated: updatedCount };
}

/**
 * Prefills projected headcount from prior cycle (plan_offering.demand_count).
 *
 * @param {number} cycleId
 * @param {object} user
 * @returns {Promise<{prefilled: number}>}
 */
async function prefillProjections(cycleId, user = null) {
  await assertEditable(cycleId, 'COURSE_REVIEW');

  const { PlanCycle, PlanCapacityReview, PlanOffering } = require('../../../models/planning');
  const sequelize = PlanCapacityReview.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  if (!cycle.prior_cycle_id) {
    const error = new Error('No prior cycle configured for prefill');
    error.status = 400;
    throw error;
  }

  // Find courses with no allocation rows (headcount = 0) but exist in prior cycle
  const sql = `
    INSERT INTO app.plan_capacity_review
      (cycle_id, batch, semester_norm, course_code, projected_headcount, projection_source, reconciled, updated_at)
    SELECT
      v.cycle_id,
      v.batch,
      v.semester_norm,
      v.course_code,
      po.demand_count AS projected_headcount,
      'PRIOR_CYCLE' AS projection_source,
      false AS reconciled,
      now() AS updated_at
    FROM app.v_plan_course_headcount v
    INNER JOIN app.plan_offering po
      ON po.cycle_id = :priorCycleId
      AND po.course_code = v.course_code
      AND (po.batch_shifted = v.batch OR po.batch = v.batch)
    WHERE v.cycle_id = :cycleId
      AND v.headcount = 0
    ON CONFLICT (cycle_id, batch, semester_norm, course_code)
    DO UPDATE SET
      projected_headcount = EXCLUDED.projected_headcount,
      projection_source = EXCLUDED.projection_source,
      updated_at = now()
    RETURNING *
  `;

  const result = await sequelize.query(sql, {
    type: QueryTypes.INSERT,
    replacements: { cycleId, priorCycleId: cycle.prior_cycle_id },
  });

  const prefilled = Array.isArray(result) ? result.length : (result?.rowCount || 0);

  await bumpVersion(cycleId, 'COURSE_REVIEW');

  await logChangeSet({
    cycleId,
    changeSetId: `review-prefill-${Date.now()}`,
    actor: user,
    operationType: 'PREFILL_PROJECTIONS',
    reason: 'Prefilled from prior cycle',
    affectedCount: prefilled,
  });

  return { prefilled };
}

// ── Export Handlers ────────────────────────────────────────────────────────

async function exportCourseSummary(cycleId, query, wb) {
  const result = await getCourses(
    cycleId,
    { ...query, limit: 10000, groupByCourse: 'true' },
    query._planningScope
  );

  await addTableSheet(wb, 'Course Summary', [
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Title', key: 'course_title', width: 35 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Attribute', key: 'attribute', width: 15 },
    { header: 'Department', key: 'department', width: 20 },
    { header: 'Area', key: 'area', width: 20 },
    { header: 'Headcount', key: 'headcount', width: 12 },
    { header: 'Prior Headcount', key: 'prior_headcount', width: 15 },
    { header: 'Delta', key: 'delta', width: 10 },
    { header: 'Allocated', key: 'allocated', width: 12 },
    { header: 'Eligible', key: 'eligible', width: 12 },
    { header: 'Selected', key: 'selected', width: 12 },
    { header: 'Forced', key: 'forced', width: 12 },
    { header: 'Conflicts', key: 'conflicts', width: 12 },
    { header: 'Decision', key: 'decision', width: 12 },
    { header: 'Reason Code', key: 'reason_code', width: 15 },
    { header: 'Reason', key: 'reason', width: 30 },
  ], result.data);
}

async function exportByBatch(cycleId, query, wb) {
  const result = await getCourses(
    cycleId,
    { ...query, limit: 10000, groupByCourse: 'false' },
    query._planningScope
  );

  await addTableSheet(wb, 'By Batch', [
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Semester', key: 'semester_norm', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Title', key: 'course_title', width: 35 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Attribute', key: 'attribute', width: 15 },
    { header: 'Department', key: 'department', width: 20 },
    { header: 'Area', key: 'area', width: 20 },
    { header: 'Headcount', key: 'headcount', width: 12 },
    { header: 'Prior Headcount', key: 'prior_headcount', width: 15 },
    { header: 'Delta', key: 'delta', width: 10 },
    { header: 'Decision', key: 'decision', width: 12 },
    { header: 'Reason Code', key: 'reason_code', width: 15 },
    { header: 'Reason', key: 'reason', width: 30 },
  ], result.data);
}

async function exportByDepartment(cycleId, query, wb) {
  const result = await getCourses(
    cycleId,
    { ...query, limit: 10000, groupByCourse: 'true' },
    query._planningScope
  );

  await addTableSheet(wb, 'By Department', [
    { header: 'Department', key: 'department', width: 25 },
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Title', key: 'course_title', width: 35 },
    { header: 'Headcount', key: 'headcount', width: 12 },
    { header: 'Prior Headcount', key: 'prior_headcount', width: 15 },
    { header: 'Delta', key: 'delta', width: 10 },
    { header: 'Decision', key: 'decision', width: 12 },
  ], result.data);
}

async function exportDroppedFrozen(cycleId, query, wb) {
  const result = await getCourses(
    cycleId,
    { ...query, limit: 10000, decision: 'DROPPED', groupByCourse: 'false' },
    query._planningScope
  );

  await addTableSheet(wb, 'Dropped Courses', [
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Semester', key: 'semester_norm', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Title', key: 'course_title', width: 35 },
    { header: 'Headcount', key: 'headcount', width: 12 },
    { header: 'Decision', key: 'decision', width: 12 },
    { header: 'Reason Code', key: 'reason_code', width: 15 },
    { header: 'Reason', key: 'reason', width: 30 },
  ], result.data);
}

async function exportBatchTotals(cycleId, query, wb) {
  const { PlanCycle } = require('../../../models/planning');
  const sequelize = PlanCycle.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const replacements = { cycleId };
  let scopeFilter = '';
  if (query._planningScope && !query._planningScope.is_admin) {
    const allowedDeptNames = (query._planningScope.departments || [])
      .map(department => department.description || department.name)
      .filter(Boolean);
    if (allowedDeptNames.length > 0) {
      scopeFilter = ' AND v.department IN (:allowedDeptNames)';
      replacements.allowedDeptNames = allowedDeptNames;
    } else {
      scopeFilter = ' AND FALSE';
    }
  }

  const sql = `
    WITH decisions AS (
      SELECT
        v.batch,
        v.alloc_class,
        v.planning_headcount AS headcount,
        COALESCE(dcd.decision, 'ACTIVE') AS decision
      FROM app.v_plan_course_headcount v
      LEFT JOIN app.plan_course_decision dcd
        ON dcd.cycle_id = v.cycle_id
        AND dcd.batch = v.batch
        AND dcd.semester_norm = v.semester_norm
        AND dcd.course_code = v.course_code
      WHERE v.cycle_id = :cycleId${scopeFilter}
    )
    SELECT
      batch,
      COUNT(DISTINCT CASE WHEN decision = 'ACTIVE' THEN 1 END) AS courses,
      COUNT(DISTINCT CASE WHEN alloc_class = 'CORE' AND decision = 'ACTIVE' THEN 1 END) AS core_rows,
      COUNT(DISTINCT CASE WHEN alloc_class = 'ELECTIVE' AND decision = 'ACTIVE' THEN 1 END) AS elective_tags,
      SUM(headcount) FILTER (WHERE decision = 'ACTIVE') AS students
    FROM decisions
    GROUP BY batch
    ORDER BY batch
  `;

  const result = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements,
  });

  await addTableSheet(wb, 'Batch Totals', [
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Courses', key: 'courses', width: 12 },
    { header: 'Core Rows', key: 'core_rows', width: 12 },
    { header: 'Elective Tags', key: 'elective_tags', width: 15 },
    { header: 'Students', key: 'students', width: 12 },
  ], result);
}

// Register export handlers
registerStageExport('COURSE_REVIEW', async (cycle, query, wb, stage) => {
  await exportCourseSummary(cycle.id, query, wb);
  await exportByBatch(cycle.id, query, wb);
  await exportByDepartment(cycle.id, query, wb);
  await exportDroppedFrozen(cycle.id, query, wb);
  await exportBatchTotals(cycle.id, query, wb);
});

module.exports = {
  getCourses,
  getSummary,
  setDecisions,
  setProjections,
  prefillProjections,
  exportCourseSummary,
  exportByBatch,
  exportByDepartment,
  exportDroppedFrozen,
  exportBatchTotals,
};
