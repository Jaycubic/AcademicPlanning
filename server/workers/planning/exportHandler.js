// server/workers/planning/exportHandler.js
'use strict';

const crypto = require('crypto');
const { register } = require('./registry');
const { PlanCycle } = require('../../models/planning');
const { buildPlanningWorkbook } = require('../../service/planning/reports/xlsxExporter');
const { saveExport } = require('../../service/planning/reports/exportStore');

register('EXPORT_XLSX', async (job) => {
  const {
    cycleId,
    scope = 'FULL',
    department_ids = null,
    user = null,
  } = job.data;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    throw new Error(`Cycle ${cycleId} not found`);
  }

  const ayClean = (cycle.academic_year || 'AY_Plan').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `Academic_Planning_${ayClean}.xlsx`;

  await job.updateProgress(5);

  const workbook = await buildPlanningWorkbook(cycleId, {
    scope,
    department_ids,
    onProgress: async (percent, msg) => {
      try {
        await job.updateProgress(percent);
      } catch {
        /* progress update best effort */
      }
    },
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const fileId = crypto.randomUUID();

  const saved = await saveExport(fileId, Buffer.from(buffer), {
    cycle_id: cycleId,
    user_id: user?.userId || null,
    username: user?.username || null,
    filename,
    scope,
  });

  return {
    file_id: fileId,
    filename,
    size_bytes: saved.sizeBytes,
    expires_at: saved.metadata.expires_at,
  };
});
