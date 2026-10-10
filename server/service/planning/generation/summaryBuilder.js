// server/service/planning/generation/summaryBuilder.js
'use strict';

const { buildPlanSnapshot } = require('./planSnapshot');
const { PlanCycle } = require('../../../models/planning');

/**
 * Builds a comprehensive generation summary with metadata.
 * This is used for generation responses and audit logging.
 *
 * @param {number} cycleId - Planning cycle ID
 * @param {object} options
 * @param {object} [options.transaction] - Optional Sequelize transaction
 * @returns {Promise<object>} Generation summary
 */
async function buildGenerationSummary(cycleId, { transaction } = {}) {
  const cycle = await PlanCycle.findByPk(cycleId, {
    transaction,
  });

  if (!cycle) {
    throw new Error(`Cycle ${cycleId} not found`);
  }

  const snapshot = await buildPlanSnapshot(cycleId, { transaction });

  return {
    cycle_id: cycleId,
    academic_year: cycle.academic_year,
    status: cycle.status,
    generation_version: cycle.generation_version || 0,
    ...snapshot,
    generated_at: cycle.updated_at,
  };
}

/**
 * Builds a source summary for generation results.
 * Shows how many offerings came from each source type.
 *
 * @param {number} cycleId - Planning cycle ID
 * @param {object} options
 * @param {object} [options.transaction] - Optional Sequelize transaction
 * @returns {Promise<object>} Source summary
 */
async function buildSourceSummary(cycleId, { transaction } = {}) {
  const snapshot = await buildPlanSnapshot(cycleId, { transaction });

  return {
    demand_offerings: snapshot.source_counts.DEMAND || 0,
    copied_forward_offerings: snapshot.source_counts.COPY_FORWARD || 0,
    manual_offerings: snapshot.source_counts.MANUAL || 0,
    xlsx_offerings: snapshot.source_counts.XLSX || 0,
  };
}

module.exports = {
  buildGenerationSummary,
  buildSourceSummary,
};
