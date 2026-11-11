// server/service/planning/demandService.js
'use strict';

/**
 * @deprecated [Phase 12C / Removal Ticket: AP-WORKFLOW-V2-CLEANUP]
 * Legacy demand aggregation service (reading app.annexurestudentcourses).
 * In workflow v2, demand is derived from app.plan_allocation + course review/decisions
 * and frozen into app.plan_offering via capacityService.freezeDemand.
 * Retained for backward-compatibility with v1 cycles.
 */

const { QueryTypes, Op } = require('sequelize');
const sequelize = require('../../config/connection');
const {
  PlanCycle,
  PlanOffering,
  PlanSection,
  PlanCourseOwner,
} = require('../../models/planning');
const Department = require('../../models/Department');
const School = require('../../models/School');
const Area = require('../../models/Area');

const { runPreflight } = require('./preflightService');
const { normalizeSemester, parseCredits } = require('./normalizers');
const { deriveAttributes } = require('./attributeDeriver');
const { resolveOwner } = require('./ownerResolver');
const { getDerivedOwnershipMap } = require('./ownership/ownershipQueries');
const { logAudit } = require('./auditLogger');
const { getCycleAcademicYear } = require('./planningConfig');

/**
 * Executes a demand aggregation run for a planning cycle.
 * Reads app.annexurestudentcourses and writes to app.plan_offering.
 * @param {number} cycleId
 * @param {object} options
 * @param {object} [options.user] - req.user object
 * @param {Function} [options.onProgress] - progress callback (percentage 0..100)
 * @returns {Promise<object>} demand run summary
 */
async function runDemand(cycleId, { user, onProgress } = {}) {
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error(`Cycle ${cycleId} not found`);
    err.code = 'CYCLE_NOT_FOUND';
    err.http = 404;
    throw err;
  }
  if (cycle.workflow_version === 2) {
    const err = new Error('Workflow v2 demand is frozen in the Capacity stage; legacy demand rebuild is disabled.');
    err.code = 'V2_DEMAND_FROZEN';
    err.http = 409;
    throw err;
  }

  // 1. Guard cycle state
  const allowedStates = ['DRAFT', 'DEMAND_READY', 'SECTIONED'];
  if (!allowedStates.includes(cycle.status)) {
    const err = new Error(`Cannot run demand on cycle with status "${cycle.status}". Allowed states: ${allowedStates.join(', ')}`);
    err.code = 'CYCLE_STATE';
    err.http = 409;
    throw err;
  }

  if (onProgress) onProgress(5);

  // 2. Run Preflight
  const preflight = await runPreflight(cycle);
  if (!preflight.ok) {
    const err = new Error('Preflight checks failed before demand run.');
    err.code = 'PREFLIGHT_FAILED';
    err.details = preflight.blockers;
    err.http = 400;
    throw err;
  }

  const eligibleBatches = preflight.eligible_batches.map(b => b.batch);
  if (eligibleBatches.length === 0) {
    const err = new Error('No eligible demand-driven batches found for this cycle.');
    err.code = 'NO_ELIGIBLE_BATCHES';
    err.http = 400;
    throw err;
  }

  if (onProgress) onProgress(15);

  const ay = getCycleAcademicYear(cycle);

  // 3. Preload lookups for owner resolver
  const [ownersList, priorOfferingsList, departments, schools, areas, derivedMap] = await Promise.all([
    PlanCourseOwner.findAll({ raw: true }),
    cycle.prior_cycle_id
      ? PlanOffering.findAll({ where: { cycle_id: cycle.prior_cycle_id }, raw: true })
      : Promise.resolve([]),
    Department.findAll({ raw: true }),
    School.findAll({ raw: true }),
    Area.findAll({ raw: true }),
    getDerivedOwnershipMap(ay),
  ]);

  const ownersMap = new Map();
  for (const o of ownersList) {
    if (o.course_code) ownersMap.set(o.course_code.trim().toUpperCase(), o);
  }

  const priorOfferingsMap = new Map();
  for (const po of priorOfferingsList) {
    if (po.course_code) priorOfferingsMap.set(po.course_code.trim().toUpperCase(), po);
  }

  const deptByName = new Map();
  for (const d of departments) {
    if (d.description) deptByName.set(d.description.trim().toLowerCase(), d);
  }

  const schoolById = new Map();
  const schoolByName = new Map();
  for (const s of schools) {
    schoolById.set(s.id, s);
    if (s.description) schoolByName.set(s.description.trim().toLowerCase(), s);
  }

  const areaByName = new Map();
  for (const a of areas) {
    if (a.name) areaByName.set(a.name.trim().toLowerCase(), a);
  }

  const lookups = { deptByName, schoolById, schoolByName, areaByName };

  if (onProgress) onProgress(25);

  // 4. Aggregate demand query
  const rawDemandRows = cycle.workflow_version === 2
    ? await sequelize.query(
        `SELECT
           COALESCE(v.batch, pcr.batch) AS batch,
           COALESCE(v.semester_norm, pcr.semester_norm) AS semester,
           COALESCE(v.course_code, pcr.course_code) AS course_code,
           MAX(v.course_title) AS course_title,
           MAX(v.credits)      AS credits_text,
           COALESCE(NULLIF(SUM(v.headcount), 0), MAX(pcr.projected_headcount), 0) AS demand,
           COALESCE(SUM(v.major_demand), 0)           AS major_demand,
           COALESCE(SUM(v.secondary_major_demand), 0) AS secondary_major_demand,
           COALESCE(SUM(v.minor_demand), 0)           AS minor_demand,
           NULL::integer       AS annexure_capacity,
           1                   AS capacity_variants,
           NULL::text          AS sessions,
           MAX(v.department)   AS ann_department,
           MAX(v.area)         AS ann_area,
           NULL::json          AS attr_pairs,
           NULL::integer       AS annexure_id
         FROM app.v_plan_course_headcount v
         FULL OUTER JOIN app.plan_capacity_review pcr
           ON pcr.cycle_id = v.cycle_id
           AND pcr.batch = v.batch
           AND pcr.semester_norm = v.semester_norm
           AND pcr.course_code = v.course_code
         LEFT JOIN app.plan_course_decision dcd
           ON dcd.cycle_id = COALESCE(v.cycle_id, pcr.cycle_id)
           AND dcd.batch = COALESCE(v.batch, pcr.batch)
           AND dcd.semester_norm = COALESCE(v.semester_norm, pcr.semester_norm)
           AND dcd.course_code = COALESCE(v.course_code, pcr.course_code)
         WHERE COALESCE(v.cycle_id, pcr.cycle_id) = :cycleId
           AND (COALESCE(dcd.decision, 'ACTIVE') NOT IN ('DROPPED', 'FROZEN') OR COALESCE(v.core_headcount, 0) > 0)
           AND COALESCE(v.batch, pcr.batch) IN (:batches)
         GROUP BY COALESCE(v.batch, pcr.batch),
                  COALESCE(v.semester_norm, pcr.semester_norm),
                  COALESCE(v.course_code, pcr.course_code)`,
        {
          replacements: { cycleId: cycle.id, batches: eligibleBatches },
          type: QueryTypes.SELECT,
        }
      )
    : await sequelize.query(
        `SELECT s.batch, s.semester, s.course_code,
                MAX(s.course_title) AS course_title,
                MAX(s.credits)      AS credits_text,
                COUNT(DISTINCT s.student_id)                                           AS demand,
                COUNT(DISTINCT s.student_id) FILTER (WHERE s.source_type='MAJOR')           AS major_demand,
                COUNT(DISTINCT s.student_id) FILTER (WHERE s.source_type='SECONDARY_MAJOR') AS secondary_major_demand,
                COUNT(DISTINCT s.student_id) FILTER (WHERE s.source_type='MINOR')           AS minor_demand,
                mode() WITHIN GROUP (ORDER BY a.capacity) FILTER (WHERE a.capacity > 0)     AS annexure_capacity,
                COUNT(DISTINCT a.capacity) FILTER (WHERE a.capacity > 0)                    AS capacity_variants,
                mode() WITHIN GROUP (ORDER BY a.sessions)   AS sessions,
                mode() WITHIN GROUP (ORDER BY a.department) AS ann_department,
                mode() WITHIN GROUP (ORDER BY a.area)       AS ann_area,
                json_agg(DISTINCT jsonb_build_object('t', s.source_type, 'a', s.attribute)) AS attr_pairs,
                MIN(a.id) AS annexure_id
         FROM app.annexurestudentcourses s
         LEFT JOIN app.annexure a ON a.id = s.annexure_id
         WHERE s.academic_year = :ay AND s.batch IN (:batches)
         GROUP BY s.batch, s.semester, s.course_code`,
        {
          replacements: { ay, batches: eligibleBatches },
          type: QueryTypes.SELECT,
        }
      );

  if (onProgress) onProgress(45);

  // Load existing offerings for cycle to preserve source, owner_locked and detect changes
  const existingOfferings = await PlanOffering.findAll({
    where: { cycle_id: cycle.id },
  });

  const existingMap = new Map();
  for (const eo of existingOfferings) {
    const key = `${eo.batch}|${eo.semester}|${eo.course_code.toUpperCase()}`;
    existingMap.set(key, eo);
  }

  // Also check which offerings have active sections for needs_resection detection
  const sectionCounts = await PlanSection.findAll({
    attributes: [
      'offering_id',
      [sequelize.fn('COUNT', sequelize.col('id')), 'cnt'],
    ],
    where: { cycle_id: cycle.id, status: 'ACTIVE' },
    group: ['offering_id'],
    raw: true,
  });

  const sectionCountMap = new Map();
  for (const sc of sectionCounts) {
    sectionCountMap.set(sc.offering_id, parseInt(sc.cnt || '0', 10));
  }

  const warnings = {
    owner_unresolved: [],
    attribute_mixed: [],
    capacity_conflict: [],
    credits_nonnumeric: [],
  };

  const processedOfferings = [];
  const processedKeys = new Set();
  const byBatch = {};

  for (const row of rawDemandRows) {
    const batch = row.batch;
    const courseCode = String(row.course_code || '').trim().toUpperCase();
    const demandCount = parseInt(row.demand || '0', 10);
    const majorDemand = parseInt(row.major_demand || '0', 10);
    const secMajorDemand = parseInt(row.secondary_major_demand || '0', 10);
    const minorDemand = parseInt(row.minor_demand || '0', 10);

    // Track by-batch summary
    if (!byBatch[batch]) {
      byBatch[batch] = { offerings: 0, demand_total: 0 };
    }
    byBatch[batch].offerings++;
    byBatch[batch].demand_total += demandCount;

    // Parse credits
    const creditsNum = parseCredits(row.credits_text);
    if (isNaN(creditsNum)) {
      warnings.credits_nonnumeric.push({
        batch,
        course_code: courseCode,
        credits_raw: row.credits_text,
      });
      continue; // Skip invalid credits per spec
    }

    // Parse semester (canonical label stored)
    const parsedSem = normalizeSemester(row.semester);
    const canonicalSemester = parsedSem.label || row.semester;

    // Derive attributes
    const attrDer = deriveAttributes(row.attr_pairs);
    if (attrDer.mixed) {
      warnings.attribute_mixed.push({
        batch,
        course_code: courseCode,
        semester: canonicalSemester,
        major: attrDer.major_attribute,
        minor: attrDer.minor_attribute,
      });
    }

    // Resolve owner
    const owner = resolveOwner({
      courseCode,
      ownersMap,
      derivedMap,
      priorOfferingsMap,
      annexureHint: {
        department: row.ann_department,
        area: row.ann_area,
      },
      lookups,
    });

    if (owner.unresolved) {
      warnings.owner_unresolved.push({
        batch,
        course_code: courseCode,
        source: owner.source,
      });
    }

    const annexureCap = row.annexure_capacity ? parseInt(row.annexure_capacity, 10) : null;
    const capVariants = parseInt(row.capacity_variants || '0', 10);
    const capConflict = capVariants > 1;

    if (capConflict) {
      warnings.capacity_conflict.push({
        batch,
        course_code: courseCode,
        distinct_capacities: capVariants,
      });
    }

    const flags = {
      attribute_mixed: attrDer.mixed,
      annexure_capacity: annexureCap,
      capacity_conflict: capConflict,
      owner_unresolved: owner.unresolved,
    };

    const key = `${batch}|${canonicalSemester}|${courseCode}`;
    processedKeys.add(key);

    const existing = existingMap.get(key);

    let needsResection = false;
    let source = 'DEMAND';
    let mergedFlags = flags;
    let ownerLocked = false;

    if (existing) {
      source = existing.source; // Never downgrade source
      ownerLocked = existing.flags?.owner_locked === true;

      // Resection check: demand count changed and offering has active sections
      const activeSections = sectionCountMap.get(existing.id) || 0;
      if (existing.demand_count !== demandCount && activeSections > 0) {
        needsResection = true;
      }

      mergedFlags = {
        ...(existing.flags || {}),
        ...flags,
        needs_resection: needsResection,
      };
    }

    processedOfferings.push({
      existingId: existing ? existing.id : null,
      cycle_id: cycle.id,
      batch,
      semester: canonicalSemester,
      semester_unit: parsedSem.unit,
      semester_no: parsedSem.no,
      course_code: courseCode,
      course_title: String(row.course_title || courseCode).trim(),
      credits: creditsNum,
      // Owner columns: preserve existing if owner_locked
      area: ownerLocked && existing ? existing.area : owner.area,
      department: ownerLocked && existing ? existing.department : owner.department,
      school: ownerLocked && existing ? existing.school : owner.school,
      department_id: ownerLocked && existing ? existing.department_id : owner.department_id,
      school_id: ownerLocked && existing ? existing.school_id : owner.school_id,
      major_attribute: attrDer.major_attribute,
      minor_attribute: attrDer.minor_attribute,
      demand_count: demandCount,
      major_demand: majorDemand,
      secondary_major_demand: secMajorDemand,
      minor_demand: minorDemand,
      sessions: row.sessions ? parseInt(row.sessions, 10) : null,
      annexure_id: row.annexure_id ? parseInt(row.annexure_id, 10) : null,
      source,
      flags: mergedFlags,
    });
  }

  if (onProgress) onProgress(65);

  // 5. Upsert in transaction (batch size 500)
  const t = await sequelize.transaction();
  let inserted = 0;
  let updated = 0;

  try {
    const toInsert = [];
    const toUpdate = [];

    for (const po of processedOfferings) {
      if (po.existingId) {
        toUpdate.push(po);
      } else {
        toInsert.push(po);
      }
    }

    if (toInsert.length > 0) {
      // Chunk inserts
      const CHUNK = 500;
      for (let i = 0; i < toInsert.length; i += CHUNK) {
        const slice = toInsert.slice(i, i + CHUNK);
        await PlanOffering.bulkCreate(slice, { transaction: t });
        inserted += slice.length;
      }
    }

    if (toUpdate.length > 0) {
      for (const po of toUpdate) {
        await PlanOffering.update(
          {
            course_title: po.course_title,
            credits: po.credits,
            area: po.area,
            department: po.department,
            school: po.school,
            department_id: po.department_id,
            school_id: po.school_id,
            major_attribute: po.major_attribute,
            minor_attribute: po.minor_attribute,
            demand_count: po.demand_count,
            major_demand: po.major_demand,
            secondary_major_demand: po.secondary_major_demand,
            minor_demand: po.minor_demand,
            sessions: po.sessions,
            annexure_id: po.annexure_id,
            semester_unit: po.semester_unit,
            semester_no: po.semester_no,
            flags: po.flags,
            updated_at: new Date(),
          },
          {
            where: { id: po.existingId },
            transaction: t,
          }
        );
        updated++;
      }
    }

    // 6. Zero-demand sweep: offerings with source='DEMAND' not in this run's results
    let zeroDemandCount = 0;
    for (const eo of existingOfferings) {
      const key = `${eo.batch}|${eo.semester}|${eo.course_code.toUpperCase()}`;
      if (eo.source === 'DEMAND' && !processedKeys.has(key)) {
        const flags = { ...(eo.flags || {}), no_demand: true };
        await PlanOffering.update(
          { demand_count: 0, flags, updated_at: new Date() },
          { where: { id: eo.id }, transaction: t }
        );
        zeroDemandCount++;
      }
    }

    // 7. Update cycle status & record run in config
    if (cycle.status === 'DRAFT') {
      cycle.status = 'DEMAND_READY';
    }

    const runs = cycle.config.runs || {};
    const warningsCount =
      warnings.owner_unresolved.length +
      warnings.attribute_mixed.length +
      warnings.capacity_conflict.length +
      warnings.credits_nonnumeric.length;

    runs.demand = {
      at: new Date().toISOString(),
      by: user?.userId || null,
      offerings: processedOfferings.length,
      inserted,
      updated,
      zero_demand: zeroDemandCount,
      warnings_count: warningsCount,
      ledger_rows: preflight.ledger?.rows || 0,
    };

    cycle.config = { ...cycle.config, runs };
    cycle.updated_at = new Date();
    await cycle.save({ transaction: t });

    await t.commit();

    if (onProgress) onProgress(90);

    const summary = {
      inserted,
      updated,
      zero_demand: zeroDemandCount,
      by_batch: byBatch,
      warnings,
    };

    await logAudit({
      cycleId: cycle.id,
      entity: 'CYCLE',
      entityId: cycle.id,
      action: 'DEMAND_RUN',
      after: {
        inserted,
        updated,
        zero_demand: zeroDemandCount,
        warnings_count: warningsCount,
      },
      user,
    });

    if (onProgress) onProgress(100);

    return summary;
  } catch (err) {
    await t.rollback();
    console.error('[demandService.runDemand] Failed:', err);
    throw err;
  }
}

module.exports = {
  runDemand,
};
