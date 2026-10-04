// server/service/planning/auditLogger.js
'use strict';

/**
 * Computes a shallow diff between before and after objects, returning only changed keys.
 * @param {object|null} before
 * @param {object|null} after
 * @returns {{ before: object, after: object }}
 */
function diff(before, after) {
  const b = before && typeof before === 'object' ? before : {};
  const a = after && typeof after === 'object' ? after : {};

  const allKeys = new Set([...Object.keys(b), ...Object.keys(a)]);
  const diffBefore = {};
  const diffAfter = {};

  for (const key of allKeys) {
    const valB = b[key];
    const valA = a[key];

    // Simple JSON comparison for values/objects/arrays
    if (JSON.stringify(valB) !== JSON.stringify(valA)) {
      if (key in b) diffBefore[key] = valB;
      if (key in a) diffAfter[key] = valA;
    }
  }

  return { before: diffBefore, after: diffAfter };
}

/**
 * Logs an audit event into app.plan_audit_log.
 * Swallows errors and logs to console.error so business flow is never broken.
 * @param {object} params
 * @param {number} [params.cycleId]
 * @param {string} params.entity - e.g. 'CYCLE', 'OFFERING', 'SECTION', 'POLICY'
 * @param {string|number} [params.entityId] - ID of modified record
 * @param {string} params.action - e.g. 'CREATE', 'UPDATE', 'DELETE', 'TRANSITION'
 * @param {object} [params.before] - state before mutation
 * @param {object} [params.after] - state after mutation
 * @param {object} [params.user] - req.user object ({ userId, username })
 */
async function logAudit({ cycleId, entity, entityId, action, before, after, user }) {
  try {
    // Lazily require model to prevent circular dependencies
    const PlanAuditLog = require('../../models/planning/PlanAuditLog');

    const userId = user?.userId ? parseInt(user.userId, 10) : null;
    const username = user?.username ? String(user.username) : (user?.name || null);

    let diffBefore = before || null;
    let diffAfter = after || null;

    if (before && after && typeof before === 'object' && typeof after === 'object') {
      const d = diff(before, after);
      diffBefore = d.before;
      diffAfter = d.after;
    }

    await PlanAuditLog.create({
      cycle_id: cycleId || null,
      entity: String(entity || 'UNKNOWN'),
      entity_id: entityId !== undefined && entityId !== null ? String(entityId) : null,
      action: String(action || 'UNKNOWN'),
      before: diffBefore,
      after: diffAfter,
      user_id: isNaN(userId) ? null : userId,
      username: username,
    });
  } catch (err) {
    console.error('[PlanAuditLog] Failed to write audit log:', err.message);
  }
}

module.exports = {
  logAudit,
  diff,
};
