// server/service/planning/electives/electiveService.js
'use strict';

const { Op, QueryTypes } = require('sequelize');
const { assertEditable } = require('../workflow/stageGuard');
const { bumpVersion } = require('../workflow/stageService');
const { logAudit, logChangeSet } = require('../auditLogger');
const { registerStageExport, addTableSheet } = require('../workflow/exportKit');
const { buildIndex } = require('../crosslist/conflictIndex');
const { findConflictingCourses } = require('../allocation/conflictResolver');
const { STUDENT_PROFILE_CTE } = require('../studentProfileSql');
const { getCycleAcademicYear } = require('../planningConfig');
const {
  DEFAULT_CREDIT_RANGE,
  normalizeDeclaredArea,
  normalizeCreditRangePolicies,
  validateCreditRangePolicies,
  resolveCreditRange,
} = require('./creditRangePolicy');

function getUserId(user) {
  if (!user) return null;
  return user.userId ? parseInt(user.userId, 10) : (user.id ? parseInt(user.id, 10) : null);
}

/**
 * Returns elective courses with eligibility, selections, forced counts, and decisions.
 *
 * @param {number} cycleId
 * @param {object} query - filters: batch, department, area, decision, search, minEnrolment
 * @returns {Promise<{data: array[], total: number, page: number, pages: number}>}
 */
async function getCourses(cycleId, query = {}) {
  const { PlanCycle, PlanCourseDecision, PlanAllocation } = require('../../../models/planning');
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
    decision,
    search,
    minEnrolment,
    page = 1,
    limit = 100,
  } = query;

  const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

  // Get min enrolment from config or default to 10
  const minEnrol = minEnrolment !== undefined ? parseInt(minEnrolment, 10) : (cycle.config?.electives?.minEnrolment || 10);

  // Build WHERE clauses
  const whereClauses = ['v.alloc_class = \'ELECTIVE\''];
  const replacements = { cycleId, minEnrol };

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
  if (decision) {
    if (decision === 'ACTIVE') {
      whereClauses.push("COALESCE(dcd.decision, 'ACTIVE') = 'ACTIVE'");
    } else if (decision === 'DROPPED') {
      whereClauses.push("dcd.decision = 'DROPPED'");
    } else {
      whereClauses.push('dcd.decision = :decision');
      replacements.decision = decision;
    }
  }
  if (search) {
    whereClauses.push('(v.course_code ILIKE :search OR v.course_title ILIKE :search)');
    replacements.search = `%${search}%`;
  }

  const whereSql = whereClauses.join(' AND ');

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
      v.headcount,
      v.eligible,
      v.selected,
      v.forced,
      v.conflicts,
      COALESCE(dcd.decision, 'ACTIVE') AS decision,
      dcd.reason_code,
      dcd.reason,
      CASE WHEN v.headcount < :minEnrol THEN true ELSE false END AS low_enrolment
    FROM app.v_plan_course_headcount v
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = v.cycle_id
      AND dcd.batch = v.batch
      AND dcd.semester_norm = v.semester_norm
      AND dcd.course_code = v.course_code
    WHERE ${whereSql}
    ORDER BY v.batch, v.semester_norm, v.course_code
    LIMIT :limit OFFSET :offset
  `;

  replacements.limit = parseInt(limit, 10);
  replacements.offset = offset;

  const rows = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements,
  });

  const parsedRows = rows.map((r) => ({
    ...r,
    credits: Number(r.credits) || 0,
    headcount: Number(r.headcount) || 0,
    eligible: Number(r.eligible) || 0,
    selected: Number(r.selected) || 0,
    forced: Number(r.forced) || 0,
    conflicts: Number(r.conflicts) || 0,
  }));

  // Count query
  const countSql = `
    SELECT COUNT(*) AS total
    FROM app.v_plan_course_headcount v
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = v.cycle_id
      AND dcd.batch = v.batch
      AND dcd.semester_norm = v.semester_norm
      AND dcd.course_code = v.course_code
    WHERE ${whereSql}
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
 * Returns a student's elective tags, selections, conflicts, and allocated core credits.
 *
 * @param {number} cycleId
 * @param {string} studentId
 * @returns {Promise<object>}
 */
async function getStudentElectives(cycleId, studentId) {
  const { PlanCycle, PlanAllocation, PlanCourseDecision } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  // Get student's elective allocations
  const electivesSql = `
    SELECT
      a.batch,
      a.semester_norm,
      a.course_code,
      a.course_title,
      a.credits,
      a.attribute,
      a.status,
      a.status_reason,
      a.conflict_with,
      a.conflict_ack,
      a.locked,
      COALESCE(dcd.decision, 'ACTIVE') AS decision
    FROM app.plan_allocation a
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = a.cycle_id
      AND dcd.batch = a.batch
      AND dcd.semester_norm = a.semester_norm
      AND upper(btrim(dcd.course_code)) = upper(btrim(a.course_code))
    WHERE a.cycle_id = :cycleId
      AND a.student_id = :studentId
      AND a.alloc_class = 'ELECTIVE'
    ORDER BY a.semester_norm, a.course_code
  `;

  const electives = await sequelize.query(electivesSql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId, studentId },
  });

  // Get allocated core credits
  const coreCreditsSql = `
    SELECT
      semester_norm,
      SUM(CAST(credits AS NUMERIC)) FILTER (WHERE status IN ('ALLOCATED', 'SELECTED', 'FORCED')) AS total_credits
    FROM app.plan_allocation
    WHERE cycle_id = :cycleId
      AND student_id = :studentId
      AND alloc_class = 'CORE'
      AND status IN ('ALLOCATED', 'SELECTED', 'FORCED')
    GROUP BY semester_norm
  `;

  const coreCredits = await sequelize.query(coreCreditsSql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId, studentId },
  });

  // Get total credits (core + electives)
  const totalCreditsSql = `
    SELECT
      semester_norm,
      SUM(CAST(credits AS NUMERIC)) FILTER (WHERE status IN ('ALLOCATED', 'SELECTED', 'FORCED')) AS total_credits
    FROM app.plan_allocation
    WHERE cycle_id = :cycleId
      AND student_id = :studentId
      AND status IN ('ALLOCATED', 'SELECTED', 'FORCED')
    GROUP BY semester_norm
  `;

  const totalCredits = await sequelize.query(totalCreditsSql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId, studentId },
  });

  return {
    electives,
    coreCredits,
    totalCredits,
  };
}

/**
 * Force allocates an elective to students.
 *
 * Upgrades ELIGIBLE → FORCED (or inserts ELIGIBLE row first if needed).
 * Runs conflict check (R4) - conflicting students are skipped.
 *
 * @param {number} cycleId
 * @param {object} body - { scope: { students: [ids] } | { batch, major?, minor? }, course_code, reason, override }
 * Negative prerequisite and degree-audit conflicts cannot be overridden.
 * @param {object} user
 * @returns {Promise<{forced: number, skipped: array[]}>}
 */
async function forceAllocate(cycleId, body, user = null) {
  await assertEditable(cycleId, 'ELECTIVES');

  const { PlanCycle, PlanAllocation, PlanCourseDecision, StudentsMajorMinor, Annexure } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const { scope, course_code, reason, override = false } = body;

  if (!scope || !course_code) {
    const error = new Error('scope and course_code are required');
    error.status = 400;
    throw error;
  }
  const targetCode = String(course_code).trim().toUpperCase();
  if (!targetCode) {
    const error = new Error('course_code must not be blank');
    error.status = 400;
    throw error;
  }

  const userId = getUserId(user);
  let scopeStudents = [];

  // Resolve target students from scope
  if (scope.students && Array.isArray(scope.students)) {
    // Direct student IDs
    scopeStudents = scope.students.map(id => ({ student_id: id }));
  } else if (scope.batch) {
    scopeStudents = await StudentsMajorMinor.findAll({
      where: { batch: scope.batch },
      raw: true,
    });
  } else {
    const error = new Error('Invalid scope: must provide students array or batch');
    error.status = 400;
    throw error;
  }

  if (scopeStudents.length === 0) {
    return { forced: 0, skipped: [] };
  }

  const studentIds = Array.from(new Set(scopeStudents.map(student => student.student_id).filter(Boolean)));
  if (studentIds.length === 0) {
    return { forced: 0, skipped: [] };
  }
  const [profileRows, allocatedRows, historyRows] = await Promise.all([
    sequelize.query(
      `${STUDENT_PROFILE_CTE}
       SELECT student_id, batch, major, secondary_major AS "secondaryMajor", minor
       FROM student_profiles
       WHERE student_id IN (:studentIds)`,
      { replacements: { studentIds }, type: QueryTypes.SELECT }
    ),
    PlanAllocation.findAll({
      where: {
        cycle_id: cycleId,
        student_id: { [Op.in]: studentIds },
        status: { [Op.in]: ['ALLOCATED', 'SELECTED', 'FORCED'] },
      },
      attributes: ['student_id', 'course_code'],
      raw: true,
    }),
    sequelize.query(
      `SELECT student_id, UPPER(TRIM(course_code)) AS course_code
       FROM (
         SELECT student_id, course_code, enrollment_status
         FROM app.degreeprogressaudit
         WHERE student_id IN (:studentIds)
         UNION ALL
         SELECT student_id, course_code, enrollment_status
         FROM app.pg_degree_progress_audit
         WHERE student_id IN (:studentIds)
       ) audit
       WHERE course_code IS NOT NULL
         AND UPPER(TRIM(COALESCE(enrollment_status, ''))) IN ('COMPLETED', 'ENROLLED')`,
      { replacements: { studentIds }, type: QueryTypes.SELECT }
    ),
  ]);
  const profilesByStudent = new Map(profileRows.map(profile => [profile.student_id, profile]));
  const allocatedByStudent = new Map();
  for (const row of allocatedRows) {
    if (!allocatedByStudent.has(row.student_id)) allocatedByStudent.set(row.student_id, new Set());
    allocatedByStudent.get(row.student_id).add(row.course_code);
  }
  const historyByStudent = new Map();
  for (const row of historyRows) {
    if (!historyByStudent.has(row.student_id)) historyByStudent.set(row.student_id, new Set());
    historyByStudent.get(row.student_id).add(row.course_code);
  }

  let targetStudents = scopeStudents.map(student => ({
    ...student,
    ...(profilesByStudent.get(student.student_id) || {}),
  }));
  if (scope.batch && scope.major) {
    targetStudents = targetStudents.filter(student => student.major === scope.major);
  }
  if (scope.batch && scope.minor) {
    targetStudents = targetStudents.filter(student => student.minor === scope.minor);
  }
  targetStudents = Array.from(
    new Map(targetStudents.map(student => [student.student_id, student])).values()
  );
  if (targetStudents.length === 0) {
    return { forced: 0, skipped: [] };
  }

  // Load negative cross-listing rules for conflict checking
  const { PlanCrossListingRule } = require('../../../models/planning');
  const rules = await PlanCrossListingRule.findAll({
    where: {
      cycle_id: cycleId,
      status: 'ACTIVE',
      [Op.or]: [
        { course_code: targetCode },
        { conflict_codes: { [Op.contains]: [targetCode] } },
      ],
    },
    raw: true,
  });
  const conflictIndex = buildIndex(rules);

  const skipped = [];
  let forcedCount = 0;

  for (const student of targetStudents) {
    const studentId = student.student_id;

    const studentData = student;
    const historyCourses = historyByStudent.get(studentId) || new Set();
    const existingCourses = allocatedByStudent.get(studentId) || new Set();
    const conflictingCourses = findConflictingCourses(
      studentData,
      targetCode,
      existingCourses,
      historyCourses,
      conflictIndex
    );

    if (historyCourses.has(targetCode)) {
      skipped.push({
        student_id: studentId,
        conflict_with: [targetCode],
        reason: 'Course is already enrolled or completed according to degree audit',
      });
      continue;
    }

    if (conflictingCourses.length > 0) {
      skipped.push({
        student_id: studentId,
        conflict_with: conflictingCourses,
        reason: 'Negative prerequisite conflicts with an allocated, enrolled, or completed course',
      });
      continue;
    }

    // Check if student already has an ELIGIBLE row for this course
    const existing = await PlanAllocation.findOne({
      where: {
        cycle_id: cycleId,
        student_id: studentId,
        course_code: targetCode,
        alloc_class: 'ELECTIVE',
      },
    });

    if (existing) {
      // Upgrade to FORCED
      if (existing.status !== 'FORCED') {
        await existing.update({
          status: 'FORCED',
          status_reason: reason || 'Force allocated by admin',
          locked: true,
          decided_by: userId,
          decided_at: new Date(),
        });
        forcedCount++;
      }
    } else {
      // Try to find Annexure row to create allocation
      const annexure = await Annexure.findOne({
        where: {
          academic_year: getCycleAcademicYear(cycle),
          batch: scope.batch || student.batch,
          course_code: targetCode,
        },
        raw: true,
      });

      if (annexure) {
        await PlanAllocation.create({
          cycle_id: cycleId,
          student_id: studentId,
          student_name: student.student_name,
          batch: annexure.batch,
          academic_year: annexure.academic_year,
          semester: annexure.semester,
          semester_norm: annexure.semester_norm || annexure.semester,
          course_code: annexure.course_code,
          course_title: annexure.course_title,
          credits: annexure.credits,
          annexure_id: annexure.id,
          attribute: annexure.attribute,
          category: annexure.category,
          area: annexure.area,
          department: annexure.department,
          alloc_class: 'ELECTIVE',
          source_type: 'BATCH_WIDE',
          status: 'FORCED',
          status_reason: reason || 'Force allocated by admin',
          locked: true,
          decided_by: userId,
          decided_at: new Date(),
        });
        forcedCount++;
      }
    }
  }

  await bumpVersion(cycleId, 'ELECTIVES');

  await logChangeSet({
    cycleId,
    changeSetId: `electives-force-${Date.now()}`,
    actor: user,
    operationType: 'FORCE_ELECTIVE',
    reason: reason || 'Force allocate elective',
    affectedCount: forcedCount,
    metadata: { course_code, override, skipped_count: skipped.length },
  });

  return { forced: forcedCount, skipped };
}

/**
 * Releases a forced elective back to ELIGIBLE.
 *
 * @param {number} cycleId
 * @param {object} body - { student_id, course_code }
 * @param {object} user
 * @returns {Promise<{released: number}>}
 */
async function unforce(cycleId, body, user = null) {
  await assertEditable(cycleId, 'ELECTIVES');

  const { PlanAllocation } = require('../../../models/planning');

  const { student_id, course_code } = body;

  if (!student_id || !course_code) {
    const error = new Error('student_id and course_code are required');
    error.status = 400;
    throw error;
  }

  const updated = await PlanAllocation.update(
    {
      status: 'ELIGIBLE',
      status_reason: 'Released from forced',
      locked: false,
      decided_by: getUserId(user),
      decided_at: new Date(),
    },
    {
      where: {
        cycle_id: cycleId,
        student_id,
        course_code: course_code.toUpperCase(),
        alloc_class: 'ELECTIVE',
        status: 'FORCED',
      },
    }
  );

  await bumpVersion(cycleId, 'ELECTIVES');

  return { released: updated[0] };
}

/**
 * Releases SELECTED/FORCED back to ELIGIBLE (e.g., after a drop).
 *
 * @param {number} cycleId
 * @param {object} body - { student_id, course_code }
 * @param {object} user
 * @returns {Promise<{released: number}>}
 */
async function release(cycleId, body, user = null) {
  await assertEditable(cycleId, 'ELECTIVES');

  const { PlanAllocation } = require('../../../models/planning');

  const { student_id, course_code } = body;

  if (!student_id || !course_code) {
    const error = new Error('student_id and course_code are required');
    error.status = 400;
    throw error;
  }

  const updated = await PlanAllocation.update(
    {
      status: 'ELIGIBLE',
      status_reason: 'Released after drop',
      locked: false,
      decided_by: getUserId(user),
      decided_at: new Date(),
    },
    {
      where: {
        cycle_id: cycleId,
        student_id,
        course_code: course_code.toUpperCase(),
        alloc_class: 'ELECTIVE',
        status: { [Op.in]: ['SELECTED', 'FORCED'] },
      },
    }
  );

  await bumpVersion(cycleId, 'ELECTIVES');

  return { released: updated[0] };
}

/**
 * Returns students with credit shortfall below configured minimum.
 *
 * @param {number} cycleId
 * @param {object} query - filters: batch, program
 * @returns {Promise<array>}
 */
async function getCreditShortfall(cycleId, query = {}) {
  const { PlanCycle, PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const { batch, program } = query;
  const whereClauses = ['a.cycle_id = :cycleId', "a.status <> 'REMOVED'"];
  const replacements = { cycleId };

  if (batch) {
    whereClauses.push('a.batch = :batch');
    replacements.batch = batch;
  }

  const sql = `WITH
    student_credits AS (
      SELECT
        a.student_id,
        MAX(a.student_name) AS student_name,
        a.batch,
        a.semester_norm,
        SUM(CASE WHEN a.alloc_class = 'CORE'
          AND a.status IN ('ALLOCATED', 'SELECTED', 'FORCED')
          THEN CAST(a.credits AS NUMERIC) ELSE 0 END) AS core_credits,
        SUM(CASE WHEN a.alloc_class = 'ELECTIVE'
          AND a.status IN ('SELECTED', 'FORCED')
          THEN CAST(a.credits AS NUMERIC) ELSE 0 END) AS elective_credits
      FROM app.plan_allocation a
      WHERE ${whereClauses.join(' AND ')}
      GROUP BY a.student_id, a.batch, a.semester_norm
    )
    SELECT sc.student_id, sc.student_name, sc.batch, sc.semester_norm,
           sc.core_credits, sc.elective_credits,
           sc.core_credits + sc.elective_credits AS total_credits,
           student.major, student.minor
    FROM student_credits sc
    LEFT JOIN app.studentsmajorminor student
      ON btrim(student.student_id) = btrim(sc.student_id)
    ORDER BY sc.batch, sc.student_id, sc.semester_norm`;

  const rows = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements,
  });

  const [storedCreditConfig] = await sequelize.query(
    `SELECT credit_range_policies
     FROM app.plan_elective_selection_config
     WHERE planning_cycle_id = :cycleId
     LIMIT 1`,
    { replacements: { cycleId }, type: QueryTypes.SELECT }
  );
  const policies = normalizeCreditRangePolicies(
    storedCreditConfig?.credit_range_policies
      || cycle.config?.elective_selection?.credit_range_policies
  );
  return rows.flatMap(row => {
    if (program && String(row.major || '').toUpperCase() !== String(program).toUpperCase()) {
      return [];
    }

    const range = resolveCreditRange(policies, {
      studentId: row.student_id,
      batch: row.batch,
      major: row.major,
      minor: row.minor,
    });
    const coreCredits = Number(row.core_credits) || 0;
    const electiveCredits = Number(row.elective_credits) || 0;
    const totalCredits = Number(row.total_credits) || 0;
    const shortfall = Math.max(0, range.minimum_credits - totalCredits);
    const overage = Math.max(0, totalCredits - range.maximum_credits);
    if (shortfall === 0 && overage === 0) return [];

    return [{
      student_id: row.student_id,
      student_name: row.student_name,
      batch: row.batch,
      semester_norm: row.semester_norm,
      core_credits: coreCredits,
      elective_credits: electiveCredits,
      total_credits: totalCredits,
      minimum_target_credits: range.minimum_credits,
      maximum_target_credits: range.maximum_credits,
      shortfall,
      overage,
      range_status: shortfall > 0 ? 'BELOW_RANGE' : 'ABOVE_RANGE',
    }];
  });
}

/**
 * Returns students holding SELECTED/FORCED in a DROPPED/FROZEN elective.
 *
 * @param {number} cycleId
 * @returns {Promise<array>}
 */
async function getNeedsReselect(cycleId) {
  const { PlanCycle, PlanAllocation, PlanCourseDecision } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const sql = `
    SELECT
      a.student_id,
      a.student_name,
      a.batch,
      a.course_code,
      a.course_title,
      a.status,
      dcd.decision AS course_decision,
      dcd.reason
    FROM app.plan_allocation a
    INNER JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = a.cycle_id
      AND dcd.batch = a.batch
      AND dcd.semester_norm = a.semester_norm
      AND dcd.course_code = a.course_code
    WHERE a.cycle_id = :cycleId
      AND a.alloc_class = 'ELECTIVE'
      AND (
        (a.status IN ('SELECTED', 'FORCED') AND dcd.decision IN ('DROPPED', 'FROZEN'))
        OR (a.status = 'REMOVED' AND a.status_reason = 'COURSE_DROPPED')
      )
    ORDER BY a.batch, a.student_id, a.course_code
  `;

  const result = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId },
  });

  return result;
}

/**
 * Bulk drops low-enrolment electives from the suggested list.
 *
 * @param {number} cycleId
 * @param {object} body - { rows: [{batch,semester_norm,course_code}], reason_code, reason }
 * @param {object} user
 * @returns {Promise<{dropped: number}>}
 */
async function dropLowEnrolment(cycleId, body, user = null) {
  await assertEditable(cycleId, 'ELECTIVES');

  const { PlanCourseDecision } = require('../../../models/planning');

  const { rows = [], reason_code, reason } = body;

  if (!Array.isArray(rows) || rows.length === 0) {
    const error = new Error('rows array is required');
    error.status = 400;
    throw error;
  }

  let droppedCount = 0;
  const userId = getUserId(user);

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
        decision: 'DROPPED',
        reason_code,
        reason,
        decided_by: userId,
        decided_at: new Date(),
      },
    });

    if (decisionRow.decision !== 'DROPPED') {
      await decisionRow.update({
        decision: 'DROPPED',
        reason_code,
        reason,
        decided_by: userId,
        decided_at: new Date(),
      });
    }

    droppedCount++;
  }

  await bumpVersion(cycleId, 'ELECTIVES');

  await logChangeSet({
    cycleId,
    changeSetId: `electives-low-enrolment-drop-${Date.now()}`,
    actor: user,
    operationType: 'DROP_LOW_ENROLMENT',
    reason: reason || 'Low enrolment drop',
    affectedCount: droppedCount,
    metadata: { reason_code },
  });

  return { dropped: droppedCount };
}

// ── Export Handlers ────────────────────────────────────────────────────────

async function exportElectiveCourses(cycleId, query, wb) {
  const result = await getCourses(cycleId, { ...query, limit: 10000 });

  await addTableSheet(wb, 'Elective Courses', [
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Semester', key: 'semester_norm', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Title', key: 'course_title', width: 35 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Attribute', key: 'attribute', width: 15 },
    { header: 'Headcount', key: 'headcount', width: 12 },
    { header: 'Eligible', key: 'eligible', width: 12 },
    { header: 'Selected', key: 'selected', width: 12 },
    { header: 'Forced', key: 'forced', width: 12 },
    { header: 'Conflicts', key: 'conflicts', width: 12 },
    { header: 'Decision', key: 'decision', width: 12 },
    { header: 'Low Enrolment', key: 'low_enrolment', width: 15 },
  ], result.data);
}

async function exportSelections(cycleId, query, wb) {
  const { PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;

  const sql = `
    SELECT
      a.student_id,
      a.student_name,
      a.batch,
      a.course_code,
      a.course_title,
      a.credits,
      a.status,
      a.status_reason
    FROM app.plan_allocation a
    WHERE a.cycle_id = :cycleId
      AND a.alloc_class = 'ELECTIVE'
      AND a.status IN ('SELECTED', 'FORCED')
    ORDER BY a.batch, a.student_id, a.course_code
  `;

  const result = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId },
  });

  await addTableSheet(wb, 'Selections', [
    { header: 'Student ID', key: 'student_id', width: 15 },
    { header: 'Student Name', key: 'student_name', width: 25 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Title', key: 'course_title', width: 35 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Reason', key: 'status_reason', width: 30 },
  ], result);
}

async function exportForced(cycleId, query, wb) {
  const { PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;

  const sql = `
    SELECT
      a.student_id,
      a.student_name,
      a.batch,
      a.course_code,
      a.course_title,
      a.credits,
      a.status_reason,
      a.decided_by,
      a.decided_at
    FROM app.plan_allocation a
    WHERE a.cycle_id = :cycleId
      AND a.alloc_class = 'ELECTIVE'
      AND a.status = 'FORCED'
    ORDER BY a.batch, a.student_id, a.course_code
  `;

  const result = await sequelize.query(sql, {
    type: QueryTypes.SELECT,
    replacements: { cycleId },
  });

  await addTableSheet(wb, 'Forced Allocations', [
    { header: 'Student ID', key: 'student_id', width: 15 },
    { header: 'Student Name', key: 'student_name', width: 25 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Title', key: 'course_title', width: 35 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Reason', key: 'status_reason', width: 30 },
    { header: 'Decided By', key: 'decided_by', width: 12 },
    { header: 'Decided At', key: 'decided_at', width: 20 },
  ], result);
}

async function exportNeedsReselect(cycleId, query, wb) {
  const result = await getNeedsReselect(cycleId);

  await addTableSheet(wb, 'Needs Re-selection', [
    { header: 'Student ID', key: 'student_id', width: 15 },
    { header: 'Student Name', key: 'student_name', width: 25 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Title', key: 'course_title', width: 35 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Course Decision', key: 'course_decision', width: 15 },
    { header: 'Reason', key: 'reason', width: 30 },
  ], result);
}

async function exportCreditShortfall(cycleId, query, wb) {
  const result = await getCreditShortfall(cycleId, query);

  await addTableSheet(wb, 'Credit Shortfall', [
    { header: 'Student ID', key: 'student_id', width: 15 },
    { header: 'Student Name', key: 'student_name', width: 25 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Semester', key: 'semester_norm', width: 12 },
    { header: 'Total Credits', key: 'total_credits', width: 15 },
    { header: 'Program', key: 'program', width: 20 },
    { header: 'Configured Min', key: 'configured_min', width: 15 },
  ], result);
}

async function exportStudentElectiveMatrix(cycleId, query, wb) {
  const { PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;

  // Stream in chunks of 5000 to keep memory < 10MB
  async function* streamElectiveMatrix() {
    const limit = 5000;
    let offset = 0;
    while (true) {
      const rows = await sequelize.query(`
        SELECT
          a.student_id,
          a.student_name,
          a.batch,
          a.course_code,
          a.course_title,
          a.credits,
          a.status,
          a.conflict_with,
          a.conflict_ack
        FROM app.plan_allocation a
        WHERE a.cycle_id = :cycleId
          AND a.alloc_class = 'ELECTIVE'
        ORDER BY a.batch, a.student_id, a.course_code
        LIMIT :limit OFFSET :offset
      `, {
        type: QueryTypes.SELECT,
        replacements: { cycleId, limit, offset },
      });

      for (const r of rows) {
        yield {
          ...r,
          conflict_with: Array.isArray(r.conflict_with) ? r.conflict_with.join(', ') : (r.conflict_with || ''),
          conflict_ack: r.conflict_ack ? 'YES' : 'NO',
        };
      }
      if (rows.length < limit) break;
      offset += limit;
    }
  }

  await addTableSheet(wb, 'Student x Elective Matrix', [
    { header: 'Student ID', key: 'student_id', width: 15 },
    { header: 'Student Name', key: 'student_name', width: 25 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Course Code', key: 'course_code', width: 15 },
    { header: 'Title', key: 'course_title', width: 35 },
    { header: 'Credits', key: 'credits', width: 10 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Conflict With', key: 'conflict_with', width: 30 },
    { header: 'Conflict Ack', key: 'conflict_ack', width: 12 },
  ], streamElectiveMatrix());
}

// Register export handlers
registerStageExport('ELECTIVES', async (cycle, query, wb, stage) => {
  await exportElectiveCourses(cycle.id, query, wb);
  await exportSelections(cycle.id, query, wb);
  await exportForced(cycle.id, query, wb);
  await exportNeedsReselect(cycle.id, query, wb);
  await exportCreditShortfall(cycle.id, query, wb);
  await exportStudentElectiveMatrix(cycle.id, query, wb);
});


/**
 * Helper to construct PostgreSQL text[] array literal safely escaping elements
 */
function toPgTextArraySql(arr, sequelize) {
  if (!Array.isArray(arr) || arr.length === 0) {
    return 'ARRAY[]::text[]';
  }
  return `ARRAY[${arr.map(v => sequelize.escape(String(v))).join(', ')}]::text[]`;
}

/**
 * Returns elective selection configuration attached to the plan cycle.
 */
/**
 * Synchronizes elective selection configuration directly to the relational
 * table app.plan_elective_selection_config so Rust microservice and PostgreSQL
 * queries see published windows and target audience immediately.
 */
async function syncPlanElectiveSelectionConfig(cycleId, config, userId = null, transaction = null) {
  const { PlanCycle } = require('../../../models/planning');
  const sequelize = PlanCycle.sequelize;
  const logger = require('../../../utils/logger');

  const targetBatches = Array.isArray(config.target_batches) ? config.target_batches : [];
  const targetStudents = Array.isArray(config.target_students) ? config.target_students : [];
  const targetTerms = Array.isArray(config.target_terms) ? config.target_terms : [];
  const opensAt = config.opens_at ? new Date(config.opens_at).toISOString() : new Date().toISOString();
  const closesAt = config.closes_at ? new Date(config.closes_at).toISOString() : new Date(Date.now() + 7 * 86400000).toISOString();

  const batchesSql = toPgTextArraySql(targetBatches, sequelize);
  const studentsSql = toPgTextArraySql(targetStudents, sequelize);
  const termsSql = toPgTextArraySql(targetTerms, sequelize);

  // Auto-create table if not exists so operations never abort on unmigrated database
  try {
    await sequelize.query(
      `CREATE TABLE IF NOT EXISTS app.plan_elective_selection_config (
         id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
         planning_cycle_id integer NOT NULL UNIQUE REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
         status text NOT NULL DEFAULT 'DRAFT',
         opens_at timestamptz NOT NULL,
         closes_at timestamptz NOT NULL,
         display_timezone text NOT NULL DEFAULT 'Asia/Kolkata',
         target_mode text NOT NULL DEFAULT 'BATCHES',
         target_batches text[] NOT NULL DEFAULT '{}',
         target_students text[] NOT NULL DEFAULT '{}',
         target_terms text[] NOT NULL DEFAULT '{}',
         credit_range_policies jsonb NOT NULL DEFAULT '{"default":{"minimum_credits":18,"maximum_credits":21},"batches":{},"major_minor":[],"students":{}}'::jsonb,
         policy_by_program_level jsonb NOT NULL DEFAULT '{}'::jsonb,
         maximum_elective_count integer,
         group_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
         published_at timestamptz,
         published_by integer,
         created_by integer,
         updated_by integer,
         row_version integer NOT NULL DEFAULT 1,
         created_at timestamptz NOT NULL DEFAULT now(),
         updated_at timestamptz NOT NULL DEFAULT now()
       );
       CREATE INDEX IF NOT EXISTS ix_plan_elective_selection_config_cycle
         ON app.plan_elective_selection_config (planning_cycle_id, status);`,
      { transaction }
    );
  } catch (tableErr) {
    logger.error({ error: tableErr.message }, 'Unable to ensure plan_elective_selection_config');
    throw new Error(`Unable to prepare elective selection configuration storage: ${tableErr.message}`);
  }

  try {
    await sequelize.query(
      `INSERT INTO app.plan_elective_selection_config (
         planning_cycle_id, status, opens_at, closes_at, display_timezone,
         target_mode, target_batches, target_students, target_terms,
         credit_range_policies, policy_by_program_level, maximum_elective_count, group_rules,
         published_at, published_by, updated_by, row_version, updated_at
       ) VALUES (
         :cycleId, :status, :opensAt, :closesAt, :displayTimezone,
         :targetMode, ${batchesSql}, ${studentsSql}, ${termsSql},
         :creditRangePolicies::jsonb, :policyByProgramLevel::jsonb, :maximumElectiveCount, :groupRules::jsonb,
         :publishedAt, :publishedBy, :userId, 1, now()
       )
       ON CONFLICT (planning_cycle_id) DO UPDATE SET
         status = EXCLUDED.status,
         opens_at = EXCLUDED.opens_at,
         closes_at = EXCLUDED.closes_at,
         display_timezone = EXCLUDED.display_timezone,
         target_mode = EXCLUDED.target_mode,
         target_batches = EXCLUDED.target_batches,
         target_students = EXCLUDED.target_students,
         target_terms = EXCLUDED.target_terms,
         credit_range_policies = EXCLUDED.credit_range_policies,
         policy_by_program_level = EXCLUDED.policy_by_program_level,
         maximum_elective_count = EXCLUDED.maximum_elective_count,
         group_rules = EXCLUDED.group_rules,
         published_at = COALESCE(EXCLUDED.published_at, app.plan_elective_selection_config.published_at),
         published_by = COALESCE(EXCLUDED.published_by, app.plan_elective_selection_config.published_by),
         updated_by = EXCLUDED.updated_by,
         row_version = app.plan_elective_selection_config.row_version + 1,
         updated_at = now()`,
      {
        replacements: {
          cycleId,
          status: config.status || 'DRAFT',
          opensAt,
          closesAt,
          displayTimezone: config.display_timezone || 'Asia/Kolkata',
          targetMode: config.target_mode || 'BATCHES',
          creditRangePolicies: JSON.stringify(
            normalizeCreditRangePolicies(config.credit_range_policies)
          ),
          policyByProgramLevel: JSON.stringify({}),
          maximumElectiveCount: config.maximum_elective_count ?? null,
          groupRules: JSON.stringify(config.group_rules || {}),
          publishedAt: config.published_at ? new Date(config.published_at).toISOString() : null,
          publishedBy: config.published_by || null,
          userId: userId || null,
        },
        transaction,
      }
    );
  } catch (syncErr) {
    logger.error({ error: syncErr.message }, 'Unable to sync elective selection configuration');
    throw new Error(`Unable to save elective selection configuration to PostgreSQL: ${syncErr.message}`);
  }
}

async function getSelectionConfig(cycleId) {
  const { PlanCycle } = require('../../../models/planning');
  const { normalizeBatch, normalizeSemester } = require('../normalizers');
  const sequelize = PlanCycle.sequelize;
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  // 1. Query distinct batches and semester_norm directly from already allocated data (app.plan_allocation)
  let allocBatchTermRows = [];
  let allocTermRows = [];
  try {
    allocBatchTermRows = await sequelize.query(
      `SELECT DISTINCT
         btrim(batch) AS batch,
         btrim(semester_norm) AS semester_norm
       FROM app.plan_allocation
       WHERE cycle_id = :cycleId
         AND status != 'REMOVED'
         AND semester_norm IS NOT NULL
         AND btrim(semester_norm) != ''
       ORDER BY batch, semester_norm`,
      { replacements: { cycleId }, type: QueryTypes.SELECT }
    );

    allocTermRows = await sequelize.query(
      `SELECT DISTINCT
         btrim(semester_norm) AS semester_norm
       FROM app.plan_allocation
       WHERE cycle_id = :cycleId
         AND status != 'REMOVED'
         AND semester_norm IS NOT NULL
         AND btrim(semester_norm) != ''
       ORDER BY semester_norm`,
      { replacements: { cycleId }, type: QueryTypes.SELECT }
    );
  } catch (err) {
    // If query fails, fall back to empty
  }

  const allocatedTerms = allocTermRows.map(r => r.semester_norm).filter(Boolean);

  // Available batches: configured batches plus all batches found in allocation data
  const allocBatches = [...new Set(allocBatchTermRows.map(r => r.batch).filter(Boolean))];
  const configuredBatches = cycle.config?.allocation?.batches || [];
  const availableBatches = Array.from(new Set([...configuredBatches, ...allocBatches]));

  // Build batch -> terms mapping directly from allocated data
  const batchTerms = {};
  for (const b of availableBatches) {
    batchTerms[b] = [];
  }

  function registerAllocTerm(batchVal, semVal) {
    if (!batchVal || !semVal) return;
    const bNorm = normalizeBatch(batchVal);
    const cleanB = String(batchVal).replace(/\s+/g, '').toUpperCase();
    const sNorm = normalizeSemester(semVal).label || semVal;

    for (const b of availableBatches) {
      const matchConfig = b === batchVal ||
        normalizeBatch(b) === bNorm ||
        String(b).replace(/\s+/g, '').toUpperCase() === cleanB;
      if (matchConfig) {
        if (!batchTerms[b]) batchTerms[b] = [];
        if (!batchTerms[b].includes(sNorm)) {
          batchTerms[b].push(sNorm);
        }
      }
    }
    // Also store under normalized keys
    if (!batchTerms[batchVal]) batchTerms[batchVal] = [];
    if (!batchTerms[batchVal].includes(sNorm)) batchTerms[batchVal].push(sNorm);
    if (!batchTerms[bNorm]) batchTerms[bNorm] = [];
    if (!batchTerms[bNorm].includes(sNorm)) batchTerms[bNorm].push(sNorm);
    if (!batchTerms[cleanB]) batchTerms[cleanB] = [];
    if (!batchTerms[cleanB].includes(sNorm)) batchTerms[cleanB].push(sNorm);
  }

  for (const row of allocBatchTermRows) {
    registerAllocTerm(row.batch, row.semester_norm);
  }

  for (const b of Object.keys(batchTerms)) {
    batchTerms[b].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  const activeTermSet = new Set();
  for (const b of availableBatches) {
    (batchTerms[b] || []).forEach(t => activeTermSet.add(t));
  }
  allocatedTerms.forEach(t => activeTermSet.add(t));
  const availableTerms = Array.from(activeTermSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  // Check both app.plan_elective_selection_config and cycle.config.elective_selection safely
  let dbConfig = null;
  try {
    const [dbConfigRows] = await sequelize.query(
      `SELECT * FROM app.plan_elective_selection_config WHERE planning_cycle_id = :cycleId LIMIT 1`,
      { replacements: { cycleId }, type: QueryTypes.SELECT }
    );
    dbConfig = dbConfigRows || null;
  } catch (err) {
    // If relation app.plan_elective_selection_config does not exist yet, seamlessly use cycle.config
  }
  const jsonConfig = { ...(cycle.config?.elective_selection || {}) };
  delete jsonConfig.policy_by_program_level;

  const isConfigSaved = !!(dbConfig || jsonConfig.updated_at || jsonConfig.published_at);

  const existingConfig = {
    ...jsonConfig,
    ...(dbConfig ? {
      status: dbConfig.status || jsonConfig.status,
      opens_at: dbConfig.opens_at ? new Date(dbConfig.opens_at).toISOString() : jsonConfig.opens_at,
      closes_at: dbConfig.closes_at ? new Date(dbConfig.closes_at).toISOString() : jsonConfig.closes_at,
      display_timezone: dbConfig.display_timezone || jsonConfig.display_timezone,
      target_mode: dbConfig.target_mode || jsonConfig.target_mode,
      target_batches: dbConfig.target_batches || jsonConfig.target_batches,
      target_students: dbConfig.target_students || jsonConfig.target_students,
      target_terms: dbConfig.target_terms || jsonConfig.target_terms,
      credit_range_policies: dbConfig.credit_range_policies || jsonConfig.credit_range_policies,
      maximum_elective_count: dbConfig.maximum_elective_count ?? jsonConfig.maximum_elective_count,
      group_rules: dbConfig.group_rules || jsonConfig.group_rules,
      published_at: dbConfig.published_at ? new Date(dbConfig.published_at).toISOString() : jsonConfig.published_at,
      published_by: dbConfig.published_by || jsonConfig.published_by,
      updated_at: dbConfig.updated_at ? new Date(dbConfig.updated_at).toISOString() : jsonConfig.updated_at,
      updated_by: dbConfig.updated_by || jsonConfig.updated_by,
    } : {}),
  };

  const resolvedBatches = (existingConfig.target_batches && existingConfig.target_batches.length > 0)
    ? existingConfig.target_batches
    : availableBatches;

  // Determine terms aligned with resolvedBatches
  const alignedTermsSet = new Set();
  resolvedBatches.forEach(b => {
    (batchTerms[b] || []).forEach(t => alignedTermsSet.add(t));
    const bNorm = normalizeBatch(b);
    (batchTerms[bNorm] || []).forEach(t => alignedTermsSet.add(t));
  });
  const defaultAlignedTerms = availableTerms.filter(t => alignedTermsSet.has(t));

  const resolvedTerms = (existingConfig.target_terms && existingConfig.target_terms.length > 0)
    ? existingConfig.target_terms.filter(t => activeTermSet.has(t))
    : (defaultAlignedTerms.length > 0 ? defaultAlignedTerms : availableTerms);

  const defaultConfig = {
    status: 'DRAFT',
    opens_at: new Date().toISOString(),
    closes_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    display_timezone: 'Asia/Kolkata',
    target_mode: 'BATCHES',
    target_batches: availableBatches,
    target_students: [],
    target_terms: resolvedTerms,
    credit_range_policies: {
      default: { ...DEFAULT_CREDIT_RANGE },
      batches: {},
      major_minor: [],
      students: {},
    },
    maximum_elective_count: null,
    group_rules: {},
    published_at: null,
    published_by: null,
  };

  return {
    cycleId,
    academicYear: cycle.academic_year,
    annexureAcademicYear: cycle.annexure_academic_year,
    cycleStatus: cycle.status,
    availableBatches,
    availableTerms,
    batchTerms,
    config: {
      ...defaultConfig,
      ...existingConfig,
      credit_range_policies: normalizeCreditRangePolicies(
        existingConfig.credit_range_policies || defaultConfig.credit_range_policies
      ),
      target_batches: resolvedBatches,
      target_terms: resolvedTerms,
      isSaved: isConfigSaved,
    },
  };
}

async function getCreditScopes(cycleId, { kind, search = '' } = {}) {
  const { PlanCycle, PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  if (kind === 'MAJOR_MINOR') {
    return sequelize.query(
      `WITH allocated_students AS (
         SELECT DISTINCT btrim(student_id) AS student_id
         FROM app.plan_allocation
         WHERE cycle_id = :cycleId AND status <> 'REMOVED'
       )
       SELECT student.major, student.minor, COUNT(DISTINCT student.student_id)::integer AS student_count
       FROM app.studentsmajorminor student
       JOIN allocated_students allocated
         ON btrim(student.student_id) = allocated.student_id
       WHERE upper(btrim(COALESCE(student.major, ''))) NOT IN ('', 'UNDECLARED', 'UNDECLARED MAJOR', 'OPEN', 'N/A', 'NONE', 'NULL', '-')
         AND upper(btrim(COALESCE(student.minor, ''))) NOT IN ('', 'UNDECLARED', 'UNDECLARED MINOR', 'OPEN', 'N/A', 'NONE', 'NULL', '-')
       GROUP BY student.major, student.minor
       ORDER BY student.major, student.minor
       LIMIT 500`,
      { replacements: { cycleId }, type: QueryTypes.SELECT }
    );
  }

  if (kind !== 'STUDENT') {
    const error = new Error('Credit scope kind must be MAJOR_MINOR or STUDENT.');
    error.status = 400;
    throw error;
  }

  const query = String(search).trim();
  if (query.length < 2) return [];

  return sequelize.query(
    `WITH allocated_students AS (
       SELECT DISTINCT btrim(student_id) AS student_id
       FROM app.plan_allocation
       WHERE cycle_id = :cycleId AND status <> 'REMOVED'
     )
     SELECT student.student_id, student.student_name, student.batch, student.major, student.minor
     FROM app.studentsmajorminor student
     JOIN allocated_students allocated
       ON btrim(student.student_id) = allocated.student_id
     WHERE student.student_id ILIKE :search
        OR student.student_name ILIKE :search
     ORDER BY student.student_name, student.student_id
     LIMIT 30`,
    { replacements: { cycleId, search: `%${query}%` }, type: QueryTypes.SELECT }
  );
}

/**
 * Updates elective selection configuration.
 */
async function saveSelectionConfig(cycleId, body, user = null) {
  const { PlanCycle } = require('../../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const [storedConfig] = await PlanCycle.sequelize.query(
    `SELECT status, opens_at, closes_at, display_timezone, target_mode,
            target_batches, target_students, target_terms, credit_range_policies,
            maximum_elective_count, group_rules, published_at, published_by, updated_at, updated_by
     FROM app.plan_elective_selection_config
     WHERE planning_cycle_id = :cycleId
     LIMIT 1`,
    { replacements: { cycleId }, type: QueryTypes.SELECT }
  );
  const existing = {
    ...(cycle.config?.elective_selection || {}),
    ...(storedConfig ? {
      status: storedConfig.status,
      opens_at: storedConfig.opens_at ? new Date(storedConfig.opens_at).toISOString() : undefined,
      closes_at: storedConfig.closes_at ? new Date(storedConfig.closes_at).toISOString() : undefined,
      display_timezone: storedConfig.display_timezone,
      target_mode: storedConfig.target_mode,
      target_batches: storedConfig.target_batches,
      target_students: storedConfig.target_students,
      target_terms: storedConfig.target_terms,
      credit_range_policies: storedConfig.credit_range_policies,
      maximum_elective_count: storedConfig.maximum_elective_count,
      group_rules: storedConfig.group_rules,
      published_at: storedConfig.published_at ? new Date(storedConfig.published_at).toISOString() : null,
      published_by: storedConfig.published_by,
      updated_at: storedConfig.updated_at ? new Date(storedConfig.updated_at).toISOString() : undefined,
      updated_by: storedConfig.updated_by,
    } : {}),
  };
  const currentStatus = existing.status || 'DRAFT';

  // Validation
  const scopeBatches = cycle.config?.allocation?.batches || [];
  if (body.target_batches && Array.isArray(body.target_batches)) {
    for (const b of body.target_batches) {
      if (!scopeBatches.includes(b)) {
        const error = new Error(`Batch "${b}" is not in the scope of this planning cycle`);
        error.status = 400;
        throw error;
      }
    }
  }

  if (body.opens_at && body.closes_at) {
    const openTime = new Date(body.opens_at).getTime();
    const closeTime = new Date(body.closes_at).getTime();
    if (closeTime <= openTime) {
      const error = new Error('Closing time must be after opening time');
      error.status = 400;
      throw error;
    }
  }

  const { PlanAllocation } = require('../../../models/planning');
  const targetBatches = body.target_batches !== undefined ? body.target_batches : (existing.target_batches || scopeBatches);
  let creditRangePolicies = existing.credit_range_policies || {
    default: { ...DEFAULT_CREDIT_RANGE },
    batches: {},
    major_minor: [],
    students: {},
  };
  if (body.credit_range_policies !== undefined) {
    try {
      creditRangePolicies = validateCreditRangePolicies(body.credit_range_policies, scopeBatches);
    } catch (validationError) {
      validationError.status = 400;
      throw validationError;
    }
    const policyStudentIds = Object.keys(creditRangePolicies.students);
    if (policyStudentIds.length > 0) {
      const { PlanAllocation } = require('../../../models/planning');
      const allocatedStudents = await PlanAllocation.sequelize.query(
        `SELECT DISTINCT upper(btrim(student.student_id)) AS student_id
         FROM app.studentsmajorminor student
         JOIN app.plan_allocation allocation
           ON btrim(allocation.student_id) = btrim(student.student_id)
          AND allocation.cycle_id = :cycleId
          AND allocation.status <> 'REMOVED'
         WHERE upper(btrim(student.student_id)) IN (:studentIds)`,
        {
          replacements: {
            cycleId,
            studentIds: policyStudentIds.map(studentId => studentId.toUpperCase()),
          },
          type: QueryTypes.SELECT,
        }
      );
      const knownStudentIds = new Set(allocatedStudents.map(row => row.student_id));
      const unknownStudent = policyStudentIds.find(
        studentId => !knownStudentIds.has(studentId.toUpperCase())
      );
      if (unknownStudent) {
        const error = new Error(`Student "${unknownStudent}" does not have an allocation in this planning cycle.`);
        error.status = 400;
        throw error;
      }
    }
    if (creditRangePolicies.major_minor.length > 0) {
      const availablePairs = await getCreditScopes(cycleId, { kind: 'MAJOR_MINOR' });
      const availablePairKeys = new Set(availablePairs.map(pair =>
        `${normalizeDeclaredArea(pair.major)}\u0000${normalizeDeclaredArea(pair.minor)}`
      ));
      const unknownPair = creditRangePolicies.major_minor.find(rule =>
        !availablePairKeys.has(
          `${normalizeDeclaredArea(rule.major)}\u0000${normalizeDeclaredArea(rule.minor)}`
        )
      );
      if (unknownPair) {
        const error = new Error(
          `Major "${unknownPair.major}" + Minor "${unknownPair.minor}" is not a declared combination in this planning cycle.`
        );
        error.status = 400;
        throw error;
      }
    }
  }

  // If target_terms is empty or omitted, calculate aligned terms for targetBatches
  let targetTerms = body.target_terms;
  if (!targetTerms || !Array.isArray(targetTerms) || targetTerms.length === 0) {
    const configRes = await getSelectionConfig(cycleId);
    const bTerms = configRes.batchTerms || {};
    const set = new Set();
    targetBatches.forEach(b => {
      (bTerms[b] || []).forEach(t => set.add(t));
    });
    targetTerms = Array.from(set);
    if (targetTerms.length === 0 && configRes.availableTerms?.length > 0) {
      targetTerms = configRes.availableTerms;
    }
  }

  const updatedConfig = {
    ...existing,
    status: currentStatus,
    opens_at: body.opens_at || existing.opens_at || new Date().toISOString(),
    closes_at: body.closes_at || existing.closes_at || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    display_timezone: body.display_timezone || 'Asia/Kolkata',
    target_mode: body.target_mode || existing.target_mode || 'BATCHES',
    target_batches: targetBatches,
    target_students: body.target_students !== undefined ? body.target_students : (existing.target_students || []),
    target_terms: targetTerms,
    credit_range_policies: creditRangePolicies,
    policy_by_program_level: {},
    maximum_elective_count: body.maximum_elective_count !== undefined ? body.maximum_elective_count : existing.maximum_elective_count,
    group_rules: body.group_rules || existing.group_rules || {},
    updated_at: new Date().toISOString(),
    updated_by: getUserId(user),
    isSaved: true,
  };

  const newCycleConfig = {
    ...(cycle.config || {}),
    elective_selection: updatedConfig,
  };

  await PlanCycle.sequelize.transaction(async transaction => {
    await cycle.update({ config: newCycleConfig }, { transaction });
    await syncPlanElectiveSelectionConfig(cycleId, updatedConfig, getUserId(user), transaction);
  });
  return updatedConfig;
}

/**
 * Returns preflight preview metrics before publishing.
 */
async function getSelectionPreview(cycleId) {
  const { PlanCycle, PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const config = cycle.config?.elective_selection || {};
  const targetBatches = config.target_batches || cycle.config?.allocation?.batches || [];
  const targetStudents = config.target_students || [];
  const targetMode = config.target_mode || 'BATCHES';

  let studentScopeClause = '';
  const replacements = { cycleId };

  if (targetMode === 'STUDENTS' && targetStudents.length > 0) {
    studentScopeClause = 'AND a.student_id IN (:targetStudents)';
    replacements.targetStudents = targetStudents;
  } else if (targetBatches.length > 0) {
    studentScopeClause = 'AND a.batch IN (:targetBatches)';
    replacements.targetBatches = targetBatches;
  }

  // Auto-seed any unreviewed curriculum electives as ACTIVE by default
  await sequelize.query(
    `INSERT INTO app.plan_course_decision
       (cycle_id, batch, semester_norm, course_code, decision, reason_code, reason, decided_at)
     SELECT DISTINCT a.cycle_id, a.batch, a.semester_norm, a.course_code,
            'ACTIVE', 'CURRICULUM', 'Auto-approved curriculum elective', now()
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

  // Auto-resolve any open MISSING_COURSE_DECISION resolution queue items
  await sequelize.query(
    `UPDATE app.elective_portal_course_resolution r
     SET status = 'RESOLVED', resolved_at = now(),
         resolution_note = 'Auto-resolved: curriculum elective is active'
     WHERE r.planning_cycle_id = :cycleId
       AND r.status = 'OPEN'
       AND EXISTS (
         SELECT 1 FROM app.plan_course_decision d
         WHERE d.cycle_id = r.planning_cycle_id
           AND d.batch = r.batch
           AND d.semester_norm = r.semester_norm
           AND upper(btrim(d.course_code)) = upper(btrim(r.course_code))
           AND d.decision = 'ACTIVE'
       )`,
    { replacements: { cycleId }, type: QueryTypes.UPDATE }
  );

  const [stats] = await sequelize.query(`
    SELECT
      COUNT(DISTINCT a.student_id) AS total_students_targeted,
      COUNT(DISTINCT CASE WHEN a.status = 'ELIGIBLE' THEN a.student_id END) AS students_with_eligible_options,
      COUNT(DISTINCT CASE WHEN a.status = 'SELECTED' THEN a.student_id END) AS students_selected,
      COUNT(DISTINCT a.course_code) AS total_elective_courses,
      COUNT(DISTINCT CASE WHEN COALESCE(dcd.decision, 'ACTIVE') = 'ACTIVE' THEN a.course_code END) AS active_courses,
      COUNT(DISTINCT CASE WHEN dcd.decision = 'DROPPED' THEN a.course_code END) AS dropped_courses,
      0 AS missing_decision_courses
    FROM app.plan_allocation a
    LEFT JOIN app.plan_course_decision dcd
      ON dcd.cycle_id = a.cycle_id
     AND dcd.batch = a.batch
     AND dcd.semester_norm = a.semester_norm
     AND upper(btrim(dcd.course_code)) = upper(btrim(a.course_code))
    WHERE a.cycle_id = :cycleId
      AND a.alloc_class = 'ELECTIVE'
      AND a.status != 'REMOVED'
      ${studentScopeClause}
  `, { replacements, type: QueryTypes.SELECT });

  return {
    totalStudentsTargeted: Number(stats?.total_students_targeted) || 0,
    studentsWithEligibleOptions: Number(stats?.students_with_eligible_options) || 0,
    studentsSelected: Number(stats?.students_selected) || 0,
    totalElectiveCourses: Number(stats?.total_elective_courses) || 0,
    activeCourses: Number(stats?.active_courses) || 0,
    droppedCourses: Number(stats?.dropped_courses) || 0,
    missingDecisionCourses: 0,
    readyToPublish: Number(stats?.total_students_targeted) > 0,
  };
}

/**
 * Approves all unreviewed elective courses as ACTIVE for a cycle.
 * Courses explicitly marked DROPPED are preserved and never overridden.
 */
async function approveAllElectives(cycleId, user = null) {
  const { PlanCycle } = require('../../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const userId = getUserId(user);

  await PlanCycle.sequelize.query(
    `INSERT INTO app.plan_course_decision
       (cycle_id, batch, semester_norm, course_code, decision, reason_code, reason, decided_by, decided_at)
     SELECT DISTINCT a.cycle_id, a.batch, a.semester_norm, a.course_code,
            'ACTIVE', 'CURRICULUM', 'Bulk approved from curriculum', :userId, now()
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
    { replacements: { cycleId, userId } }
  );

  // Auto-resolve any open MISSING_COURSE_DECISION resolution queue items
  await PlanCycle.sequelize.query(
    `UPDATE app.elective_portal_course_resolution r
     SET status = 'RESOLVED', resolved_at = now(), resolved_by = :userId,
         resolution_note = 'Resolved via Bulk Approve All Electives'
     WHERE r.planning_cycle_id = :cycleId
       AND r.status = 'OPEN'
       AND EXISTS (
         SELECT 1 FROM app.plan_course_decision d
         WHERE d.cycle_id = r.planning_cycle_id
           AND d.batch = r.batch
           AND d.semester_norm = r.semester_norm
           AND upper(btrim(d.course_code)) = upper(btrim(r.course_code))
           AND d.decision = 'ACTIVE'
       )`,
    { replacements: { cycleId, userId } }
  );

  return { message: 'All unreviewed curriculum electives have been approved as ACTIVE.' };
}

/**
 * Explicitly publishes the selection window after validation.
 */
async function publishSelectionWindow(cycleId, user = null) {
  const { PlanCycle } = require('../../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }

  const preview = await getSelectionPreview(cycleId);
  if (preview.totalStudentsTargeted === 0) {
    const error = new Error('No students targeted in this selection window');
    error.status = 400;
    throw error;
  }
  const existing = cycle.config?.elective_selection || {};
  const now = new Date();
  const openTime = new Date(existing.opens_at || now);
  const closeTime = new Date(existing.closes_at || (now.getTime() + 7 * 86400000));

  let newStatus = 'PUBLISHED';
  if (now >= openTime && now < closeTime) {
    newStatus = 'OPEN';
  }

  const { PlanAllocation } = require('../../../models/planning');
  let targetTerms = existing.target_terms;
  if (!targetTerms || !Array.isArray(targetTerms) || targetTerms.length === 0) {
    const targetBatches = existing.target_batches || cycle.config?.allocation?.batches || [];
    const configRes = await getSelectionConfig(cycleId);
    const bTerms = configRes.batchTerms || {};
    const set = new Set();
    targetBatches.forEach(b => {
      (bTerms[b] || []).forEach(t => set.add(t));
    });
    targetTerms = Array.from(set);
    if (targetTerms.length === 0 && configRes.availableTerms?.length > 0) {
      targetTerms = configRes.availableTerms;
    }
  }

  const updatedConfig = {
    ...existing,
    status: newStatus,
    target_terms: targetTerms,
    published_at: now.toISOString(),
    published_by: getUserId(user),
    updated_at: now.toISOString(),
    isSaved: true,
  };

  const newCycleConfig = {
    ...(cycle.config || {}),
    elective_selection: updatedConfig,
  };
  const userId = getUserId(user);
  await PlanCycle.sequelize.transaction(async transaction => {
    // 1. Auto-seed unreviewed curriculum electives as ACTIVE (never overwrites DROPPED)
    await PlanCycle.sequelize.query(
      `INSERT INTO app.plan_course_decision
         (cycle_id, batch, semester_norm, course_code, decision, reason_code, reason, decided_by, decided_at)
       SELECT DISTINCT a.cycle_id, a.batch, a.semester_norm, a.course_code,
              'ACTIVE', 'CURRICULUM', 'Auto-approved from curriculum on publish', :userId, now()
       FROM app.plan_allocation a
       LEFT JOIN app.plan_course_decision d
         ON d.cycle_id = a.cycle_id
        AND d.batch = a.batch
        AND d.semester_norm = a.semester_norm
        AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
       WHERE a.cycle_id = :cycleId
         AND a.alloc_class = 'ELECTIVE'
         AND a.status = 'ELIGIBLE'
         AND d.id IS NULL
       ON CONFLICT (cycle_id, batch, semester_norm, course_code)
       DO NOTHING`,
      { replacements: { cycleId, userId }, transaction }
    );

    // 2. Auto-resolve any open resolution items for active courses
    await PlanCycle.sequelize.query(
      `UPDATE app.elective_portal_course_resolution r
       SET status = 'RESOLVED', resolved_at = now(), resolved_by = :userId,
           resolution_note = 'Auto-resolved upon publishing active selection window'
       WHERE r.planning_cycle_id = :cycleId
         AND r.status = 'OPEN'
         AND EXISTS (
           SELECT 1 FROM app.plan_course_decision d
           WHERE d.cycle_id = r.planning_cycle_id
             AND d.batch = r.batch
             AND d.semester_norm = r.semester_norm
             AND upper(btrim(d.course_code)) = upper(btrim(r.course_code))
             AND d.decision = 'ACTIVE'
         )`,
      { replacements: { cycleId, userId }, transaction }
    );

    // 3. Record any remaining unresolved courses if any exist
    await PlanCycle.sequelize.query(
      `INSERT INTO app.elective_portal_course_resolution
         (id, planning_cycle_id, batch, semester_norm, course_code, issue_code)
       SELECT gen_random_uuid(), sub.cycle_id, sub.batch, sub.semester_norm,
              sub.course_code, 'MISSING_COURSE_DECISION'
       FROM (
         SELECT DISTINCT a.cycle_id, a.batch, a.semester_norm, a.course_code
         FROM app.plan_allocation a
         LEFT JOIN app.plan_course_decision d
           ON d.cycle_id = a.cycle_id
          AND d.batch = a.batch
          AND d.semester_norm = a.semester_norm
          AND upper(btrim(d.course_code)) = upper(btrim(a.course_code))
         WHERE a.cycle_id = :cycleId
           AND a.alloc_class = 'ELECTIVE'
           AND a.status = 'ELIGIBLE'
           AND d.id IS NULL
       ) sub
       ON CONFLICT (planning_cycle_id, batch, semester_norm, course_code, issue_code)
       DO UPDATE SET last_seen_at = now(),
         status = CASE
           WHEN app.elective_portal_course_resolution.status = 'RESOLVED' THEN 'OPEN'
           ELSE app.elective_portal_course_resolution.status
         END`,
      { replacements: { cycleId }, transaction }
    );
    await cycle.update({ config: newCycleConfig }, { transaction });
    await syncPlanElectiveSelectionConfig(cycleId, updatedConfig, userId, transaction);
  });
  return updatedConfig;
}

/**
 * Pauses the selection window.
 */
async function pauseSelectionWindow(cycleId, user = null) {
  const { PlanCycle } = require('../../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }
  const existing = cycle.config?.elective_selection || {};
  existing.status = 'PAUSED';
  existing.updated_at = new Date().toISOString();
  existing.updated_by = getUserId(user);

  await cycle.update({ config: { ...(cycle.config || {}), elective_selection: existing } });
  await syncPlanElectiveSelectionConfig(cycleId, existing, getUserId(user));
  return existing;
}

/**
 * Resumes the selection window.
 */
async function resumeSelectionWindow(cycleId, user = null) {
  const { PlanCycle } = require('../../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }
  const existing = cycle.config?.elective_selection || {};
  const now = new Date();
  const openTime = new Date(existing.opens_at || now);
  const closeTime = new Date(existing.closes_at || (now.getTime() + 7 * 86400000));

  existing.status = (now >= openTime && now < closeTime) ? 'OPEN' : 'PUBLISHED';
  existing.updated_at = now.toISOString();
  existing.updated_by = getUserId(user);

  await cycle.update({ config: { ...(cycle.config || {}), elective_selection: existing } });
  await syncPlanElectiveSelectionConfig(cycleId, existing, getUserId(user));
  return existing;
}

/**
 * Closes the selection window.
 */
async function closeSelectionWindow(cycleId, user = null) {
  const { PlanCycle } = require('../../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    throw error;
  }
  const existing = cycle.config?.elective_selection || {};
  existing.status = 'CLOSED';
  existing.updated_at = new Date().toISOString();
  existing.updated_by = getUserId(user);

  await cycle.update({ config: { ...(cycle.config || {}), elective_selection: existing } });
  await syncPlanElectiveSelectionConfig(cycleId, existing, getUserId(user));
  return existing;
}

module.exports = {
  getSelectionConfig,
  getCreditScopes,
  saveSelectionConfig,
  getSelectionPreview,
  approveAllElectives,
  publishSelectionWindow,
  pauseSelectionWindow,
  resumeSelectionWindow,
  closeSelectionWindow,

  getCourses,
  getStudentElectives,
  forceAllocate,
  unforce,
  release,
  getCreditShortfall,
  getNeedsReselect,
  dropLowEnrolment,
  exportElectiveCourses,
  exportSelections,
  exportForced,
  exportNeedsReselect,
  exportCreditShortfall,
  exportStudentElectiveMatrix,
};
