'use strict';
// Wipes one cycle's allocation rows and run history. Allocation keeps "core rows are never removed", so rows left by an
// old run survive every re-run; cleaning first gives a run that reflects today's students and Annexure only.
// `db` is anything with Sequelize's query(sql, { replacements }) (the connection, or a transaction-bound wrapper).

async function cleanAllocation(db, cycleId) {
  if (!Number.isInteger(cycleId) || cycleId <= 0) throw new Error(`cleanAllocation needs a positive integer cycle id, got ${cycleId}`);
  const replacements = { cycleId };
  const rowCount = (res) => (res && res[1] && res[1].rowCount) || 0;

  const allocationRows = rowCount(await db.query('DELETE FROM app.plan_allocation WHERE cycle_id = :cycleId', { replacements }));
  const runs = rowCount(await db.query('DELETE FROM app.plan_allocation_run WHERE cycle_id = :cycleId', { replacements }));
  return { cycleId, allocationRows, runs };
}

module.exports = { cleanAllocation };
