// server/service/planning/cycleValidator.js
'use strict';

const sequelize = require('../../config/connection');
const { QueryTypes } = require('sequelize');
const { PlanCycle } = require('../../models/planning');

/**
 * Validates a planning cycle against catalogue rules V001..V012 directly via PostgreSQL.
 * Used when the Rust microservice is running in stateless compute mode without direct DB access.
 *
 * @param {number} cycleId
 * @param {object} [options]
 * @param {number} [options.department_id]
 * @param {string[]} [options.rules]
 * @returns {Promise<object>} ValidateResp envelope
 */
async function validateCycle(cycleId, { department_id = null, rules = null } = {}) {
  const numericCycleId = parseInt(cycleId, 10);
  const cycle = await PlanCycle.findByPk(numericCycleId);
  if (!cycle) {
    const err = new Error(`Plan cycle ${numericCycleId} not found`);
    err.status = 404;
    err.code = 'CYCLE_NOT_FOUND';
    throw err;
  }

  const allowTbd = cycle.config?.allow_tbd_on_submit ?? true;
  const v006Severity = allowTbd ? 'WARN' : 'ERROR';

  const ruleFilter = Array.isArray(rules) && rules.length > 0 ? new Set(rules) : null;
  const shouldRun = (code) => (!ruleFilter || ruleFilter.has(code));

  const findings = [];
  const maxFindings = 5000;
  let truncated = false;

  const pushFinding = (f) => {
    if (findings.length < maxFindings) {
      findings.push(f);
    } else {
      truncated = true;
    }
  };

  const replacements = {
    cycleId: numericCycleId,
    deptId: department_id ? parseInt(department_id, 10) : null,
  };

  // ── V001: Active offerings with demand > 0 and no active section ──
  if (shouldRun('V001') && !truncated) {
    const rows = await sequelize.query(`
      SELECT o.id as offering_id, o.course_code, o.batch, o.demand_count
      FROM app.plan_offering o
      WHERE o.cycle_id = :cycleId AND o.status = 'ACTIVE' AND o.demand_count > 0
        AND (:deptId IS NULL OR o.department_id = :deptId)
        AND NOT EXISTS (
          SELECT 1 FROM app.plan_section s
          WHERE s.offering_id = o.id AND s.status = 'ACTIVE'
        )
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      pushFinding({
        rule: 'V001',
        severity: 'ERROR',
        offering_id: r.offering_id,
        section_pk: null,
        message: `Offering ${r.course_code} (${r.batch}) has demand ${r.demand_count} but no active sections`,
        hint: 'Run sectioning engine or add manual section',
      });
    }
  }

  // ── V002: SUM(section.capacity) < demand_count ──
  if (shouldRun('V002') && !truncated) {
    const rows = await sequelize.query(`
      SELECT o.id as offering_id, o.course_code, o.batch, o.demand_count,
             COALESCE(SUM(s.capacity), 0)::int as total_cap
      FROM app.plan_offering o
      LEFT JOIN app.plan_section s ON s.offering_id = o.id AND s.status = 'ACTIVE'
      WHERE o.cycle_id = :cycleId AND o.status = 'ACTIVE' AND o.demand_count > 0
        AND (:deptId IS NULL OR o.department_id = :deptId)
      GROUP BY o.id, o.course_code, o.batch, o.demand_count
      HAVING o.demand_count > COALESCE(SUM(s.capacity), 0)
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      pushFinding({
        rule: 'V002',
        severity: 'ERROR',
        offering_id: r.offering_id,
        section_pk: null,
        message: `Offering ${r.course_code} (${r.batch}) total capacity ${r.total_cap} is less than demand ${r.demand_count}`,
        hint: 'Increase section capacities or add more sections',
      });
    }
  }

  // ── V003: Active section has NULL or empty section_id ──
  if (shouldRun('V003') && !truncated) {
    const rows = await sequelize.query(`
      SELECT s.id as section_pk, s.offering_id, s.course_code, s.seq
      FROM app.plan_section s
      JOIN app.plan_offering o ON s.offering_id = o.id
      WHERE s.cycle_id = :cycleId AND s.status = 'ACTIVE' AND o.status = 'ACTIVE'
        AND (s.section_id IS NULL OR TRIM(s.section_id) = '')
        AND (:deptId IS NULL OR o.department_id = :deptId)
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      pushFinding({
        rule: 'V003',
        severity: 'WARN',
        offering_id: r.offering_id,
        section_pk: r.section_pk,
        message: `Section seq ${r.seq} for ${r.course_code} has no section ID`,
        hint: 'Check section ID rules or configure batch/semester rule',
      });
    }
  }

  // ── V004: Duplicate section_id within one offering ──
  if (shouldRun('V004') && !truncated) {
    const rows = await sequelize.query(`
      SELECT s.offering_id, s.section_id, COUNT(*)::int as cnt
      FROM app.plan_section s
      JOIN app.plan_offering o ON s.offering_id = o.id
      WHERE s.cycle_id = :cycleId AND s.status = 'ACTIVE' AND o.status = 'ACTIVE'
        AND s.section_id IS NOT NULL AND TRIM(s.section_id) <> ''
        AND (:deptId IS NULL OR o.department_id = :deptId)
      GROUP BY s.offering_id, s.section_id
      HAVING COUNT(*) > 1
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      pushFinding({
        rule: 'V004',
        severity: 'ERROR',
        offering_id: r.offering_id,
        section_pk: null,
        message: `Duplicate section ID '${r.section_id}' within offering (count: ${r.cnt})`,
        hint: 'Re-letter sections or rename manual section',
      });
    }
  }

  // ── V005: PF credits + SF credits <> course credits ──
  if (shouldRun('V005') && !truncated) {
    const rows = await sequelize.query(`
      SELECT sec.id as section_pk, sec.offering_id, sec.section_id, o.course_code,
             o.credits::float8 as offering_credits,
             COALESCE(p.credits::float8, 0.0) as p_credits,
             COALESCE(s.credits::float8, 0.0) as s_credits
      FROM app.plan_section sec
      JOIN app.plan_offering o ON sec.offering_id = o.id
      JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
      LEFT JOIN app.plan_section_faculty s ON s.section_pk = sec.id AND s.role = 'SECONDARY'
      WHERE sec.cycle_id = :cycleId AND sec.status = 'ACTIVE' AND o.status = 'ACTIVE'
        AND (:deptId IS NULL OR o.department_id = :deptId)
        AND ABS((COALESCE(p.credits::float8, 0.0) + COALESCE(s.credits::float8, 0.0)) - o.credits::float8) > 0.01
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      const secLabel = r.section_id || `PK:${r.section_pk}`;
      const totalFacCredits = r.p_credits + r.s_credits;
      pushFinding({
        rule: 'V005',
        severity: 'ERROR',
        offering_id: r.offering_id,
        section_pk: r.section_pk,
        message: `Section ${secLabel} (${r.course_code}) faculty credits (${r.p_credits.toFixed(1)} PF + ${r.s_credits.toFixed(1)} SF = ${totalFacCredits.toFixed(1)}) != course credits (${r.offering_credits.toFixed(1)})`,
        hint: `Adjust split: PF ${r.p_credits.toFixed(1)} + SF ${r.s_credits.toFixed(1)} ≠ ${r.offering_credits.toFixed(1)}`,
      });
    }
  }

  // ── V006: Missing or TBD Primary Faculty ──
  if (shouldRun('V006') && !truncated) {
    const rows = await sequelize.query(`
      SELECT sec.id as section_pk, sec.offering_id, sec.section_id, o.course_code,
             p.id as primary_id, p.is_tbd
      FROM app.plan_section sec
      JOIN app.plan_offering o ON sec.offering_id = o.id
      LEFT JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
      WHERE sec.cycle_id = :cycleId AND sec.status = 'ACTIVE' AND o.status = 'ACTIVE'
        AND (:deptId IS NULL OR o.department_id = :deptId)
        AND (p.id IS NULL OR p.is_tbd = true)
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      const secLabel = r.section_id || `PK:${r.section_pk}`;
      const statusDesc = !r.primary_id ? 'no' : 'TBD';
      pushFinding({
        rule: 'V006',
        severity: v006Severity,
        offering_id: r.offering_id,
        section_pk: r.section_pk,
        message: `Section ${secLabel} (${r.course_code}) has ${statusDesc} Primary Faculty assigned`,
        hint: 'Assign a Primary Faculty member',
      });
    }
  }

  // ── V007: Secondary Faculty set but Primary is missing or TBD ──
  if (shouldRun('V007') && !truncated) {
    const rows = await sequelize.query(`
      SELECT sec.id as section_pk, sec.offering_id, sec.section_id, o.course_code
      FROM app.plan_section sec
      JOIN app.plan_offering o ON sec.offering_id = o.id
      JOIN app.plan_section_faculty s ON s.section_pk = sec.id AND s.role = 'SECONDARY'
      LEFT JOIN app.plan_section_faculty p ON p.section_pk = sec.id AND p.role = 'PRIMARY'
      WHERE sec.cycle_id = :cycleId AND sec.status = 'ACTIVE' AND o.status = 'ACTIVE'
        AND (:deptId IS NULL OR o.department_id = :deptId)
        AND (p.id IS NULL OR p.is_tbd = true)
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      const secLabel = r.section_id || `PK:${r.section_pk}`;
      pushFinding({
        rule: 'V007',
        severity: 'ERROR',
        offering_id: r.offering_id,
        section_pk: r.section_pk,
        message: `Section ${secLabel} (${r.course_code}) has Secondary Faculty but no confirmed Primary Faculty`,
        hint: 'Primary Faculty must be assigned before Secondary Faculty',
      });
    }
  }

  // ── V008: Named faculty without employment type ──
  if (shouldRun('V008') && !truncated) {
    const rows = await sequelize.query(`
      SELECT f.section_pk, sec.offering_id, sec.section_id, f.role, f.faculty_name_raw
      FROM app.plan_section_faculty f
      JOIN app.plan_section sec ON f.section_pk = sec.id
      JOIN app.plan_offering o ON sec.offering_id = o.id
      WHERE sec.cycle_id = :cycleId AND sec.status = 'ACTIVE' AND o.status = 'ACTIVE'
        AND (:deptId IS NULL OR o.department_id = :deptId)
        AND f.is_tbd = false
        AND (f.faculty_id IS NOT NULL OR (f.faculty_name_raw IS NOT NULL AND TRIM(f.faculty_name_raw) <> ''))
        AND (f.employment_type IS NULL OR TRIM(f.employment_type) = '')
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      const secLabel = r.section_id || `PK:${r.section_pk}`;
      const name = r.faculty_name_raw || 'Named faculty';
      pushFinding({
        rule: 'V008',
        severity: 'WARN',
        offering_id: r.offering_id,
        section_pk: r.section_pk,
        message: `Section ${secLabel} has ${r.role} '${name}' with no employment type specified`,
        hint: 'Select employment type (Regular, Visiting, Adjunct, etc.)',
      });
    }
  }

  // ── V010: Capacity out of allowed range (1-1000) ──
  if (shouldRun('V010') && !truncated) {
    const rows = await sequelize.query(`
      SELECT sec.id as section_pk, sec.offering_id, sec.section_id, sec.capacity
      FROM app.plan_section sec
      JOIN app.plan_offering o ON sec.offering_id = o.id
      WHERE sec.cycle_id = :cycleId AND sec.status = 'ACTIVE' AND o.status = 'ACTIVE'
        AND (:deptId IS NULL OR o.department_id = :deptId)
        AND (sec.capacity IS NULL OR sec.capacity < 1 OR sec.capacity > 1000)
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      const secLabel = r.section_id || `PK:${r.section_pk}`;
      pushFinding({
        rule: 'V010',
        severity: 'ERROR',
        offering_id: r.offering_id,
        section_pk: r.section_pk,
        message: `Section ${secLabel} capacity (${r.capacity}) is out of allowed range (1-1000)`,
        hint: 'Set capacity between 1 and 1000',
      });
    }
  }

  // ── V011: Owner unresolved (department_id or school_id is NULL) ──
  if (shouldRun('V011') && !truncated) {
    const rows = await sequelize.query(`
      SELECT o.id as offering_id, o.course_code, o.batch, o.department, o.school
      FROM app.plan_offering o
      WHERE o.cycle_id = :cycleId AND o.status = 'ACTIVE'
        AND (:deptId IS NULL OR o.department_id = :deptId)
        AND (o.department_id IS NULL OR o.school_id IS NULL)
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      pushFinding({
        rule: 'V011',
        severity: 'ERROR',
        offering_id: r.offering_id,
        section_pk: null,
        message: `Offering ${r.course_code} (${r.batch}) owner unresolved: department='${r.department || '-'}', school='${r.school || '-'}`,
        hint: 'Set owner in Course Owners or map department/school masters',
      });
    }
  }

  // ── V012: Credits non-numeric flag ──
  if (shouldRun('V012') && !truncated) {
    const rows = await sequelize.query(`
      SELECT o.id as offering_id, o.course_code, o.batch
      FROM app.plan_offering o
      WHERE o.cycle_id = :cycleId AND o.status = 'ACTIVE'
        AND (:deptId IS NULL OR o.department_id = :deptId)
        AND (o.flags->>'credits_nonnumeric' = 'true')
    `, { replacements, type: QueryTypes.SELECT });

    for (const r of rows) {
      pushFinding({
        rule: 'V012',
        severity: 'ERROR',
        offering_id: r.offering_id,
        section_pk: null,
        message: `Offering ${r.course_code} (${r.batch}) has non-numeric credits flag set`,
        hint: 'Fix credits value on course offering',
      });
    }
  }

  let errorCount = 0;
  let warnCount = 0;
  for (const f of findings) {
    if (f.severity === 'ERROR') errorCount += 1;
    else warnCount += 1;
  }

  return {
    available: true,
    findings,
    counts: {
      error: errorCount,
      warn: warnCount,
    },
    truncated,
  };
}

module.exports = {
  validateCycle,
};
