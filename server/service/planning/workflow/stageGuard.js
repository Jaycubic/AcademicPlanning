// server/service/planning/workflow/stageGuard.js
'use strict';

const { canCompleteStage } = require('./stageService');
const { STAGE_UPSTREAM_MAP } = require('./stageDefinitions');

/**
 * Asserts that a stage is currently open for edits.
 * Throws:
 *  - 404 NOT_FOUND if cycle or stage not found
 *  - 409 CYCLE_LOCKED if cycle is locked or marked as baseline
 *  - 409 STAGE_BLOCKED if upstream stages are not completed
 *  - 409 STAGE_NOT_OPEN if stage status is NOT 'IN_PROGRESS' or 'REOPENED'
 *
 * @param {number|string} cycleId
 * @param {string} stageKey
 * @returns {Promise<{ cycle: object, stage: object }>}
 */
async function assertEditable(cycleId, stageKey) {
  const { PlanCycle, PlanStageState } = require('../../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    error.code = 'NOT_FOUND';
    throw error;
  }

  // Legacy cycle (workflow_version = 1) is not gated by stage machine
  if (cycle.workflow_version === 1) {
    if (cycle.status === 'LOCKED' || cycle.is_baseline) {
      const error = new Error('Cycle is locked or baseline — modifications not permitted');
      error.status = 409;
      error.code = 'CYCLE_LOCKED';
      throw error;
    }
    return { cycle, stage: null };
  }

  if (cycle.status === 'LOCKED' || cycle.is_baseline) {
    const error = new Error('Cycle is locked or baseline — modifications not permitted');
    error.status = 409;
    error.code = 'CYCLE_LOCKED';
    throw error;
  }

  const allStages = await PlanStageState.findAll({ where: { cycle_id: cycleId } });
  const stage = allStages.find(s => s.stage_key === stageKey);

  if (!stage) {
    const error = new Error(`Stage "${stageKey}" not found for cycle ${cycleId}`);
    error.status = 404;
    error.code = 'NOT_FOUND';
    throw error;
  }

  if (['ALLOCATION', 'COURSE_REVIEW'].includes(stageKey) && isDemandFrozen(allStages)) {
    const error = new Error('Student Electives is complete and demand is frozen. Reopen Student Electives before changing Allocate data.');
    error.status = 409;
    error.code = 'STAGE_LOCKED';
    throw error;
  }

  // Upstream gating check
  const upstreams = STAGE_UPSTREAM_MAP[stageKey] || [];
  if (upstreams.length > 0) {
    const check = canCompleteStage(stageKey, allStages);
    if (!check.allowed) {
      const error = new Error(`Cannot edit "${stageKey}" because upstream dependencies are incomplete: ${check.reason}`);
      error.status = 409;
      error.code = 'STAGE_BLOCKED';
      throw error;
    }
  }

  // Must be currently IN_PROGRESS or REOPENED
  if (stage.status !== 'IN_PROGRESS' && stage.status !== 'REOPENED') {
    const error = new Error(
      `Stage "${stageKey}" is ${stage.status}. It must be IN_PROGRESS or REOPENED to accept modifications.`
    );
    error.status = 409;
    error.code = 'STAGE_NOT_OPEN';
    throw error;
  }

  return { cycle, stage };
}

/**
 * True when demand is frozen for sectioning: Student Electives is COMPLETED (completing it freezes demand).
 * A COMPLETED legacy CAPACITY row (cycles finished before the Capacity stage was retired) also counts,
 * unless Student Electives has since been explicitly reopened.
 *
 * @param {Array<{stage_key: string, status: string}>} stageRows
 */
function isDemandFrozen(stageRows) {
  const status = key => (stageRows.find(s => s.stage_key === key) || {}).status;
  const electives = status('ELECTIVES');
  if (electives === 'COMPLETED') return true;
  if (electives === 'REOPENED') return false;
  return status('CAPACITY') === 'COMPLETED';
}

/**
 * Asserts that demand is frozen (Student Electives COMPLETED) before downstream edits (sectioning, faculty, final)
 * can mutate plan offerings, sections, or assignments.
 *
 * @param {number|string} cycleId
 */
async function assertDemandFrozen(cycleId, { transaction } = {}) {
  const { PlanCycle, PlanStageState } = require('../../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId, { transaction });
  if (!cycle || cycle.workflow_version === 1) return;

  const stages = await PlanStageState.findAll({
    where: { cycle_id: cycleId, stage_key: ['ELECTIVES', 'CAPACITY'] },
    transaction,
    ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });

  if (!isDemandFrozen(stages)) {
    const error = new Error('Student Electives must be COMPLETED (this freezes demand) before downstream modifications are allowed');
    error.status = 409;
    error.http = 409;
    error.code = 'STAGE_BLOCKED';
    throw error;
  }
}

module.exports = {
  assertEditable,
  assertDemandFrozen,
  // Kept so existing call sites keep working; same gate.
  assertCapacityCompleted: assertDemandFrozen,
  isDemandFrozen,
};
