// server/service/planning/editing/changeSetService.js
'use strict';

const crypto = require('crypto');
const { PlanAuditLog } = require('../../../models/planning');
const { logChangeSet } = require('../auditLogger');

/**
 * Creates a unique change set ID and metadata bundle for a planning mutation.
 * @param {object} params
 * @param {number} params.cycleId
 * @param {object} params.actor - req.user
 * @param {string} params.operationType
 * @param {string} [params.reason]
 * @param {object} [params.preview]
 * @param {object} [params.metadata]
 * @returns {{ changeSetId: string, timestamp: Date }}
 */
function createChangeSet({ cycleId, actor, operationType, reason, preview = {}, metadata = {} }) {
  const changeSetId = crypto.randomUUID();
  return {
    changeSetId,
    cycleId,
    actor,
    operationType,
    reason: reason || null,
    metadata: {
      ...metadata,
      preview_matched: preview?.matched_count || 0,
      preview_sample_size: preview?.sample?.length || 0,
    },
    timestamp: new Date(),
  };
}

/**
 * Finalizes and records the change set in the audit log.
 * @param {object} params
 * @param {number} params.cycleId
 * @param {string} params.changeSetId
 * @param {object} params.actor
 * @param {string} params.operationType
 * @param {string} [params.reason]
 * @param {number} params.affectedCount
 * @param {object} [params.metadata]
 * @param {object} [params.transaction]
 * @returns {Promise<void>}
 */
async function finalizeChangeSet({
  cycleId,
  changeSetId,
  actor,
  operationType,
  reason,
  affectedCount,
  metadata = {},
  transaction = null,
}) {
  await logChangeSet({
    cycleId,
    changeSetId,
    actor,
    operationType,
    reason,
    affectedCount,
    metadata,
    transaction,
  });
}

/**
 * Retrieves a change set by ID, including its associated row audit records.
 * @param {string} changeSetId
 * @returns {Promise<object|null>}
 */
async function getChangeSet(changeSetId) {
  if (!changeSetId) return null;

  // Header change set record
  const header = await PlanAuditLog.findOne({
    where: {
      entity: 'CHANGE_SET',
      entity_id: String(changeSetId),
    },
  });

  // Detailed row changes associated with this change set
  const rowChanges = await PlanAuditLog.findAll({
    where: {
      change_set_id: String(changeSetId),
      entity: ['SECTION', 'OFFERING'],
    },
    order: [['id', 'ASC']],
    limit: 1000,
  });

  if (!header && rowChanges.length === 0) {
    return null;
  }

  return {
    change_set_id: changeSetId,
    cycle_id: header?.cycle_id || (rowChanges[0]?.cycle_id ?? null),
    operation_type: header?.operation_type || header?.action || 'UNKNOWN',
    reason: header?.reason || null,
    username: header?.username || null,
    user_id: header?.user_id || null,
    created_at: header?.created_at || (rowChanges[0]?.created_at ?? null),
    affected_count: header?.after?.affected_count ?? rowChanges.length,
    metadata: header?.metadata || {},
    changes: rowChanges.map(r => ({
      id: r.id,
      entity: r.entity,
      entity_id: r.entity_id,
      action: r.action,
      before: r.before,
      after: r.after,
      created_at: r.created_at,
    })),
  };
}

/**
 * Lists change sets for a cycle, paginated.
 * @param {number} cycleId
 * @param {object} [options]
 * @param {number} [options.limit=50]
 * @param {number} [options.offset=0]
 * @returns {Promise<{ total: number, items: Array<object> }>}
 */
async function getChangeSets(cycleId, { limit = 50, offset = 0 } = {}) {
  const parsedCycleId = parseInt(cycleId, 10);
  const safeLimit = Math.min(Math.max(1, parseInt(limit, 10) || 50), 200);
  const safeOffset = Math.max(0, parseInt(offset, 10) || 0);

  const { count, rows } = await PlanAuditLog.findAndCountAll({
    where: {
      cycle_id: parsedCycleId,
      entity: 'CHANGE_SET',
    },
    order: [['created_at', 'DESC'], ['id', 'DESC']],
    limit: safeLimit,
    offset: safeOffset,
  });

  return {
    total: count,
    limit: safeLimit,
    offset: safeOffset,
    items: rows.map(r => ({
      change_set_id: r.change_set_id || r.entity_id,
      cycle_id: r.cycle_id,
      operation_type: r.operation_type || r.action,
      reason: r.reason,
      username: r.username,
      user_id: r.user_id,
      affected_count: r.after?.affected_count ?? 0,
      metadata: r.metadata,
      created_at: r.created_at,
    })),
  };
}

module.exports = {
  createChangeSet,
  finalizeChangeSet,
  getChangeSet,
  getChangeSets,
};
