// server/workers/planning/sectioningHandler.js
'use strict';

const { register } = require('./registry');
const proxy = require('../../service/planning/rustPlanningProxy');
const { PlanCycle } = require('../../models/planning');

register('SECTIONING_APPLY', async (job) => {
  const { cycleId, mode, offering_ids, batches, dry_run, user } = job.data;

  const res = await proxy.apply({
    cycle_id: cycleId,
    mode: mode || 'FILL_MISSING',
    offering_ids: offering_ids || null,
    batches: batches || null,
    dry_run: dry_run === true,
    user_id: user?.userId || null,
  });

  // Advance cycle state from DEMAND_READY to SECTIONED if sections were generated
  if (!dry_run && res.offerings_processed > 0) {
    const cycle = await PlanCycle.findByPk(cycleId);
    if (cycle && cycle.status === 'DEMAND_READY') {
      await cycle.update({ status: 'SECTIONED' });
      console.log(`[sectioningHandler] Cycle ${cycleId} status advanced to SECTIONED`);
    }
  }

  return res;
});
