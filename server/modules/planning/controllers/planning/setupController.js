// server/controllers/planning/setupController.js
'use strict';

const setupService = require('../../../../service/planning/workflow/setupService');

const setupController = {
  /**
   * GET /api/planning/cycles/:id/setup
   */
  async getSetup(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      if (isNaN(cycleId)) {
        return res.status(400).json({ error: 'Invalid cycle ID', code: 'INVALID_ID' });
      }

      const data = await setupService.getSetup(cycleId);
      return res.json({ data });
    } catch (err) {
      console.error('[setupController.getSetup]', err);
      const status = err.status || 500;
      return res.status(status).json({
        error: err.message || 'Failed to fetch setup data',
        code: err.code || 'SETUP_FETCH_FAILED',
      });
    }
  },

  /**
   * PUT /api/planning/cycles/:id/setup
   */
  async updateSetup(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      if (isNaN(cycleId)) {
        return res.status(400).json({ error: 'Invalid cycle ID', code: 'INVALID_ID' });
      }

      const data = await setupService.saveSetup(cycleId, req.body || {}, req.user);
      return res.json({
        data,
        message: 'Setup configuration saved successfully',
      });
    } catch (err) {
      console.error('[setupController.updateSetup]', err);
      const status = err.status || (err.code === 'STAGE_NOT_OPEN' || err.code === 'CYCLE_LOCKED' ? 409 : 500);
      return res.status(status).json({
        error: err.message || 'Failed to update setup configuration',
        code: err.code || 'SETUP_UPDATE_FAILED',
      });
    }
  },
};

module.exports = setupController;
