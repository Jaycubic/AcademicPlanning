// server/service/planning/generation/planPersister.js
'use strict';

const sequelize = require('../../../config/connection');
const { PlanCycle, PlanOffering, PlanSection, PlanSectionFaculty } = require('../../../models/planning');
const { logGeneration } = require('../auditLogger');

/**
 * Persists a generated Plan IR atomically within a transaction.
 * This is the primary entry point for saving a generated plan.
 *
 * @param {object} params
 * @param {object} params.plan - Plan IR with offerings and sections
 * @param {object} params.context - Generation context
 * @param {object} params.transaction - Sequelize transaction
 * @returns {Promise<object>} Summary of persisted plan
 */
async function persistPlanIR({ plan, context, transaction }) {
  const cycleId = context.cycle.id;
  const isRegeneration = context.cycle.status !== 'DRAFT';

  if (isRegeneration) {
    return replaceGeneratedPlan({ cycleId, plan, context, transaction });
  }

  return insertGeneratedPlan({ cycleId, plan, context, transaction });
}

/**
 * Replaces an existing generated plan with a new one atomically.
 * Used for regeneration operations.
 *
 * @param {object} params
 * @param {number} params.cycleId
 * @param {object} params.plan - New Plan IR
 * @param {object} params.context - Generation context
 * @param {object} params.transaction - Sequelize transaction
 * @returns {Promise<object>} Summary of persisted plan
 */
async function replaceGeneratedPlan({ cycleId, plan, context, transaction }) {
  const cycle = await PlanCycle.findByPk(cycleId, { transaction });
  if (!cycle) {
    throw new Error(`Cycle ${cycleId} not found for regeneration`);
  }

  const beforeSnapshot = {
    generation_version: cycle.generation_version,
    status: cycle.status,
  };

  const isV2 = cycle.workflow_version === 2;

  // Delete old generated sections and offerings
  if (isV2) {
    await sequelize.query(
      `DELETE FROM app.plan_section_faculty WHERE section_pk IN (
         SELECT ps.id FROM app.plan_section ps
         JOIN app.plan_offering po ON po.id = ps.offering_id
         WHERE po.cycle_id = :cycleId AND po.source = 'DEMAND'
       )`,
      { replacements: { cycleId }, transaction }
    );
    await sequelize.query(
      `DELETE FROM app.plan_section WHERE cycle_id = :cycleId AND offering_id IN (
         SELECT id FROM app.plan_offering WHERE cycle_id = :cycleId AND source = 'DEMAND'
       )`,
      { replacements: { cycleId }, transaction }
    );
  } else {
    await PlanSection.destroy({
      where: { cycle_id: cycleId },
      transaction,
    });

    await PlanOffering.destroy({
      where: { cycle_id: cycleId },
      transaction,
    });

    // Clear any faculty assignments for this cycle
    await clearGeneratedFaculty({ cycleId, transaction });
  }

  // Insert new plan
  const result = await insertGeneratedPlan({ cycleId, plan, context, transaction });

  // Increment generation version
  cycle.generation_version = (cycle.generation_version || 0) + 1;
  await cycle.save({ transaction });

  // Log regeneration
  await logGeneration({
    cycleId,
    actor: context.actor,
    transaction,
    before: beforeSnapshot,
    after: {
      generation_version: cycle.generation_version,
      status: cycle.status,
      summary: result,
    },
    reason: context.options?.regenerationReason || 'Plan regeneration',
  });

  return result;
}

/**
 * Inserts a new generated plan for a cycle.
 * Used for initial generation.
 *
 * @param {object} params
 * @param {number} params.cycleId
 * @param {object} params.plan - Plan IR
 * @param {object} params.context - Generation context
 * @param {object} params.transaction - Sequelize transaction
 * @returns {Promise<object>} Summary of persisted plan
 */
async function insertGeneratedPlan({ cycleId, plan, context, transaction }) {
  const isV2 = context?.cycle?.workflow_version === 2;

  if (isV2) {
    // In v2, only clear DEMAND sections; offerings and copy-forward sections are preserved
    await sequelize.query(
      `DELETE FROM app.plan_section_faculty WHERE section_pk IN (
         SELECT ps.id FROM app.plan_section ps
         JOIN app.plan_offering po ON po.id = ps.offering_id
         WHERE po.cycle_id = :cycleId AND po.source = 'DEMAND'
       )`,
      { replacements: { cycleId }, transaction }
    );
    await sequelize.query(
      `DELETE FROM app.plan_section WHERE cycle_id = :cycleId AND offering_id IN (
         SELECT id FROM app.plan_offering WHERE cycle_id = :cycleId AND source = 'DEMAND'
       )`,
      { replacements: { cycleId }, transaction }
    );
  } else {
    // Clean up any existing data for this cycle before generating fresh sections.
    await sequelize.query(
      `DELETE FROM app.plan_section_faculty WHERE section_pk IN (SELECT id FROM app.plan_section WHERE cycle_id = :cycleId)`,
      { replacements: { cycleId }, transaction }
    );
    await PlanSection.destroy({ where: { cycle_id: cycleId }, transaction });
    await PlanOffering.destroy({ where: { cycle_id: cycleId }, transaction });
  }

  const offeringIdMap = await upsertOfferings({ cycleId, offerings: plan.offerings, transaction });
  await insertSections({ cycleId, offeringIdMap, offerings: plan.offerings, isV2, transaction });

  const summary = {
    offerings: plan.offerings.length,
    sections: plan.offerings.reduce((sum, o) => sum + (o.sections?.length || 0), 0),
  };

  return summary;
}

/**
 * Upserts offerings for a cycle.
 * Returns a map from offering key to database ID.
 *
 * @param {object} params
 * @param {number} params.cycleId
 * @param {Array<object>} params.offerings - Plan IR offerings
 * @param {object} params.transaction - Sequelize transaction
 * @returns {Promise<Map<string, number>>} Map of offering key to ID
 */
async function upsertOfferings({ cycleId, offerings, transaction }) {
  const offeringIdMap = new Map();

  for (const offering of offerings) {
    // Plan IR uses camelCase; map to snake_case DB columns with fallbacks
    const batch = offering.batch || '';
    const semester = offering.semester || '';
    const courseCode = offering.courseCode || offering.course_code || '';
    const courseTitle = offering.courseTitle || offering.course_title || '';
    const credits = Number(offering.credits || 0);

    const key = `${batch}|${semester}|${courseCode}`;

    const [dbOffering] = await PlanOffering.findOrCreate({
      where: {
        cycle_id: cycleId,
        batch,
        semester,
        course_code: courseCode,
      },
      defaults: {
        cycle_id: cycleId,
        batch,
        semester,
        semester_unit: offering.semesterUnit || offering.semester_unit || null,
        semester_no: offering.semesterNo !== undefined ? offering.semesterNo : (offering.semester_no !== undefined ? offering.semester_no : null),
        course_code: courseCode,
        course_title: courseTitle,
        credits,
        area: offering.area || null,
        department: offering.department || null,
        school: offering.school || null,
        department_id: offering.departmentId !== undefined ? offering.departmentId : (offering.department_id !== undefined ? offering.department_id : null),
        school_id: offering.schoolId !== undefined ? offering.schoolId : (offering.school_id !== undefined ? offering.school_id : null),
        major_attribute: offering.majorAttribute || offering.major_attribute || null,
        minor_attribute: offering.minorAttribute || offering.minor_attribute || null,
        demand_count: Number(offering.demandCount ?? offering.demand_count ?? 0),
        major_demand: Number(offering.majorDemand ?? offering.major_demand ?? 0),
        secondary_major_demand: Number(offering.secondaryMajorDemand ?? offering.secondary_major_demand ?? 0),
        minor_demand: Number(offering.minorDemand ?? offering.minor_demand ?? 0),
        capacity_resolved: offering.capacityResolved !== undefined ? offering.capacityResolved : (offering.capacity_resolved !== undefined ? offering.capacity_resolved : null),
        sessions: offering.sessions || null,
        source: offering.source || 'DEMAND',
        status: 'ACTIVE',
        flags: offering.flags || {},
        split_plan: offering.splitPlan || offering.split_plan || null,
        annexure_id: offering.annexureId !== undefined ? offering.annexureId : (offering.annexure_id !== undefined ? offering.annexure_id : null),
        revision: 0,
      },
      transaction,
    });

    offeringIdMap.set(key, dbOffering.id);
  }

  return offeringIdMap;
}

/**
 * Inserts sections for offerings.
 *
 * @param {object} params
 * @param {Map<string, number>} params.offeringIdMap - Map of offering key to ID
 * @param {Array<object>} params.offerings - Plan IR offerings with sections
 * @param {object} params.transaction - Sequelize transaction
 * @returns {Promise<void>}
 */
async function insertSections({ cycleId, offeringIdMap, offerings, isV2 = false, transaction }) {
  const sectionRows = [];

  for (const offering of offerings) {
    if (isV2 && offering.source === 'COPY_FORWARD') {
      continue;
    }

    const batch = offering.batch || '';
    const semester = offering.semester || '';
    const courseCode = offering.courseCode || offering.course_code || '';
    const key = `${batch}|${semester}|${courseCode}`;
    const offeringId = offeringIdMap.get(key);

    if (!offeringId) {
      console.error(`[planPersister] Offering ID not found for key: ${key}`);
      continue;
    }

    for (const section of offering.sections || []) {
      // merged_letters must be an array or null (DB column is ARRAY(TEXT))
      let mergedLetters = section.mergedLetters || section.merged_letters || null;
      if (mergedLetters && typeof mergedLetters === 'string') {
        mergedLetters = mergedLetters.split(',').map(s => s.trim()).filter(Boolean);
      }
      if (Array.isArray(mergedLetters) && mergedLetters.length === 0) {
        mergedLetters = null;
      }

      // source must be one of ENGINE, COPY_FORWARD, MANUAL, XLSX
      const VALID_SECTION_SOURCES = ['ENGINE', 'COPY_FORWARD', 'MANUAL', 'XLSX'];
      let source = section.source || 'ENGINE';
      if (!VALID_SECTION_SOURCES.includes(source)) {
        source = 'ENGINE';
      }

      sectionRows.push({
        cycle_id: cycleId,
        offering_id: offeringId,
        batch,
        semester,
        course_code: courseCode,
        seq: section.seq || 1,
        section_id: section.sectionId || section.section_id || null,
        section_letters: section.sectionLetters || section.section_letters || null,
        merged_letters: mergedLetters,
        is_merged: Boolean(section.isMerged ?? section.is_merged ?? false),
        capacity: section.capacity || null,
        enrolled: section.enrolled || 0,
        major_attribute: section.majorAttribute || section.major_attribute || null,
        minor_attribute: section.minorAttribute || section.minor_attribute || null,
        remark: section.remark || null,
        source,
        locked: section.locked || false,
        status: 'ACTIVE',
        revision: 0,
      });
    }
  }

  if (sectionRows.length > 0) {
    await PlanSection.bulkCreate(sectionRows, { transaction });
  }
}

/**
 * Clears faculty assignments for a cycle.
 * This ensures no faculty rows remain on regenerated sections.
 *
 * @param {object} params
 * @param {number} params.cycleId
 * @param {object} params.transaction - Sequelize transaction
 * @returns {Promise<void>}
 */
async function clearGeneratedFaculty({ cycleId, transaction }) {
  await sequelize.query(
    `DELETE FROM app.plan_section_faculty
     WHERE section_pk IN (
       SELECT id FROM app.plan_section WHERE cycle_id = :cycleId
     )`,
    {
      replacements: { cycleId: parseInt(cycleId, 10) },
      transaction,
    }
  );
}

/**
 * Marks a cycle as generated by incrementing generation version.
 * Note: status transition is handled by the orchestrator.
 *
 * @param {object} params
 * @param {number} params.cycleId
 * @param {object} params.summary - Generation summary
 * @param {object} params.transaction - Sequelize transaction
 * @returns {Promise<void>}
 */
async function markCycleGenerated({ cycleId, summary, transaction }) {
  const cycle = await PlanCycle.findByPk(cycleId, { transaction });
  if (!cycle) {
    throw new Error(`Cycle ${cycleId} not found`);
  }

  cycle.generation_version = (cycle.generation_version || 0) + 1;
  await cycle.save({ transaction });
}

module.exports = {
  persistPlanIR,
  replaceGeneratedPlan,
  upsertOfferings,
  insertSections,
  clearGeneratedFaculty,
  markCycleGenerated,
};
