// server/service/planning/generation/generatePlan.js
'use strict';

const { buildDemandOfferings } = require('./demandBuilder');
const { buildCopyForwardOfferings } = require('./copyForwardBuilder');
const { buildAnnexureFallbackDemand } = require('./annexureFallbackDemand');
const { resolveOfferingOwner } = require('./ownershipResolver');
const { normalizeOfferings } = require('./planNormalizer');
const { validatePlanIR } = require('./planValidator');
const { createPlanIR } = require('../contracts/planIR');
const { createGenerationError } = require('./generationErrors');

/**
 * Merges demand-driven offerings and copy-forward offerings.
 *
 * Conflict Policy (§14):
 * If the same key (batch + semester + course_code) appears in both:
 * - Demand source wins for configured demand cohorts.
 * - Copy-forward candidate is ignored.
 * - Emits a warning to context.warnings.
 * - Never creates duplicate offerings.
 *
 * @param {Array<object>} demandOfferings
 * @param {Array<object>} copyOfferings
 * @param {object} [context]
 * @returns {Array<object>} Merged offerings
 */
function mergeOfferings(demandOfferings = [], copyOfferings = [], context = {}) {
  const merged = [];
  const seenKeys = new Map();

  // 1. Demand offerings take priority for demand cohorts
  for (const off of demandOfferings) {
    if (!seenKeys.has(off.key)) {
      seenKeys.set(off.key, off);
      merged.push(off);
    }
  }

  // 2. Add copy-forward offerings if not already covered
  for (const off of copyOfferings) {
    if (seenKeys.has(off.key)) {
      if (context && Array.isArray(context.warnings)) {
        context.warnings.push({
          code: 'OFFERING_DUPLICATE_RESOLVED',
          message: `Offering ${off.key} exists in both demand and copy-forward sources; demand source took precedence.`,
          details: { key: off.key },
        });
      }
    } else {
      seenKeys.set(off.key, off);
      merged.push(off);
    }
  }

  return merged;
}


/**
 * Builds the complete in-memory Plan Intermediate Representation (Plan IR) (§14).
 *
 * Steps:
 * 1. Build demand offerings from allocated student demand + Annexure.
 * 2. Build copy-forward offerings from prior cycle.
 * 3. Merge non-overlapping offerings with demand priority.
 * 4. Resolve and populate ownership metadata for each offering.
 * 5. Normalize and sort offerings deterministically.
 * 6. Construct top-level Plan IR.
 * 7. Validate Plan IR invariants before handoff to compute engine.
 *
 * @param {object} params
 * @param {object} params.inputs - Preloaded inputs from inputLoader
 * @param {object} params.context - Generation context
 * @returns {Promise<object>} Validated Plan IR
 */
async function buildPlanIR({ inputs = {}, context = {} } = {}) {
  const cycle = inputs.cycle || {};

  // 1. Demand offerings
  const demandOfferings = await buildDemandOfferings({ inputs, context });

  // 2. Copy-forward offerings
  const copyOfferings = await buildCopyForwardOfferings({ inputs, context });

  // 3. Merge offerings
  const combined = mergeOfferings(demandOfferings, copyOfferings, context);

  // 3b. Phase 5: Annexure fallback for ledger-less demand cohorts (D4)
  const existingKeys = new Set(combined.map(o => o.key));
  const fallback = await buildAnnexureFallbackDemand({ inputs, context, existingKeys });
  if (fallback.items.length > 0) {
    combined.push(...fallback.items);
    console.log(`[buildPlanIR] Added ${fallback.items.length} annexure proxy offerings for ledger-less batches.`);
  }
  if (fallback.warnings.length > 0 && context && Array.isArray(context.warnings)) {
    context.warnings.push(...fallback.warnings);
  }

  // 4. Ensure ownership is resolved on all offerings
  const ownersMap = new Map();
  if (Array.isArray(inputs.courseOwners)) {
    for (const o of inputs.courseOwners) {
      if (o.course_code) ownersMap.set(String(o.course_code).trim().toUpperCase(), o);
    }
  }

  const ownedOfferings = combined.map((off) => {
    // If departmentId or schoolId is missing, attempt resolution
    if (!off.departmentId || !off.schoolId) {
      const owner = resolveOfferingOwner({
        annexure: { department: off.department, area: off.area, school: off.school },
        manualOwner: ownersMap.get(off.courseCode),
        priorOwner: off,
        lookups: inputs.lookups,
        courseCode: off.courseCode,
      });

      return {
        ...off,
        area: owner.area || off.area,
        department: owner.department || off.department,
        school: owner.school || off.school,
        departmentId: owner.departmentId || off.departmentId || null,
        schoolId: owner.schoolId || off.schoolId || null,
        areaId: owner.areaId || off.areaId || null,
      };
    }
    return off;
  });

  // 5. Deterministic sorting and normalization
  const normalizedOfferings = normalizeOfferings(ownedOfferings);

  // 6. Build Plan IR structure
  const plan = createPlanIR({
    cycle,
    offerings: normalizedOfferings,
  });

  // 7. Validate Plan IR
  const errors = validatePlanIR(plan);
  if (errors.length > 0) {
    throw createGenerationError(
      'PLANNING_VALIDATION_FAILED',
      'Validation failed for generated Plan IR.',
      { errors }
    );
  }

  return plan;
}

module.exports = {
  mergeOfferings,
  buildPlanIR,
};
