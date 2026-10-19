// server/service/planning/guide/readiness.js
'use strict';

const { QueryTypes } = require('sequelize');
const sequelize = require('../../../config/connection');
const { PlanCycle, PlanOffering, PlanSection, PlanSubmission } = require('../../../models/planning');
const Department = require('../../../models/Department');
const { evaluateReadiness } = require('./readinessRules');
const { hasRecentExport } = require('../reports/exportStore');
const { getCycleAcademicYear } = require('../planningConfig');

/**
 * Gathers data and calculates planning readiness for a cycle.
 *
 * @param {number} cycleId
 * @param {object} options
 * @param {object} options.user
 * @param {object} options.scope - resolved scope from attachScope
 * @returns {Promise<object>} readiness payload
 */
async function getReadiness(cycleId, { user, scope = {} } = {}) {
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error(`Cycle ${cycleId} not found`);
    err.code = 'CYCLE_NOT_FOUND';
    err.status = 404;
    throw err;
  }

  const ay = getCycleAcademicYear(cycle);
  const isAdmin = Boolean(scope.is_admin || user?.role === 'admin');

  // Run cheap queries in parallel
  const [
    ledgerStatsRows,
    offeringStatsRows,
    submissionRows,
    departmentRows,
  ] = await Promise.all([
    // 1. Ledger stats (supports v2 plan_allocation and v1 annexurestudentcourses)
    (cycle.workflow_version === 2
      ? sequelize.query(
          `SELECT 
             COUNT(*) AS total_rows,
             COUNT(*) FILTER (WHERE source_type IS NOT NULL) AS with_source_type,
             COUNT(*) FILTER (WHERE source_type IS NULL) AS null_source_type
           FROM app.plan_allocation
           WHERE cycle_id = :cycleId`,
          { replacements: { cycleId }, type: QueryTypes.SELECT }
        )
      : sequelize.query(
          `SELECT 
             COUNT(*) AS total_rows,
             COUNT(*) FILTER (WHERE source_type IS NOT NULL) AS with_source_type,
             COUNT(*) FILTER (WHERE source_type IS NULL) AS null_source_type
           FROM app.annexurestudentcourses
           WHERE academic_year = :ay`,
          { replacements: { ay }, type: QueryTypes.SELECT }
        )
    ).catch(() => [{ total_rows: 0, with_source_type: 0, null_source_type: 0 }]),

    // 2. Offering & Section stats
    sequelize.query(
      `SELECT
         COUNT(*) FILTER (WHERE o.source = 'DEMAND' AND o.status = 'ACTIVE') AS demand_count,
         COUNT(*) FILTER (WHERE o.status = 'ACTIVE') AS total_count,
         COUNT(*) FILTER (
           WHERE o.status = 'ACTIVE' 
             AND o.demand_count > 0 
             AND NOT EXISTS (
               SELECT 1 FROM app.plan_section s 
               WHERE s.offering_id = o.id AND s.status = 'ACTIVE'
             )
         ) AS missing_sections_count,
         COUNT(*) FILTER (WHERE o.status = 'ACTIVE' AND o.needs_resection = true) AS needs_resection_count,
         COUNT(*) FILTER (WHERE o.status = 'ACTIVE' AND (o.owner_unresolved = true OR o.department_id IS NULL)) AS owner_unresolved_count
       FROM app.plan_offering o
       WHERE o.cycle_id = :cycleId`,
      { replacements: { cycleId }, type: QueryTypes.SELECT }
    ).catch(() => [{ demand_count: 0, total_count: 0, missing_sections_count: 0, needs_resection_count: 0, owner_unresolved_count: 0 }]),

    // 3. Submissions
    PlanSubmission.findAll({
      where: { cycle_id: cycleId },
      attributes: ['id', 'department_id', 'status', 'completeness'],
      raw: true,
    }).catch(() => []),

    // 4. Department names map
    Department.findAll({
      attributes: ['id', 'description', 'school_id'],
      raw: true,
    }).catch(() => []),
  ]);

  // Parse Ledger stats
  const lStats = ledgerStatsRows[0] || {};
  const totalLedgerRows = parseInt(lStats.total_rows || '0', 10);
  const withSourceType = parseInt(lStats.with_source_type || '0', 10);
  const nullSourceType = parseInt(lStats.null_source_type || '0', 10);
  const withSourcePct = totalLedgerRows > 0 ? Math.round((withSourceType / totalLedgerRows) * 100) : 0;

  // Parse Offering stats
  const oStats = offeringStatsRows[0] || {};
  const demandCount = parseInt(oStats.demand_count || '0', 10);
  const totalOfferings = parseInt(oStats.total_count || '0', 10);
  const missingSectionsCount = parseInt(oStats.missing_sections_count || '0', 10);
  const needsResectionCount = parseInt(oStats.needs_resection_count || '0', 10);
  const ownerUnresolvedCount = parseInt(oStats.owner_unresolved_count || '0', 10);

  // Parse Submissions
  const deptMap = new Map();
  for (const d of departmentRows) {
    deptMap.set(Number(d.id), d);
  }

  const totalSubmissions = submissionRows.length;
  let submittedCount = 0;
  let approvedCount = 0;
  let openCount = 0;

  const hodDeptList = [];
  for (const sub of submissionRows) {
    const st = sub.status || 'OPEN';
    if (st === 'SUBMITTED') submittedCount++;
    else if (st === 'APPROVED') approvedCount++;
    else openCount++;

    const dept = deptMap.get(Number(sub.department_id));
    const deptDesc = dept ? dept.description : `Department ${sub.department_id}`;
    const pct = sub.completeness?.pct !== undefined
      ? Number(sub.completeness.pct)
      : (st === 'APPROVED' ? 100 : (st === 'SUBMITTED' ? 100 : 0));

    hodDeptList.push({
      department_id: Number(sub.department_id),
      department: deptDesc,
      status: st,
      pct,
      school_id: dept?.school_id ? Number(dept.school_id) : null,
    });
  }

  // Filter HOD / Dean role info according to caller scope
  let filteredHodDepts = hodDeptList;
  let deanAwaiting = submissionRows.filter((s) => s.status === 'SUBMITTED').length;

  if (!isAdmin) {
    const userDeptIds = new Set((scope.departments || []).map((d) => Number(d.id)));
    const userSchoolIds = new Set((scope.schools || []).map((s) => Number(s.id)));

    filteredHodDepts = hodDeptList.filter((d) => userDeptIds.has(d.department_id));

    // Dean awaiting in dean's schools
    deanAwaiting = hodDeptList.filter(
      (d) => d.status === 'SUBMITTED' && d.school_id && userSchoolIds.has(d.school_id)
    ).length;
  }

  // Check export
  const hasExport = hasRecentExport(cycleId);

  // Evaluate readiness with pure rules
  const evaluation = evaluateReadiness({
    cycle: cycle.toJSON ? cycle.toJSON() : cycle,
    ledger: {
      total_rows: totalLedgerRows,
      null_source_type: nullSourceType,
      with_source_type_pct: withSourcePct,
    },
    offerings: {
      demand_count: demandCount,
      total_count: totalOfferings,
      missing_sections_count: missingSectionsCount,
      needs_resection_count: needsResectionCount,
      owner_unresolved_count: ownerUnresolvedCount,
    },
    submissions: {
      total: totalSubmissions,
      submitted: submittedCount,
      approved: approvedCount,
      open: openCount,
    },
    hasExport,
    scope,
  });

  return {
    cycle: {
      id: cycle.id,
      academic_year: cycle.academic_year,
      annexure_academic_year: cycle.annexure_academic_year,
      status: cycle.status,
      is_baseline: Boolean(cycle.is_baseline),
      created_at: cycle.created_at,
      default_capacity: cycle.default_capacity,
      prior_cycle_id: cycle.prior_cycle_id,
      workload_credits_per_faculty: cycle.workload_credits_per_faculty,
      sectioning_strategy: cycle.sectioning_strategy,
    },
    next_step_key: evaluation.next_step_key,
    steps: evaluation.steps,
    roles: {
      HOD: {
        departments: filteredHodDepts.map((d) => ({
          department_id: d.department_id,
          department: d.department,
          status: d.status,
          pct: d.pct,
        })),
      },
      DEAN: {
        awaiting: deanAwaiting,
      },
    },
  };
}

module.exports = {
  getReadiness,
};
