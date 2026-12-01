// server/service/planning/capacity/capacityService.js
'use strict';

const { Op, QueryTypes } = require('sequelize');
const { assertEditable } = require('../workflow/stageGuard');
const { bumpVersion } = require('../workflow/stageService');
const { logAudit, logChangeSet } = require('../auditLogger');
const { computeSectionPlan } = require('../rustPlanningProxy');
const { calculateSectionSizes, calculatePlanningHeadcount } = require('./sizingPreview');
const { registerStageExport, addTableSheet } = require('../workflow/exportKit');
const { resolveOwner } = require('../ownerResolver');
const { getCycleAcademicYear } = require('../planningConfig');

function getUserId(user) {
  if (!user) return null;
  return user.userId ? parseInt(user.userId, 10) : (user.id ? parseInt(user.id, 10) : null);
}

/**
 * Returns ACTIVE courses with headcount, policy capacity, and expected sections.
 *
 * @param {number} cycleId
 * @param {object} query - filters: batch, department, area, type, search, unreconciledOnly, overCapacity
 * @returns {Promise<{data: array[], total: number}>}
 */
async function getCourses(cycleId, query = {}) {
  const { PlanCycle, PlanCoursePolicy, PlanCapacityReview, PlanCourseDecision } = require('../../../models/planning');
  const sequelize = PlanCycle.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const defaultCapacity = cycle.default_capacity || 40;
  const minTailRatio = cycle.min_tail_ratio || 0.75;

  // Build WHERE clause
  const whereConditions = [
    'v.cycle_id = :cycleId',
    `NOT EXISTS (
      SELECT 1
      FROM app.plan_allocation pa
      WHERE pa.cycle_id = v.cycle_id
        AND pa.batch = v.batch
        AND pa.semester_norm = v.semester_norm
        AND pa.course_code = v.course_code
        AND pa.academic_year IS DISTINCT FROM :academicYear
        AND pa.status <> 'REMOVED'
    )`,
  ];
  const replacements = {
    cycleId,
    academicYear: getCycleAcademicYear(cycle),
  };

  if (query.batch) {
    whereConditions.push('v.batch = :batch');
    replacements.batch = query.batch;
  }

  if (query.department) {
    whereConditions.push('v.department = :department');
    replacements.department = query.department;
  }

  if (query.area) {
    whereConditions.push('v.area = :area');
    replacements.area = query.area;
  }

  if (query.type) {
    whereConditions.push('v.alloc_class = :type');
    replacements.type = query.type;
  }

  if (query.search) {
    whereConditions.push('(v.course_code ILIKE :search OR v.course_title ILIKE :search)');
    replacements.search = `%${String(query.search).trim()}%`;
  }

  if (query.unreconciledOnly === 'true') {
    whereConditions.push('(cr.reconciled IS NULL OR cr.reconciled = false)');
  }

  if (query.overCapacity === 'true') {
    whereConditions.push('((v.headcount + v.eligible) > (COALESCE(pcp.capacity, :defaultCapacity) * :multiplier))');
    replacements.multiplier = query.multiplier || 1;
  }

  const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';

  const sql = `
    SELECT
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
      v.elective_headcount,
      v.headcount,
      v.eligible AS tagged_students,
      (v.headcount + v.eligible) AS planning_headcount,
      v.major_demand,
      v.secondary_major_demand,
      v.minor_demand,
      COALESCE(pcp.capacity, :defaultCapacity) AS policy_capacity,
      COALESCE(pcp.min_tail_ratio, :minTailRatio) AS min_tail_ratio,
      pcp.notes AS policy_notes,
      COALESCE(dcd.decision, 'ACTIVE') AS decision,
      cr.reconciled,
      cr.reconciled_headcount,
      cr.note AS capacity_note,
      CASE
        WHEN cr.reconciled_headcount IS NOT NULL AND v.headcount <> cr.reconciled_headcount
        THEN true
        ELSE false
      END AS drifted
    FROM app.v_plan_course_headcount v
    LEFT JOIN app.plan_course_policy pcp
      ON pcp.cycle_id = v.cycle_id
      AND (pcp.batch = v.batch OR pcp.batch IS NULL)
      AND (pcp.course_code = v.course_code OR pcp.course_code IS NULL)
      AND (pcp.area = v.area OR pcp.area IS NULL)
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = v.cycle_id
      AND dcd.batch = v.batch
      AND dcd.semester_norm = v.semester_norm
      AND dcd.course_code = v.course_code
    LEFT JOIN app.plan_capacity_review cr
      ON cr.cycle_id = v.cycle_id
      AND cr.batch = v.batch
      AND cr.semester_norm = v.semester_norm
      AND cr.course_code = v.course_code
    ${whereClause}
    ORDER BY v.batch, v.semester_norm, v.course_code
  `;

  replacements.defaultCapacity = defaultCapacity;
  replacements.minTailRatio = minTailRatio;

  const rows = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements,
  });

  // Calculate expected sections for each row
  const courses = await Promise.all(rows.map(async (row) => {
    const effectiveHeadcount = calculatePlanningHeadcount(row.headcount, row.tagged_students);
    const taggedStudents = Number(row.tagged_students) || 0;
    const capacity = row.policy_capacity || defaultCapacity;
    const minTailRatio = row.min_tail_ratio || minTailRatio;

    const { sections, sizes } = calculateSectionSizes(effectiveHeadcount, capacity, minTailRatio);

    return {
      ...row,
      tagged_students: taggedStudents,
      core_headcount: Number(row.core_headcount) || 0,
      elective_headcount: Number(row.elective_headcount) || 0,
      planning_headcount: effectiveHeadcount,
      effective_headcount: effectiveHeadcount,
      expected_sections: sections,
      section_sizes: sizes,
    };
  }));

  // Count total
  const countSql = `
    SELECT COUNT(*) AS total
    FROM app.v_plan_course_headcount v
    LEFT JOIN app.plan_course_policy pcp
      ON pcp.cycle_id = v.cycle_id
      AND (pcp.batch = v.batch OR pcp.batch IS NULL)
      AND (pcp.course_code = v.course_code OR pcp.course_code IS NULL)
      AND (pcp.area = v.area OR pcp.area IS NULL)
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = v.cycle_id
      AND dcd.batch = v.batch
      AND dcd.semester_norm = v.semester_norm
      AND dcd.course_code = v.course_code
    LEFT JOIN app.plan_capacity_review cr
      ON cr.cycle_id = v.cycle_id
      AND cr.batch = v.batch
      AND cr.semester_norm = v.semester_norm
      AND cr.course_code = v.course_code
    ${whereClause}
  `;

  const countResult = await sequelize.query(countSql, {
    type: QueryTypes.SELECT,
    replacements,
  });

  return {
    data: courses,
    total: parseInt(countResult[0].total, 10),
  };
}

/**
 * Bulk sets capacity policies.
 *
 * @param {number} cycleId
 * @param {object} body - { policies: [{ batch, course_code, area, capacity, min_tail_ratio, notes }] }
 * @param {object} user
 * @returns {Promise<object>}
 */
async function setCapacity(cycleId, body, user = null) {
  await assertEditable(cycleId, 'CAPACITY');

  const { PlanCoursePolicy } = require('../../../models/planning');
  const sequelize = PlanCoursePolicy.sequelize;

  const { policies = [] } = body;
  if (!Array.isArray(policies)) {
    const error = new Error('policies must be an array');
    error.status = 400;
    throw error;
  }

  const userId = getUserId(user);

  // Use existing policyController logic via direct model operations
  const t = await sequelize.transaction();
  try {
    // Insert or update policies
    for (const p of policies) {
      const scope = {
        cycle_id: cycleId,
        batch: p.batch ? String(p.batch).trim() : null,
        course_code: p.course_code ? String(p.course_code).trim().toUpperCase() : null,
        area: p.area ? String(p.area).trim() : null,
      };

      const existing = await PlanCoursePolicy.findOne({
        where: scope,
        transaction: t,
      });

      if (existing) {
        await existing.update({
          capacity: p.capacity !== undefined && p.capacity !== null ? Number(p.capacity) : existing.capacity,
          min_tail_ratio: p.min_tail_ratio !== undefined && p.min_tail_ratio !== null ? Number(p.min_tail_ratio) : existing.min_tail_ratio,
          notes: p.notes !== undefined ? String(p.notes).trim() : existing.notes,
        }, { transaction: t });
      } else {
        await PlanCoursePolicy.create({
          ...scope,
          capacity: p.capacity !== undefined && p.capacity !== null ? Number(p.capacity) : null,
          min_tail_ratio: p.min_tail_ratio !== undefined && p.min_tail_ratio !== null ? Number(p.min_tail_ratio) : null,
          notes: p.notes ? String(p.notes).trim() : null,
          created_by: userId,
        }, { transaction: t });
      }
    }

    await t.commit();

    await logChangeSet({
      cycleId,
      changeSetId: `capacity-set-${Date.now()}`,
      actor: user,
      operationType: 'SET_CAPACITY',
      reason: 'Bulk set capacity policies',
      affectedCount: policies.length,
      metadata: { policies },
    });

    return { updated: policies.length };
  } catch (err) {
    await t.rollback();
    throw err;
  }
}

/**
 * Reconciles a course, storing the current headcount.
 *
 * @param {number} cycleId
 * @param {object} body - { batch, semester_norm, course_code, note }
 * @param {object} user
 * @returns {Promise<object>}
 */
async function reconcile(cycleId, body, user = null) {
  await assertEditable(cycleId, 'CAPACITY');

  const { PlanCapacityReview } = require('../../../models/planning');
  const sequelize = PlanCapacityReview.sequelize;

  const { batch, semester_norm, course_code, note } = body;

  if (!batch || !semester_norm || !course_code) {
    const error = new Error('batch, semester_norm, and course_code are required');
    error.status = 400;
    throw error;
  }

  // Get current headcount
  const headcountSql = `
    SELECT headcount
    FROM app.v_plan_course_headcount
    WHERE cycle_id = :cycleId
      AND batch = :batch
      AND semester_norm = :semester_norm
      AND course_code = :course_code
  `;

  const headcountResult = await sequelize.query(headcountSql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId, batch, semester_norm, course_code },
  });

  if (headcountResult.length === 0) {
    const error = new Error('Course not found in headcount view');
    error.status = 404;
    throw error;
  }

  const headcount = headcountResult[0].headcount;
  const userId = getUserId(user);

  const [review] = await PlanCapacityReview.findOrCreate({
    where: {
      cycle_id: cycleId,
      batch,
      semester_norm,
      course_code,
    },
    defaults: {
      reconciled: true,
      reconciled_headcount: headcount,
      note,
      reconciled_by: userId,
      reconciled_at: new Date(),
    },
  });

  if (!review.isNewRecord) {
    await review.update({
      reconciled: true,
      reconciled_headcount: headcount,
      note,
      reconciled_by: userId,
      reconciled_at: new Date(),
      updated_at: new Date(),
    });
  }

  return { reconciled: true, headcount };
}

/**
 * Bulk reconciles multiple courses.
 *
 * @param {number} cycleId
 * @param {object} body - { items: [{ batch, semester_norm, course_code, note }] }
 * @param {object} user
 * @returns {Promise<object>}
 */
async function bulkReconcile(cycleId, body, user = null) {
  await assertEditable(cycleId, 'CAPACITY');

  const { items = [] } = body;
  if (!Array.isArray(items)) {
    const error = new Error('items must be an array');
    error.status = 400;
    throw error;
  }

  let reconciled = 0;
  for (const item of items) {
    await reconcile(cycleId, item, user);
    reconciled++;
  }

  return { reconciled };
}

/**
 * Unreconciles a course.
 *
 * @param {number} cycleId
 * @param {object} body - { batch, semester_norm, course_code }
 * @param {object} user
 * @returns {Promise<object>}
 */
async function unreconcile(cycleId, body, user = null) {
  await assertEditable(cycleId, 'CAPACITY');

  const { PlanCapacityReview } = require('../../../models/planning');

  const { batch, semester_norm, course_code } = body;

  if (!batch || !semester_norm || !course_code) {
    const error = new Error('batch, semester_norm, and course_code are required');
    error.status = 400;
    throw error;
  }

  const [updated] = await PlanCapacityReview.update(
    {
      reconciled: false,
      reconciled_headcount: null,
      note: null,
      reconciled_by: null,
      reconciled_at: null,
      updated_at: new Date(),
    },
    {
      where: {
        cycle_id: cycleId,
        batch,
        semester_norm,
        course_code,
      },
    }
  );

  return { unreconciled: updated > 0 };
}

/**
 * Returns summary statistics for the capacity stage.
 *
 * @param {number} cycleId
 * @returns {Promise<object>}
 */
async function getSummary(cycleId) {
  const { PlanCapacityReview, PlanCoursePolicy } = require('../../../models/planning');
  const sequelize = PlanCapacityReview.sequelize;

  const cycle = await require('../../../models/planning').PlanCycle.findByPk(cycleId);
  const defaultCapacity = cycle?.default_capacity || 40;

  const sql = `
    SELECT
      COUNT(*) AS total_courses,
      COUNT(*) FILTER (WHERE (COALESCE(dcd.decision, 'ACTIVE') = 'ACTIVE' OR COALESCE(v.core_headcount, 0) > 0)) AS active_courses,
      COUNT(*) FILTER (WHERE cr.reconciled = true) AS reconciled_courses,
      COUNT(*) FILTER (WHERE cr.reconciled = false OR cr.reconciled IS NULL) AS unreconciled_courses,
      COUNT(*) FILTER (WHERE cr.reconciled_headcount IS NOT NULL AND v.headcount <> cr.reconciled_headcount) AS drifted_courses,
      SUM(v.headcount + v.eligible) AS total_headcount,
      SUM(v.eligible) AS total_tagged_students,
      SUM(COALESCE(pcp.capacity, :defaultCapacity)) AS total_capacity
    FROM app.v_plan_course_headcount v
    LEFT JOIN app.plan_course_policy pcp
      ON pcp.cycle_id = v.cycle_id
      AND (pcp.batch = v.batch OR pcp.batch IS NULL)
      AND (pcp.course_code = v.course_code OR pcp.course_code IS NULL)
      AND (pcp.area = v.area OR pcp.area IS NULL)
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = v.cycle_id
      AND dcd.batch = v.batch
      AND dcd.semester_norm = v.semester_norm
      AND dcd.course_code = v.course_code
    LEFT JOIN app.plan_capacity_review cr
      ON cr.cycle_id = v.cycle_id
      AND cr.batch = v.batch
      AND cr.semester_norm = v.semester_norm
      AND cr.course_code = v.course_code
    WHERE v.cycle_id = :cycleId
  `;

  const result = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId, defaultCapacity },
  });

  const row = result[0];

  // Calculate expected sections
  const coursesSql = `
    SELECT
      v.headcount,
      v.eligible,
      COALESCE(pcp.capacity, :defaultCapacity) AS capacity,
      COALESCE(pcp.min_tail_ratio, 0.75) AS min_tail_ratio
    FROM app.v_plan_course_headcount v
    LEFT JOIN app.plan_course_policy pcp
      ON pcp.cycle_id = v.cycle_id
      AND (pcp.batch = v.batch OR pcp.batch IS NULL)
      AND (pcp.course_code = v.course_code OR pcp.course_code IS NULL)
      AND (pcp.area = v.area OR pcp.area IS NULL)
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = v.cycle_id
      AND dcd.batch = v.batch
      AND dcd.semester_norm = v.semester_norm
      AND dcd.course_code = v.course_code
    WHERE v.cycle_id = :cycleId
      AND (COALESCE(dcd.decision, 'ACTIVE') = 'ACTIVE' OR COALESCE(v.core_headcount, 0) > 0)
  `;

  const courses = await sequelize.query(coursesSql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId, defaultCapacity },
  });

  let totalExpectedSections = 0;
  let coursesNeedingManySections = 0;

  for (const c of courses) {
    const { sections } = calculateSectionSizes(
      calculatePlanningHeadcount(c.headcount, c.eligible),
      c.capacity,
      c.min_tail_ratio
    );
    totalExpectedSections += sections;
    if (sections > 3) {
      coursesNeedingManySections++;
    }
  }

  return {
    total_courses: parseInt(row.total_courses, 10) || 0,
    active_courses: parseInt(row.active_courses, 10) || 0,
    reconciled_courses: parseInt(row.reconciled_courses, 10) || 0,
    unreconciled_courses: parseInt(row.unreconciled_courses, 10) || 0,
    drifted_courses: parseInt(row.drifted_courses, 10) || 0,
    total_headcount: parseInt(row.total_headcount, 10) || 0,
    total_tagged_students: parseInt(row.total_tagged_students, 10) || 0,
    total_capacity: parseInt(row.total_capacity, 10) || 0,
    expected_sections: totalExpectedSections,
    courses_needing_many_sections: coursesNeedingManySections,
  };
}

/**
 * Freezes demand by writing plan_offering rows with source='DEMAND'.
 *
 * @param {number} cycleId
 * @param {object} body - { allowUnreconciled: boolean, reason: string }
 * @param {object} user
 * @returns {Promise<object>}
 */
async function freezeDemand(cycleId, body, user = null, opts = {}) {
  // opts.skipEditableCheck / opts.stageKey / opts.electivesFinal are used when Student Electives completes and
  // freezes demand itself (the Capacity stage was retired); the legacy route keeps the old behaviour.
  if (!opts.skipEditableCheck) await assertEditable(cycleId, 'CAPACITY');

  const { PlanCycle, PlanOffering, PlanSectionFaculty, PlanCourseOwner } = require('../../../models/planning');
  const sequelize = PlanOffering.sequelize;

  const { allowUnreconciled = false, reason } = body;

  if (!allowUnreconciled) {
    // Check all ACTIVE courses are reconciled
    const unreconciledSql = `
      SELECT COUNT(*) AS count
      FROM app.v_plan_course_headcount v
      LEFT JOIN app.plan_course_decision dcd
        ON dcd.cycle_id = v.cycle_id
        AND dcd.batch = v.batch
        AND dcd.semester_norm = v.semester_norm
        AND dcd.course_code = v.course_code
      LEFT JOIN app.plan_capacity_review cr
        ON cr.cycle_id = v.cycle_id
        AND cr.batch = v.batch
        AND cr.semester_norm = v.semester_norm
        AND cr.course_code = v.course_code
      WHERE v.cycle_id = :cycleId
        AND (COALESCE(dcd.decision, 'ACTIVE') = 'ACTIVE' OR COALESCE(v.core_headcount, 0) > 0)
        AND (cr.reconciled IS NULL OR cr.reconciled = false)
    `;

    const result = await sequelize.query(unreconciledSql, {
      type: QueryTypes.SELECT,
      replacements: { cycleId },
    });

    if (parseInt(result[0].count, 10) > 0) {
      const error = new Error('Cannot freeze demand: some courses are not reconciled. Set allowUnreconciled=true to proceed.');
      error.status = 409;
      error.code = 'UNRECONCILED_COURSES';
      throw error;
    }
  }

  // Check if any DEMAND offerings have faculty assigned
  const facultyCheckSql = `
    SELECT COUNT(*) AS count
    FROM app.plan_offering po
    INNER JOIN app.plan_section ps ON ps.offering_id = po.id
    INNER JOIN app.plan_section_faculty psf ON psf.section_id = ps.id
    WHERE po.cycle_id = :cycleId
      AND po.source = 'DEMAND'
  `;

  const facultyResult = await sequelize.query(facultyCheckSql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId },
  });

  if (parseInt(facultyResult[0].count, 10) > 0) {
    const error = new Error('Cannot freeze demand: some DEMAND offerings already have faculty assigned.');
    error.status = 409;
    error.code = 'SECTIONS_HAVE_FACULTY';
    throw error;
  }

  const cycle = await PlanCycle.findByPk(cycleId);
  const defaultCapacity = cycle.default_capacity || 40;

  const userId = getUserId(user);

  // Get all ACTIVE courses with headcount and policy
  const coursesSql = `
    SELECT
      v.batch,
      v.semester_norm,
      v.course_code,
      v.course_title,
      v.credits,
      v.department,
      v.area,
      v.alloc_class,
      v.headcount,
      v.eligible,
      ${opts.electivesFinal ? 'v.headcount' : '(v.headcount + v.eligible)'} AS planning_headcount,
      v.major_demand,
      v.secondary_major_demand,
      v.minor_demand,
      COALESCE(pcp.capacity, :defaultCapacity) AS capacity_resolved,
      COALESCE(pcp.min_tail_ratio, 0.75) AS min_tail_ratio
    FROM app.v_plan_course_headcount v
    LEFT JOIN app.plan_course_policy pcp
      ON pcp.cycle_id = v.cycle_id
      AND (pcp.batch = v.batch OR pcp.batch IS NULL)
      AND (pcp.course_code = v.course_code OR pcp.course_code IS NULL)
      AND (pcp.area = v.area OR pcp.area IS NULL)
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = v.cycle_id
      AND dcd.batch = v.batch
      AND dcd.semester_norm = v.semester_norm
      AND dcd.course_code = v.course_code
    WHERE v.cycle_id = :cycleId
      AND (COALESCE(dcd.decision, 'ACTIVE') = 'ACTIVE' OR COALESCE(v.core_headcount, 0) > 0)
  `;

  const courses = await sequelize.query(coursesSql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId, defaultCapacity },
  });

  const t = await sequelize.transaction();
  try {
    let created = 0;

    for (const course of courses) {
      const key = `${course.batch}|${course.semester_norm}|${course.course_code}`;

      // Resolve ownership
      const owner = await resolveOwner({
        cycleId,
        batch: course.batch,
        courseCode: course.course_code,
        department: course.department,
        area: course.area,
      });

      // Check if DEMAND offering exists
      const existing = await PlanOffering.findOne({
        where: {
          cycle_id: cycleId,
          key,
          source: 'DEMAND',
        },
        transaction: t,
      });

      if (existing) {
        // Only update if no faculty assigned
        const hasFaculty = await PlanSectionFaculty.count({
          where: {
            section_id: { [Op.in]: sequelize.literal(`(SELECT id FROM app.plan_section WHERE offering_id = ${existing.id})`) },
          },
          transaction: t,
        });

        if (hasFaculty === 0) {
          await existing.update({
            demand_count: course.planning_headcount,
            major_demand: course.major_demand,
            secondary_major_demand: course.secondary_major_demand,
            minor_demand: course.minor_demand,
            capacity_resolved: course.capacity_resolved,
            department_id: owner?.department_id,
            school_id: owner?.school_id,
            area_id: owner?.area_id,
            owner_from_ay: owner?.from_annexure ? cycle.annexure_academic_year : null,
            updated_at: new Date(),
          }, { transaction: t });
          created++;
        }
      } else {
        await PlanOffering.create({
          cycle_id: cycleId,
          key,
          batch: course.batch,
          semester: course.semester_norm,
          course_code: course.course_code,
          course_title: course.course_title,
          credits: course.credits,
          attribute: course.attribute,
          department_id: owner?.department_id,
          school_id: owner?.school_id,
          area_id: owner?.area_id,
          owner_from_ay: owner?.from_annexure ? cycle.annexure_academic_year : null,
          source: 'DEMAND',
          demand_count: course.planning_headcount,
          major_demand: course.major_demand,
          secondary_major_demand: course.secondary_major_demand,
          minor_demand: course.minor_demand,
          capacity_resolved: course.capacity_resolved,
          sections_from_demand: true,
          created_by: userId,
          created_at: new Date(),
          updated_at: new Date(),
        }, { transaction: t });
        created++;
      }
    }

    await t.commit();

    await bumpVersion(cycleId, opts.stageKey || 'CAPACITY');

    await logChangeSet({
      cycleId,
      changeSetId: `capacity-freeze-${Date.now()}`,
      actor: user,
      operationType: 'FREEZE_DEMAND',
      reason: reason || 'Freeze demand for sectioning',
      affectedCount: created,
      metadata: { allowUnreconciled },
    });

    return { created };
  } catch (err) {
    await t.rollback();
    throw err;
  }
}

/** Freeze demand because Student Electives is being completed: final selections, no reconciliation step. */
function freezeDemandForElectives(cycleId, user = null) {
  return freezeDemand(
    cycleId,
    { allowUnreconciled: true, reason: 'Student Electives completed - demand frozen for sectioning' },
    user,
    { skipEditableCheck: true, stageKey: 'ELECTIVES', electivesFinal: true }
  );
}

module.exports = {
  freezeDemandForElectives,
  getCourses,
  setCapacity,
  reconcile,
  bulkReconcile,
  unreconcile,
  getSummary,
  freezeDemand,
};

// Register exports
registerStageExport('CAPACITY', async (cycle, query, wb, stage) => {
  const { PlanCoursePolicy, PlanCapacityReview } = require('../../../models/planning');
  const sequelize = PlanCapacityReview.sequelize;

  const cycleId = cycle.id;
  const defaultCapacity = cycle.default_capacity || 40;

  // Capacity plan export
  const sql = `
    SELECT
      v.batch,
      v.semester_norm,
      v.course_code,
      v.course_title,
      v.headcount,
      v.eligible AS tagged_students,
      (v.headcount + v.eligible) AS planning_headcount,
      COALESCE(pcp.capacity, :defaultCapacity) AS capacity,
      COALESCE(pcp.min_tail_ratio, 0.75) AS min_tail_ratio,
      cr.reconciled,
      cr.reconciled_headcount,
      CASE
        WHEN cr.reconciled_headcount IS NOT NULL AND v.headcount <> cr.reconciled_headcount
        THEN true
        ELSE false
      END AS drifted,
      cr.note
    FROM app.v_plan_course_headcount v
    LEFT JOIN app.plan_course_policy pcp
      ON pcp.cycle_id = v.cycle_id
      AND (pcp.batch = v.batch OR pcp.batch IS NULL)
      AND (pcp.course_code = v.course_code OR pcp.course_code IS NULL)
      AND (pcp.area = v.area OR pcp.area IS NULL)
    LEFT JOIN app.plan_capacity_review cr
      ON cr.cycle_id = v.cycle_id
      AND cr.batch = v.batch
      AND cr.semester_norm = v.semester_norm
      AND cr.course_code = v.course_code
    WHERE v.cycle_id = :cycleId
    ORDER BY v.batch, v.semester_norm, v.course_code
  `;

  const rows = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId, defaultCapacity },
  });

  await addTableSheet(wb, 'Capacity Plan', [
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Semester', key: 'semester_norm', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Course Title', key: 'course_title', width: 40 },
    { header: 'Allocated Students', key: 'headcount', width: 18 },
    { header: 'Elective Tags', key: 'tagged_students', width: 14 },
    { header: 'Planning Headcount', key: 'planning_headcount', width: 18 },
    { header: 'Capacity', key: 'capacity', width: 10 },
    { header: 'Min Tail Ratio', key: 'min_tail_ratio', width: 12 },
    { header: 'Reconciled', key: 'reconciled', width: 10 },
    { header: 'Reconciled Headcount', key: 'reconciled_headcount', width: 18 },
    { header: 'Drifted', key: 'drifted', width: 8 },
    { header: 'Note', key: 'note', width: 40 },
  ], rows.map(row => ({
      batch: row.batch,
      semester_norm: row.semester_norm,
      course_code: row.course_code,
      course_title: row.course_title,
      headcount: row.headcount,
      tagged_students: row.tagged_students,
      planning_headcount: row.planning_headcount,
      capacity: row.capacity,
      min_tail_ratio: row.min_tail_ratio,
      reconciled: row.reconciled ? 'Yes' : 'No',
      reconciled_headcount: row.reconciled_headcount,
      drifted: row.drifted ? 'Yes' : 'No',
      note: row.note || '',
  })));

  // Drift list export
  const drifted = rows.filter(r => r.drifted);
  if (drifted.length > 0) {
    await addTableSheet(wb, 'Drift List', [
      { header: 'Batch', key: 'batch', width: 12 },
      { header: 'Semester', key: 'semester_norm', width: 12 },
      { header: 'Course Code', key: 'course_code', width: 15 },
      { header: 'Current Headcount', key: 'headcount', width: 15 },
      { header: 'Reconciled Headcount', key: 'reconciled_headcount', width: 18 },
      { header: 'Delta', key: 'delta', width: 10 },
    ], drifted.map(row => ({
        batch: row.batch,
        semester_norm: row.semester_norm,
        course_code: row.course_code,
        headcount: row.headcount,
        reconciled_headcount: row.reconciled_headcount,
        delta: row.headcount - row.reconciled_headcount,
    })));
  }

  // Over-capacity export
  const multiplier = query.multiplier || 1;
  const overCapacity = rows.filter(r => r.planning_headcount > r.capacity * multiplier);
  if (overCapacity.length > 0) {
    await addTableSheet(wb, 'Over Capacity', [
      { header: 'Batch', key: 'batch', width: 12 },
      { header: 'Semester', key: 'semester_norm', width: 12 },
      { header: 'Course Code', key: 'course_code', width: 15 },
      { header: 'Allocated Students', key: 'headcount', width: 18 },
      { header: 'Elective Tags', key: 'tagged_students', width: 14 },
      { header: 'Planning Headcount', key: 'planning_headcount', width: 18 },
      { header: 'Capacity', key: 'capacity', width: 10 },
      { header: 'Capacity × N', key: 'capacity_n', width: 15 },
      { header: 'Over By', key: 'over_by', width: 10 },
    ], overCapacity.map(row => ({
        batch: row.batch,
        semester_norm: row.semester_norm,
        course_code: row.course_code,
        headcount: row.headcount,
        tagged_students: row.tagged_students,
        planning_headcount: row.planning_headcount,
        capacity: row.capacity,
        capacity_n: row.capacity * multiplier,
        over_by: row.planning_headcount - row.capacity * multiplier,
    })));
  }

  return { name: 'Capacity Stage Export' };
});
