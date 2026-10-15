// server/workers/planning/allocationHandler.js
'use strict';

const { register } = require('./registry');
const { runAllocation } = require('../../service/planning/allocation/allocationService');

register('ALLOCATION_RUN', async (job) => {
  return await runAllocation(job.data.cycleId, job.data.user, {
    jobId: job.id,
    onProgress: (p) => job.updateProgress(p),
  });
});
