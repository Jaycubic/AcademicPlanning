// server/workers/planning/allocationHandler.js
'use strict';

const { register } = require('./registry');
const { runAllocation } = require('../../service/planning/allocation/allocationService');
const sequelize = require('../../config/connection');
const { QueryTypes } = require('sequelize');

register('ALLOCATION_RUN', async (job) => {
  const cycleId = job.data.cycleId;

  // Phase 12B Concurrency: acquire transactional advisory lock on cycleId
  const t = await sequelize.transaction();
  try {
    const [lockRes] = await sequelize.query(
      `SELECT pg_try_advisory_xact_lock(:cycleId) AS locked`,
      {
        replacements: { cycleId },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    if (!lockRes || !lockRes.locked) {
      await t.rollback();
      const err = new Error(`Could not acquire advisory lock for cycle ${cycleId}: allocation run already executing.`);
      err.code = 'CONCURRENT_ALLOCATION_RUN';
      throw err;
    }

    const result = await runAllocation(cycleId, job.data.user, {
      jobId: job.id,
      onProgress: (p) => job.updateProgress(p),
      transaction: t,
    });

    await t.commit();
    return result;
  } catch (err) {
    try { await t.rollback(); } catch (_) {}
    throw err;
  }
});
