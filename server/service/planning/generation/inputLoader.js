// server/service/planning/generation/inputLoader.js
'use strict';

const { QueryTypes } = require('sequelize');
const sequelize = require('../../../config/connection');
const {
  PlanCycle,
  PlanOffering,
  PlanSection,
  PlanCoursePolicy,
  PlanSectionIdRule,
  PlanCourseOwner,
} = require('../../../models/planning');
const SectionCoding = require('../../../models/SectionCoding');
const Department = require('../../../models/Department');
const School = require('../../../models/School');
const Area = require('../../../models/Area');
const Faculty = require('../../../models/Faculty');
const { getDerivedOwnershipMap } = require('../ownership/ownershipQueries');
const { buildEnhancedLookups } = require('../ownership/entityResolver');

/**
 * Loads curriculum Annexure rows for the cycle's target academic year.
 * Only selects necessary columns (§4).
 *
 * @param {object} params
 * @param {object} params.cycle
 * @param {import('sequelize').Transaction} [params.transaction]
 * @returns {Promise<Array<object>>}
 */
async function loadAnnexureInputs({ cycle, transaction } = {}) {
  const ay = cycle?.annexure_academic_year || cycle?.academic_year;
  if (!ay) return [];

  return sequelize.query(
    `SELECT id, code, academic_year, batch, semester, course_code, course_title,
            credits, capacity, attribute, department, area, sessions
     FROM app.annexure
     WHERE academic_year = :ay`,
    {
      replacements: { ay },
      type: QueryTypes.SELECT,
      transaction,
    }
  );
}

/**
 * Loads aggregated student demand rows from app.annexurestudentcourses.
 * Aggregates in SQL by distinct student_id to avoid loading millions of individual rows into memory (§4, §6, §18).
 *
 * @param {object} params
 * @param {object} params.cycle
 * @param {import('sequelize').Transaction} [params.transaction]
 * @returns {Promise<Array<object>>}
 */
async function loadDemandInputs({ cycle, transaction } = {}) {
  const ay = cycle?.annexure_academic_year || cycle?.academic_year;
  if (!ay && !cycle?.id) return [];

  // Phase 12A: Workflow v2 switches from annexurestudentcourses to v_plan_course_headcount + review/decisions
  if (cycle?.workflow_version === 2) {
    return sequelize.query(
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
         COALESCE(SUM(v.minor_demand), 0)           AS minor_only_demand,
         MAX(v.attribute)    AS attribute,
         NULL::integer       AS annexure_capacity,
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
         AND COALESCE(dcd.decision, 'ACTIVE') NOT IN ('DROPPED', 'FROZEN')
       GROUP BY COALESCE(v.batch, pcr.batch),
                COALESCE(v.semester_norm, pcr.semester_norm),
                COALESCE(v.course_code, pcr.course_code)`,
      {
        replacements: { cycleId: cycle.id },
        type: QueryTypes.SELECT,
        transaction,
      }
    );
  }

  return sequelize.query(
    `SELECT s.batch, s.semester, s.course_code,
            MAX(s.course_title) AS course_title,
            MAX(s.credits)      AS credits_text,
            COUNT(DISTINCT s.student_id)                                           AS demand,
            COUNT(DISTINCT s.student_id) FILTER (WHERE s.source_type='MAJOR')           AS major_demand,
            COUNT(DISTINCT s.student_id) FILTER (WHERE s.source_type='SECONDARY_MAJOR') AS secondary_major_demand,
            COUNT(DISTINCT s.student_id) FILTER (WHERE s.source_type='MINOR')           AS minor_demand,
            COUNT(DISTINCT s.student_id) FILTER (
              WHERE s.source_type='MINOR' AND NOT EXISTS (
                SELECT 1 FROM app.annexurestudentcourses m
                WHERE m.student_id=s.student_id
                  AND m.academic_year=s.academic_year
                  AND m.batch=s.batch
                  AND m.semester=s.semester
                  AND m.course_code=s.course_code
                  AND m.source_type IN ('MAJOR','SECONDARY_MAJOR')
              )
            ) AS minor_only_demand,
            mode() WITHIN GROUP (ORDER BY s.attribute)  AS attribute,
            mode() WITHIN GROUP (ORDER BY a.capacity) FILTER (WHERE a.capacity > 0)     AS annexure_capacity,
            mode() WITHIN GROUP (ORDER BY a.sessions)   AS sessions,
            mode() WITHIN GROUP (ORDER BY a.department) AS ann_department,
            mode() WITHIN GROUP (ORDER BY a.area)       AS ann_area,
            json_agg(DISTINCT jsonb_build_object('t', s.source_type, 'a', s.attribute)) AS attr_pairs,
            MIN(a.id) AS annexure_id
     FROM app.annexurestudentcourses s
     LEFT JOIN app.annexure a ON a.id = s.annexure_id
     WHERE s.academic_year = :ay
     GROUP BY s.batch, s.semester, s.course_code`,
    {
      replacements: { ay },
      type: QueryTypes.SELECT,
      transaction,
    }
  );
}

/**
 * Loads prior cycle offerings and sections if prior_cycle_id is configured.
 *
 * @param {object} params
 * @param {object} params.cycle
 * @param {import('sequelize').Transaction} [params.transaction]
 * @returns {Promise<{ priorCycle: object|null, priorOfferings: Array<object>, priorSections: Array<object> }>}
 */
async function loadPriorCycleInputs({ cycle, transaction, context } = {}) {
  const priorCycleId = cycle?.prior_cycle_id;
  if (!priorCycleId) {
    return {
      priorCycle: null,
      priorOfferings: [],
      priorSections: [],
    };
  }

  const [priorCycle, priorOffers, priorSecs] = await Promise.all([
    PlanCycle.findByPk(priorCycleId, { transaction }),
    PlanOffering.findAll({
      attributes: [
        'id', 'cycle_id', 'batch', 'semester', 'course_code', 'course_title',
        'credits', 'area', 'department', 'school', 'department_id', 'school_id',
        'major_attribute', 'minor_attribute', 'sessions', 'source', 'capacity_resolved'
      ],
      where: { cycle_id: priorCycleId, status: 'ACTIVE' },
      order: [['id', 'ASC']],
      raw: true,
      transaction,
    }),
    PlanSection.findAll({
      attributes: [
        'id', 'offering_id', 'seq', 'section_id', 'section_letters',
        'capacity', 'enrolled', 'source', 'is_merged', 'merged_letters', 'status'
      ],
      where: { cycle_id: priorCycleId, status: 'ACTIVE' },
      order: [['offering_id', 'ASC'], ['seq', 'ASC']],
      raw: true,
      transaction,
    }),
  ]);

  const offeringCount = priorOffers?.length || 0;
  const sectionCount = priorSecs?.length || 0;
  console.log(`[inputLoader] Prior cycle ${priorCycleId} loaded: ${offeringCount} offerings, ${sectionCount} sections.`);

  if (priorCycle && offeringCount === 0) {
    if (context && Array.isArray(context.warnings)) {
      context.warnings.push({
        code: 'PRIOR_CYCLE_EMPTY',
        message: `Prior cycle ${priorCycleId} exists but returned 0 ACTIVE offerings.`,
        details: { priorCycleId },
      });
    }
  }

  return {
    priorCycle,
    priorOfferings: priorOffers || [],
    priorSections: priorSecs || [],
  };
}

/**
 * Loads policies, section id rules, section coding, and master data lookups.
 *
 * @param {object} params
 * @param {object} params.cycle
 * @param {import('sequelize').Transaction} [params.transaction]
 * @returns {Promise<object>}
 */
async function loadSectioningRules({ cycle, transaction } = {}) {
  const cycleId = cycle?.id;
  const ay = cycle?.annexure_academic_year || cycle?.academic_year;

  const [
    coursePolicies,
    sectionIdRules,
    sectionCoding,
    courseOwners,
    departments,
    schools,
    areas,
    faculty,
    derivedMap,
  ] = await Promise.all([
    cycleId
      ? PlanCoursePolicy.findAll({ where: { cycle_id: cycleId }, raw: true, transaction })
      : Promise.resolve([]),
    PlanSectionIdRule.findAll({ where: { enabled: true }, order: [['priority', 'ASC']], raw: true, transaction }),
    SectionCoding.findAll({ order: [['code', 'ASC']], raw: true, transaction }),
    PlanCourseOwner.findAll({ raw: true, transaction }),
    Department.findAll({ raw: true, transaction }),
    School.findAll({ raw: true, transaction }),
    Area.findAll({ raw: true, transaction }),
    Faculty.findAll({
      attributes: ['id', 'school_id', 'department_id', 'area_id'],
      raw: true,
      transaction,
    }).catch(() => []),
    ay ? getDerivedOwnershipMap(ay) : new Map(),
  ]);

  // Build comprehensive entity lookups
  const enhancedLookups = buildEnhancedLookups({
    departments: departments || [],
    schools: schools || [],
    areas: areas || [],
    faculty: faculty || [],
  });

  return {
    coursePolicies: coursePolicies || [],
    sectionIdRules: sectionIdRules || [],
    sectionCoding: sectionCoding || [],
    courseOwners: courseOwners || [],
    lookups: {
      ...enhancedLookups,
      derivedMap: derivedMap || new Map(),
    },
  };
}

/**
 * Loads all generation inputs into one read-only input bundle (§4).
 *
 * @param {object} params
 * @param {number|string} params.cycleId
 * @param {import('sequelize').Transaction} [params.transaction]
 * @returns {Promise<object>}
 */
async function loadGenerationInputs({ cycleId, transaction, context } = {}) {
  const cycle = await PlanCycle.findByPk(cycleId, { transaction });
  if (!cycle) {
    throw new Error(`Cycle ${cycleId} not found`);
  }

  const [annexureRows, demandRows, priorCycleData, rulesData] = await Promise.all([
    loadAnnexureInputs({ cycle, transaction }),
    loadDemandInputs({ cycle, transaction }),
    loadPriorCycleInputs({ cycle, transaction, context }),
    loadSectioningRules({ cycle, transaction }),
  ]);

  return {
    cycle,
    annexureRows,
    demandRows,
    majorMinorRows: [], // allocated demand already aggregates major/minor provenance
    priorCycle: priorCycleData.priorCycle,
    priorOfferings: priorCycleData.priorOfferings,
    priorSections: priorCycleData.priorSections,
    coursePolicies: rulesData.coursePolicies,
    sectionIdRules: rulesData.sectionIdRules,
    sectionCoding: rulesData.sectionCoding,
    courseOwners: rulesData.courseOwners,
    lookups: rulesData.lookups,
  };
}

module.exports = {
  loadGenerationInputs,
  loadAnnexureInputs,
  loadDemandInputs,
  loadPriorCycleInputs,
  loadSectioningRules,
};
