// server/service/planning/generation/generationLock.js
'use strict';

const { QueryTypes } = require('sequelize');
const sequelize = require('../../../config/connection');
const { createGenerationError } = require('./generationErrors');

/**
 * Acquires a PostgreSQL transaction-scoped advisory lock for a planning cycle.
 *
 * Uses pg_try_advisory_xact_lock with hashtext('academic_planning_generate:' || cycleId).
 * Because it is transaction-scoped (_xact_), it automatically releases on COMMIT or ROLLBACK.
 * If another transaction holds the lock, this function immediately throws PLANNING_ALREADY_GENERATING (409).
 *
 * @param {import('sequelize').Transaction} transaction - Active Sequelize transaction
 * @param {number|string} cycleId - Cycle ID to lock
 * @returns {Promise<boolean>} Resolves to true when lock is successfully acquired
 */
async function acquireGenerationLock(transaction, cycleId) {
  if (!transaction) {
    throw new Error('acquireGenerationLock requires an active Sequelize transaction');
  }
  if (!cycleId) {
    throw new Error('acquireGenerationLock requires a valid cycleId');
  }

  const rows = await sequelize.query(
    `SELECT pg_try_advisory_xact_lock(hashtext('academic_planning_generate:' || :cycleId)) AS acquired;`,
    {
      replacements: { cycleId: String(cycleId) },
      type: QueryTypes.SELECT,
      transaction,
    }
  );

  const acquired = rows && rows[0] && (rows[0].acquired === true || rows[0].acquired === 't');
  if (!acquired) {
    throw createGenerationError(
      'PLANNING_ALREADY_GENERATING',
      `Another generation process is currently running for cycle ${cycleId}.`
    );
  }

  return true;
}

/**
 * Explicit release helper.
 * Because pg_*_xact_lock is transaction-scoped, it automatically releases upon commit or rollback.
 * This helper exists for explicit orchestrator lifecycle clarity.
 *
 * @param {import('sequelize').Transaction} [transaction]
 * @param {number|string} [cycleId]
 * @returns {Promise<boolean>}
 */
async function releaseGenerationLock(transaction, cycleId) {
  // No-op for transaction-scoped advisory locks; PostgreSQL releases them automatically.
  return true;
}

module.exports = {
  acquireGenerationLock,
  releaseGenerationLock,
};
