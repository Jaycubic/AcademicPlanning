// server/workers/planning/demandHandler.js
'use strict';

const { register } = require('./registry');
const { runDemand } = require('../../service/planning/demandService');
const { runCopyForward } = require('../../service/planning/copyForwardService');
const { importPlanWorkbook } = require('../../service/planning/xlsxImportService');

register('DEMAND_RUN', async (job) => {
  return await runDemand(job.data.cycleId, {
    user: job.data.user,
    onProgress: (p) => job.updateProgress(p),
  });
});

register('COPYFWD_RUN', async (job) => {
  return await runCopyForward(job.data.cycleId, job.data.opts, {
    user: job.data.user,
    onProgress: (p) => job.updateProgress(p),
  });
});

register('XLSX_IMPORT', async (job) => {
  return await importPlanWorkbook({
    ...job.data,
    user: job.data.user,
  });
});
