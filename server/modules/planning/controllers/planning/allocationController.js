// server/controllers/planning/allocationController.js
'use strict';

const allocationService = require('../../../../service/planning/allocation/allocationService');
const { addPlanningJob } = require('../../../../queues/planningQueue');

const allocationController = {
  /**
   * POST /cycles/:id/allocation/run
   * Triggers background allocation job or runs synchronously if queue not available.
   */
  async runAllocation(req, res) {
    try {
      const cycleId = parseInt(req.params.id || req.body.cycleId, 10);

      // Attempt to enqueue BullMQ job; if Redis is unavailable, fallback to sync execution
      try {
        const job = await addPlanningJob('ALLOCATION_RUN', {
          cycleId,
          user: req.user,
        });
        return res.status(202).json({
          data: {
            message: 'Allocation job queued',
            jobId: job.id,
            status: 'QUEUED',
          },
        });
      } catch (queueErr) {
        console.warn('[allocationController] Redis unavailable, running in-process:', queueErr.message);
        const run = await allocationService.runAllocation(cycleId, req.user);
        return res.json({ data: run });
      }
    } catch (err) {
      console.error('[allocationController.runAllocation]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async getRuns(req, res) {
    try {
      const cycleId = parseInt(req.params.id || req.query.cycleId, 10);
      const runs = await allocationService.getRuns(cycleId);
      return res.json({ data: runs });
    } catch (err) {
      console.error('[allocationController.getRuns]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async getRun(req, res) {
    try {
      const cycleId = parseInt(req.params.id || req.query.cycleId, 10);
      const runId = parseInt(req.params.runId, 10);
      const run = await allocationService.getRun(cycleId, runId);
      return res.json({ data: run });
    } catch (err) {
      console.error('[allocationController.getRun]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async getRows(req, res) {
    try {
      const cycleId = parseInt(req.params.id || req.query.cycleId, 10);
      const result = await allocationService.getRows(cycleId, req.query);
      return res.json({ data: result });
    } catch (err) {
      console.error('[allocationController.getRows]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async getStudentAllocations(req, res) {
    try {
      const cycleId = parseInt(req.params.id || req.query.cycleId, 10);
      const studentId = req.params.studentId;
      const result = await allocationService.getStudentAllocations(cycleId, studentId);
      return res.json({ data: result });
    } catch (err) {
      console.error('[allocationController.getStudentAllocations]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async getConflicts(req, res) {
    try {
      const cycleId = parseInt(req.params.id || req.query.cycleId, 10);
      const result = await allocationService.getConflicts(cycleId, req.query);
      return res.json({ data: result });
    } catch (err) {
      console.error('[allocationController.getConflicts]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },

  async acknowledgeConflict(req, res) {
    try {
      const cycleId = parseInt(req.params.id || req.body.cycleId, 10);
      const allocationId = parseInt(req.params.allocationId || req.params.id, 10);
      const result = await allocationService.acknowledgeConflict(cycleId, allocationId, req.user);
      return res.json({ data: result });
    } catch (err) {
      console.error('[allocationController.acknowledgeConflict]', err);
      const status = err.status || 500;
      return res.status(status).json({ message: err.message, code: err.code });
    }
  },
};

module.exports = allocationController;
