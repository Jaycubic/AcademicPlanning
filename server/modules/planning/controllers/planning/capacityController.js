// server/controllers/planning/capacityController.js
'use strict';

const capacityService = require('../../../../service/planning/capacity/capacityService');

const capacityController = {
  /**
   * GET /api/planning/cycles/:id/capacity/courses
   */
  async getCourses(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await capacityService.getCourses(cycleId, req.query);
      return res.json({ data: result });
    } catch (err) {
      console.error('[capacityController.getCourses]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * PUT /api/planning/cycles/:id/capacity/courses
   */
  async setCapacity(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await capacityService.setCapacity(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[capacityController.setCapacity]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/capacity/reconcile
   */
  async reconcile(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await capacityService.reconcile(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[capacityController.reconcile]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/capacity/bulk-reconcile
   */
  async bulkReconcile(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await capacityService.bulkReconcile(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[capacityController.bulkReconcile]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/capacity/unreconcile
   */
  async unreconcile(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await capacityService.unreconcile(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[capacityController.unreconcile]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * GET /api/planning/cycles/:id/capacity/summary
   */
  async getSummary(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await capacityService.getSummary(cycleId);
      return res.json({ data: result });
    } catch (err) {
      console.error('[capacityController.getSummary]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/capacity/freeze-demand
   */
  async freezeDemand(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await capacityService.freezeDemand(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[capacityController.freezeDemand]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },
};

module.exports = capacityController;
