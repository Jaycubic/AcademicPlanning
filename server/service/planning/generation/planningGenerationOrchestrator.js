// server/service/planning/generation/planningGenerationOrchestrator.js
'use strict';

const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');
const { normalizeGenerationRequest, validateGenerationOptions } = require('../contracts/generationRequest');
const { buildGenerationResponse } = require('../contracts/generationResponse');
const { validatePlanIR } = require('../contracts/planIR');
const { createGenerationContext, setGenerationProgress, addGenerationWarning } = require('./generationContext');
const { acquireGenerationLock, releaseGenerationLock } = require('./generationLock');
const { computeGenerationSummary, computeSourceSummary } = require('./generationResult');
const {
  PlanningGenerationError,
  createGenerationError,
} = require('./generationErrors');
const { loadGenerationInputs } = require('./inputLoader');
const { buildPlanIR } = require('./generatePlan');
const { buildSectioningPayload } = require('./sectioningPayload');
const { applySectioningResult } = require('./applySectioningResult');
const { computeSectionPlanStateless } = require('../rustPlanningProxy');
const { persistPlanIR, markCycleGenerated } = require('./planPersister');
const { assertCanGenerate, assertCanRegenerate } = require('./regenerationGuard');
const { assertCapacityCompleted } = require('../workflow/stageGuard');
const { buildGenerationSummary, buildSourceSummary } = require('./summaryBuilder');

/**
 * Executes a direct, deterministic planning generation request within a single database transaction.
 *
 * Guaranteed execution flow:
 * 1. Validate cycle exists and is not locked.
 * 2. Validate request options.
 * 3. Open Sequelize transaction.
 * 4. Acquire transaction-scoped PostgreSQL advisory lock.
 * 5. Call buildPlan (Phase 2).
 * 6. Call calculateSections (Phase 3) via Rust stateless engine.
 * 7. Call validatePlan.
 * 8. Call persistPlan (Phase 4).
 * 9. Transition cycle state to SECTIONED.
 * 10. Commit transaction.
 * 11. Return normalized generation response.
 *
 * @param {object} params
 * @param {number|string} params.cycleId - Planning cycle ID
 * @param {object} [params.actor] - Requesting user info { userId, username, role }
 * @param {string|null} [params.requestId=null] - Request tracing ID
 * @param {object} [params.options={}] - Override options (force, defaultCapacity, etc.)
 * @param {object} [params.services={}] - Engine delegates (buildPlan, calculateSections, persistPlan, etc.)
 * @returns {Promise<object>} Standard response envelope with generated plan summary
 */
async function generatePlan({ cycleId, actor = {}, requestId = null, options = {}, services = {} } = {}) {
  // 1. Validate cycle ID
  const numericCycleId = parseInt(cycleId, 10);
  if (!numericCycleId || Number.isNaN(numericCycleId)) {
    throw createGenerationError('PLANNING_INVALID_OPTIONS', 'A valid cycle ID is required');
  }

  // 2. Load cycle
  const cycle = await PlanCycle.findByPk(numericCycleId);
  if (!cycle) {
    throw createGenerationError('CYCLE_NOT_FOUND', `Planning cycle ${numericCycleId} was not found.`);
  }

  // 3. Safety checks on cycle status using regeneration guard (Phase 4)
  const isRegeneration = cycle.status !== 'DRAFT';
  if (isRegeneration) {
    assertCanRegenerate(cycle, { force: options?.force !== false, actor });
  } else {
    assertCanGenerate(cycle);
  }

  // 4. Normalize & validate options
  const normalized = normalizeGenerationRequest({ options }, numericCycleId);
  const validationErrors = validateGenerationOptions(normalized.options);
  if (validationErrors.length > 0) {
    throw createGenerationError(
      'PLANNING_INVALID_OPTIONS',
      'Validation failed for planning generation options.',
      { errors: validationErrors }
    );
  }

  // 5. Open single database transaction
  const transaction = await sequelize.transaction();

  try {
    // 6. Acquire PostgreSQL transaction-scoped advisory lock (§9)
    await acquireGenerationLock(transaction, numericCycleId);
    await assertCapacityCompleted(numericCycleId, { transaction });

    // 7. Create generation context
    const context = createGenerationContext({
      cycle,
      actor,
      requestId,
      options: normalized.options,
      services,
    });

    // 8. Regeneration hook for snapshot/audit marker (Phase 4)
    if (isRegeneration && typeof services.beforeRegeneration === 'function') {
      await services.beforeRegeneration(context, transaction);
    }

    // 9. Step: LOAD_INPUTS & BUILD_PLAN
    setGenerationProgress(context, 'LOAD_INPUTS', 'Loading curriculum rules and student demand');
    let plan;
    let inputs;
    if (typeof services.buildPlan === 'function') {
      plan = await services.buildPlan(context, transaction);
    } else if (cycle.workflow_version === 2) {
      // Phase 12A: v2 cycles skip demand rebuild because Phase 11 Capacity freezeDemand already created PlanOffering rows
      const { PlanOffering, PlanSection } = require('../../../models/planning');
      const { loadSectioningRules } = require('./inputLoader');

      const dbOfferings = await PlanOffering.findAll({
        where: { cycle_id: numericCycleId, status: 'ACTIVE' },
        include: [{ model: PlanSection, as: 'sections', where: { status: 'ACTIVE' }, required: false }],
        transaction,
      });

      if (dbOfferings.length === 0) {
        throw createGenerationError(
          'PLANNING_DEMAND_NOT_FROZEN',
          `No active offerings found for cycle ${numericCycleId}. Complete the Capacity stage and freeze demand before sectioning.`
        );
      }

      const rulesData = await loadSectioningRules({ cycle, transaction });
      inputs = {
        cycle,
        sectionCoding: rulesData.sectionCoding || [],
        sectionIdRules: rulesData.sectionIdRules || [],
      };

      plan = {
        cycle: {
          id: cycle.id,
          academicYear: cycle.academic_year,
          defaultCapacity: cycle.default_capacity || 40,
          minTailRatio: cycle.min_tail_ratio || 0.75,
          sectioningStrategy: cycle.sectioning_strategy || 'FILL_THEN_REBALANCE',
        },
        offerings: dbOfferings.map(o => ({
          id: o.id,
          key: o.key,
          batch: o.batch,
          semester: o.semester,
          courseCode: o.course_code,
          courseTitle: o.course_title,
          credits: o.credits,
          attribute: o.attribute,
          departmentId: o.department_id,
          schoolId: o.school_id,
          areaId: o.area_id,
          source: o.source,
          demandCount: o.demand_count || 0,
          sectionDemand: o.demand_count || 0,
          capacityResolved: o.capacity_resolved || cycle.default_capacity || 40,
          capacity: o.capacity_resolved || cycle.default_capacity || 40,
          sectionsFromDemand: o.sections_from_demand,
          sections: (o.sections || []).map(s => ({
            seq: s.seq,
            sectionId: s.section_id,
            sectionLetters: s.section_letters,
            capacity: s.capacity,
            enrolled: s.enrolled || 0,
            faculty: [],
          })),
        })),
      };
    } else {
      inputs = await loadGenerationInputs({ cycleId: numericCycleId, transaction, context });
      setGenerationProgress(context, 'BUILD_PLAN', 'Building plan intermediate representation');
      plan = await buildPlanIR({ inputs, context });
    }

    // 10. Step: CALCULATE_SECTIONS (Phase 3 - Rust stateless section engine)
    setGenerationProgress(context, 'CALCULATE_SECTIONS', 'Calculating section numbers and capacities via Rust');
    if (typeof services.calculateSections === 'function') {
      await services.calculateSections(plan, context);
    } else {
      // Default: use Rust stateless section engine
      console.log('[planningOrchestrator] Invoking Rust microservice for section calculation...');
      const payload = buildSectioningPayload(plan, inputs.sectionCoding, inputs.sectionIdRules);
      const rustResult = await computeSectionPlanStateless(payload, { timeoutMs: 30000 });
      console.log(`[planningOrchestrator] Rust microservice section calculation completed (${rustResult?.offerings?.length || 0} offerings processed).`);
      plan = applySectioningResult(plan, rustResult);
      
      // Add any warnings from Rust
      if (rustResult.warnings && rustResult.warnings.length > 0) {
        for (const warning of rustResult.warnings) {
          addGenerationWarning(context, warning.code, warning.message, warning.details);
        }
      }
    }

    // 11. Step: VALIDATE_PLAN
    setGenerationProgress(context, 'VALIDATE_PLAN', 'Validating plan structure and constraints');
    if (typeof services.validatePlan === 'function') {
      await services.validatePlan(plan, context);
    } else {
      const irErrors = validatePlanIR(plan);
      if (irErrors.length > 0) {
        throw createGenerationError(
          'PLANNING_VALIDATION_FAILED',
          'Plan validation failed before persistence.',
          { errors: irErrors }
        );
      }
    }

    // 12. Step: SAVE_PLAN (Phase 4 - atomic persistence)
    setGenerationProgress(context, 'SAVE_PLAN', 'Persisting generated offerings and sections');
    if (typeof services.persistPlan === 'function') {
      await services.persistPlan(plan, context, transaction);
    } else {
      // Default: use Phase 4 plan persister
      await persistPlanIR({ plan, context, transaction });
    }

    // 13. Step: FINALIZE
    setGenerationProgress(context, 'FINALIZE', 'Finalizing planning cycle status');
    if (typeof services.markCycleGenerated === 'function') {
      await services.markCycleGenerated(context, transaction);
    } else {
      // Update cycle settings if provided
      if (normalized.options.defaultCapacity !== null) {
        cycle.default_capacity = normalized.options.defaultCapacity;
      }
      if (normalized.options.sectioningStrategy !== null) {
        cycle.sectioning_strategy = normalized.options.sectioningStrategy;
      }
      if (normalized.options.minTailRatio !== null) {
        cycle.min_tail_ratio = normalized.options.minTailRatio;
      }

      // Transition cycle status to SECTIONED
      cycle.status = 'SECTIONED';
      await cycle.save({ transaction });

      await markCycleGenerated({
        cycleId: numericCycleId,
        summary: { offerings: plan.offerings?.length || 0 },
        transaction,
      });
    }

    // 14. Commit transaction
    await transaction.commit();
    await releaseGenerationLock(transaction, numericCycleId);

    // 15. Compute summary and build response (Phase 4 - use canonical summary queries)
    const summary = await buildGenerationSummary(numericCycleId);
    const sourceSummary = await buildSourceSummary(numericCycleId);

    return buildGenerationResponse({
      cycle,
      summary,
      sourceSummary,
      warnings: context.warnings,
      requestId,
    });
  } catch (err) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch {
        /* best effort rollback */
      }
    }

    if (err instanceof PlanningGenerationError) {
      throw err;
    }

    throw createGenerationError(
      'PLANNING_PERSIST_FAILED',
      err.message || 'An unexpected error occurred during plan generation.',
      {
        original: err.message,
        errors: Array.isArray(err.errors)
          ? err.errors.map(e => ({ field: e.path, message: e.message, value: e.value }))
          : undefined,
      }
    );
  }
}

module.exports = {
  generatePlan,
};
