// server/controllers/planning/reviewController.js
'use strict';

const courseReviewService = require('../../../../service/planning/review/courseReviewService');

const reviewController = {
  /**
   * GET /api/planning/cycles/:id/review/courses
   */
  async getCourses(req, res) {
    try {
      const permissionGate = require('../../../../service/planning/permissionGate');
      permissionGate.assert(req, { action: 'COURSE_REVIEW_READ' });

      const cycleId = parseInt(req.params.id, 10);
      const result = await courseReviewService.getCourses(cycleId, req.query, req.planningScope);
      return res.json({ data: result });
    } catch (err) {
      console.error('[reviewController.getCourses]', err);
      const status = err.status || err.http || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * GET /api/planning/cycles/:id/review/summary
   */
  async getSummary(req, res) {
    try {
      const permissionGate = require('../../../../service/planning/permissionGate');
      permissionGate.assert(req, { action: 'COURSE_REVIEW_READ' });
      const cycleId = parseInt(req.params.id, 10);
      const result = await courseReviewService.getSummary(cycleId, req.query, req.planningScope);
      return res.json({ data: result });
    } catch (err) {
      console.error('[reviewController.getSummary]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/review/decisions
   */
  async setDecisions(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await courseReviewService.setDecisions(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[reviewController.setDecisions]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/review/projections
   */
  async setProjections(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await courseReviewService.setProjections(cycleId, req.body, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[reviewController.setProjections]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  /**
   * POST /api/planning/cycles/:id/review/projections/prefill
   */
  async prefillProjections(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const result = await courseReviewService.prefillProjections(cycleId, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[reviewController.prefillProjections]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },
};

module.exports = reviewController;
