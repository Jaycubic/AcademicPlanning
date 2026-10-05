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

  // Advance cycle state from DEMAND_READY to SECTIONED if sections were generated and persist run metadata
  if (!dry_run) {
    const cycle = await PlanCycle.findByPk(cycleId);
    if (cycle) {
      const updates = {};
      if (cycle.status === 'DEMAND_READY' && res.offerings_processed > 0) {
        updates.status = 'SECTIONED';
        console.log(`[sectioningHandler] Cycle ${cycleId} status advanced to SECTIONED`);
      }
      const runs = { ...(cycle.config?.runs || {}) };
      runs.sectioning = {
        at: new Date().toISOString(),
        by: user?.userId || null,
        mode: mode || 'FILL_MISSING',
        summary: res,
      };
      updates.config = { ...cycle.config, runs };
      await cycle.update(updates);
    }
  }

  return res;
});
