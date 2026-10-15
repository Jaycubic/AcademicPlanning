// server/controllers/planning/stageController.js
'use strict';

const stageService = require('../../service/planning/workflow/stageService');
const { buildStageExportWorkbook } = require('../../service/planning/workflow/exportKit');
const { PlanCycle } = require('../../models/planning');

const stageController = {
  /**
   * GET /api/planning/cycles/:id/stages
   */
  async getStages(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const stages = await stageService.getStages(cycleId);
      return res.json({ data: stages });
    } catch (err) {
      const status = err.status || 500;
      return res.status(status).json({
        message: err.message,
        code: err.code || 'STAGE_ERROR',
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/stages/:key/start
   */
  async startStage(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const stageKey = String(req.params.key).toUpperCase();
      const stages = await stageService.startStage(cycleId, stageKey, req.user);
      return res.json({
        message: `Stage ${stageKey} started`,
        data: stages,
      });
    } catch (err) {
      const status = err.status || 500;
      return res.status(status).json({
        message: err.message,
        code: err.code || 'STAGE_ERROR',
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/stages/:key/complete
   */
  async completeStage(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const stageKey = String(req.params.key).toUpperCase();
      const { note } = req.body || {};
      const stages = await stageService.completeStage(cycleId, stageKey, req.user, { note });
      return res.json({
        message: `Stage ${stageKey} completed`,
        data: stages,
      });
    } catch (err) {
      const status = err.status || 500;
      return res.status(status).json({
        message: err.message,
        code: err.code || 'STAGE_ERROR',
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/stages/:key/reopen
   */
  async reopenStage(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const stageKey = String(req.params.key).toUpperCase();
      const { reason } = req.body || {};
      const stages = await stageService.reopenStage(cycleId, stageKey, req.user, { reason });
      return res.json({
        message: `Stage ${stageKey} reopened`,
        data: stages,
      });
    } catch (err) {
      const status = err.status || 500;
      return res.status(status).json({
        message: err.message,
        code: err.code || 'STAGE_ERROR',
      });
    }
  },

  /**
   * GET /api/planning/cycles/:id/stages/:key/export
   */
  async exportStage(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const stageKey = String(req.params.key).toUpperCase();

      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: `Cycle ${cycleId} not found`, code: 'NOT_FOUND' });
      }

      const wb = await buildStageExportWorkbook(stageKey, cycle, req.query, req.user);
      const buffer = await wb.xlsx.writeBuffer();

      const filename = `plan_${stageKey.toLowerCase()}_cycle_${cycleId}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(buffer);
    } catch (err) {
      const status = err.status || 500;
      return res.status(status).json({
        message: err.message,
        code: err.code || 'EXPORT_ERROR',
      });
    }
  },
};

module.exports = stageController;
