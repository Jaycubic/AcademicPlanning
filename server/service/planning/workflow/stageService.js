// server/service/planning/workflow/stageService.js
'use strict';

const { STAGE_DEFINITIONS, STAGE_KEYS, STAGE_UPSTREAM_MAP } = require('./stageDefinitions');
const { logAudit } = require('../auditLogger');

/**
 * Pure function: computes whether stages are blocked or stale based on current state.
 *
 * A stage is:
 * - is_blocked: true if any of its upstream dependencies is NOT 'COMPLETED'
 * - is_stale: true if any upstream dependency has a data_version greater than what was
 *   captured in upstream_versions when this stage was completed/worked on.
 *
 * @param {Array<object>} stageRows - Raw or plain objects from plan_stage_state
 * @param {object} [upstreamMap] - Custom or default STAGE_UPSTREAM_MAP
 * @returns {Array<object>} Enriched stages sorted by order
 */
function enrichStages(stageRows, upstreamMap = STAGE_UPSTREAM_MAP) {
  const stageMap = new Map();
  for (const s of stageRows) {
    const raw = typeof s.toJSON === 'function' ? s.toJSON() : s;
    stageMap.set(raw.stage_key, raw);
  }

  // Build version lookup map for all stages
  const versionMap = new Map();
  for (const [key, s] of stageMap.entries()) {
    versionMap.set(key, s.data_version || 0);
  }

  return STAGE_DEFINITIONS.map(def => {
    const existing = stageMap.get(def.key) || {
      stage_key: def.key,
      status: 'NOT_STARTED',
      data_version: 0,
      upstream_versions: {},
    };

    const upstreams = upstreamMap[def.key] || [];

    // Blocked check: any upstream stage NOT completed?
    let isBlocked = false;
    for (const upKey of upstreams) {
      const upStage = stageMap.get(upKey);
      if (!upStage || upStage.status !== 'COMPLETED') {
        isBlocked = true;
        break;
      }
    }

    // Stale check: has any upstream stage moved to a newer data_version?
    let isStale = false;
    if (existing.status !== 'NOT_STARTED') {
      const captured = existing.upstream_versions || {};
      for (const upKey of upstreams) {
        const currentVersion = versionMap.get(upKey) || 0;
        const capturedVersion = captured[upKey] !== undefined ? captured[upKey] : 0;
        if (currentVersion > capturedVersion) {
          isStale = true;
          break;
        }
      }
    }

    return {
      ...existing,
      label: def.label,
      order: def.order,
      upstream: def.upstream,
      owns: def.owns,
      is_blocked: isBlocked,
      is_stale: isStale,
    };
  });
}

/**
 * Pure function: computes which stages are stale.
 * Returns map of stage_key -> boolean isStale.
 */
function computeStale(stageRows, upstreamMap = STAGE_UPSTREAM_MAP) {
  const enriched = enrichStages(stageRows, upstreamMap);
  const result = {};
  for (const s of enriched) {
    result[s.stage_key] = s.is_stale;
  }
  return result;
}

/**
 * Pure function: checks if a stage can be completed.
 * Returns { allowed: boolean, reason?: string }
 */
function canCompleteStage(stageKey, stageRows, upstreamMap = STAGE_UPSTREAM_MAP) {
  const stageMap = new Map(stageRows.map(s => [s.stage_key, s]));
  const upstreams = upstreamMap[stageKey] || [];

  for (const upKey of upstreams) {
    const upStage = stageMap.get(upKey);
    if (!upStage || upStage.status !== 'COMPLETED') {
      return {
        allowed: false,
        reason: `Upstream stage "${upKey}" must be COMPLETED before completing "${stageKey}".`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Ensures all 9 stages exist for a given cycle.
 */
async function ensureStagesInitialized(cycleId, tx = null) {
  const { PlanStageState } = require('../../models/planning');

  const existing = await PlanStageState.findAll({
    where: { cycle_id: cycleId },
    transaction: tx,
  });

  const existingKeys = new Set(existing.map(s => s.stage_key));
  const missing = STAGE_KEYS.filter(k => !existingKeys.has(k));

  if (missing.length > 0) {
    const toInsert = missing.map(stage_key => ({
      cycle_id: cycleId,
      stage_key,
      status: 'NOT_STARTED',
      data_version: 0,
      upstream_versions: {},
    }));

    await PlanStageState.bulkCreate(toInsert, { transaction: tx, ignoreDuplicates: true });
  }

  return await PlanStageState.findAll({
    where: { cycle_id: cycleId },
    transaction: tx,
  });
}

/**
 * Fetches all stages for a cycle, enriched with definition metadata, is_blocked, and is_stale.
 */
async function getStages(cycleId) {
  const { PlanCycle } = require('../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    error.code = 'NOT_FOUND';
    throw error;
  }

  const stageRows = await ensureStagesInitialized(cycleId);
  return enrichStages(stageRows);
}

/**
 * Starts a stage (transitions NOT_STARTED -> IN_PROGRESS).
 */
async function startStage(cycleId, stageKey, user) {
  const { PlanCycle, PlanStageState } = require('../../models/planning');

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    error.code = 'NOT_FOUND';
    throw error;
  }

  if (cycle.status === 'LOCKED' || cycle.is_baseline) {
    const error = new Error('Cycle is locked or baseline — modifications not permitted');
    error.status = 409;
    error.code = 'CYCLE_LOCKED';
    throw error;
  }

  const allStages = await ensureStagesInitialized(cycleId);
  const check = canCompleteStage(stageKey, allStages);
  if (!check.allowed && (STAGE_UPSTREAM_MAP[stageKey] || []).length > 0) {
    const error = new Error(check.reason);
    error.status = 409;
    error.code = 'STAGE_BLOCKED';
    throw error;
  }

  const stage = allStages.find(s => s.stage_key === stageKey);
  const before = stage ? stage.toJSON() : null;

  if (stage && stage.status === 'NOT_STARTED') {
    stage.status = 'IN_PROGRESS';
    stage.started_at = new Date();
    stage.started_by = user?.userId ? parseInt(user.userId, 10) : (user?.id || null);
    stage.updated_at = new Date();
    await stage.save();

    await logAudit({
      cycleId,
      entity: 'STAGE',
      entityId: stage.id,
      action: 'TRANSITION',
      before,
      after: stage.toJSON(),
      user,
    });
  }

  return await getStages(cycleId);
}

/**
 * Completes a stage (transitions to COMPLETED, snapshotting upstream versions).
 */
async function completeStage(cycleId, stageKey, user, { note = '' } = {}) {
  const { PlanCycle, PlanStageState } = require('../../models/planning');

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    error.code = 'NOT_FOUND';
    throw error;
  }

  if (cycle.status === 'LOCKED' || cycle.is_baseline) {
    const error = new Error('Cycle is locked or baseline — modifications not permitted');
    error.status = 409;
    error.code = 'CYCLE_LOCKED';
    throw error;
  }

  const allStages = await ensureStagesInitialized(cycleId);
  const check = canCompleteStage(stageKey, allStages);
  if (!check.allowed) {
    const error = new Error(check.reason);
    error.status = 409;
    error.code = 'STAGE_BLOCKED';
    throw error;
  }

  // Snapshot current versions of all upstream dependencies
  const upstreams = STAGE_UPSTREAM_MAP[stageKey] || [];
  const upstreamVersions = {};
  for (const upKey of upstreams) {
    const upStage = allStages.find(s => s.stage_key === upKey);
    upstreamVersions[upKey] = upStage ? upStage.data_version : 0;
  }

  const stage = allStages.find(s => s.stage_key === stageKey);
  const before = stage ? stage.toJSON() : null;

  stage.status = 'COMPLETED';
  stage.upstream_versions = upstreamVersions;
  stage.completed_at = new Date();
  stage.completed_by = user?.userId ? parseInt(user.userId, 10) : (user?.id || null);
  if (note) stage.note = note.trim();
  stage.updated_at = new Date();
  await stage.save();

  await logAudit({
    cycleId,
    entity: 'STAGE',
    entityId: stage.id,
    action: 'TRANSITION',
    before,
    after: stage.toJSON(),
    user,
  });

  return await getStages(cycleId);
}

/**
 * Reopens a stage (transitions to REOPENED, bumping data_version, audit logged).
 */
async function reopenStage(cycleId, stageKey, user, { reason } = {}) {
  if (!reason || !String(reason).trim()) {
    const error = new Error('A reason is mandatory when reopening a completed stage');
    error.status = 400;
    error.code = 'REOPEN_REASON_REQUIRED';
    throw error;
  }

  const { PlanCycle, PlanStageState } = require('../../models/planning');

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const error = new Error(`Cycle ${cycleId} not found`);
    error.status = 404;
    error.code = 'NOT_FOUND';
    throw error;
  }

  if (cycle.status === 'LOCKED' || cycle.is_baseline) {
    const error = new Error('Cycle is locked or baseline — modifications not permitted');
    error.status = 409;
    error.code = 'CYCLE_LOCKED';
    throw error;
  }

  const allStages = await ensureStagesInitialized(cycleId);
  const stage = allStages.find(s => s.stage_key === stageKey);
  if (!stage) {
    const error = new Error(`Stage ${stageKey} not found for cycle ${cycleId}`);
    error.status = 404;
    error.code = 'NOT_FOUND';
    throw error;
  }

  const before = stage.toJSON();

  stage.status = 'REOPENED';
  stage.reopened_at = new Date();
  stage.reopened_by = user?.userId ? parseInt(user.userId, 10) : (user?.id || null);
  stage.note = String(reason).trim();
  stage.data_version = (stage.data_version || 0) + 1; // Bump version so downstream stages become stale
  stage.updated_at = new Date();
  await stage.save();

  await logAudit({
    cycleId,
    entity: 'STAGE',
    entityId: stage.id,
    action: 'REOPEN',
    before,
    after: stage.toJSON(),
    user,
  });

  return await getStages(cycleId);
}

/**
 * Bumps data_version on a stage when data owned by this stage is mutated.
 */
async function bumpVersion(cycleId, stageKey, tx = null) {
  const { PlanStageState } = require('../../models/planning');
  const stage = await PlanStageState.findOne({
    where: { cycle_id: cycleId, stage_key: stageKey },
    transaction: tx,
  });

  if (stage) {
    stage.data_version = (stage.data_version || 0) + 1;
    stage.updated_at = new Date();
    await stage.save({ transaction: tx });
    return stage.data_version;
  }

  return 0;
}

module.exports = {
  enrichStages,
  computeStale,
  canCompleteStage,
  ensureStagesInitialized,
  getStages,
  startStage,
  completeStage,
  reopenStage,
  bumpVersion,
};
