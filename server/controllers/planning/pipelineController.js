// server/controllers/planning/pipelineController.js
'use strict';

const { PlanCycle } = require('../../models/planning');
const { addPlanningJob, planningQueue } = require('../../queues/planningQueue');
const { runPreflight } = require('../../service/planning/preflightService');

const pipelineController = {
  // =========================================================================
  // PHASE 2 (Demand, Copy-Forward, XLSX Import, Jobs)
  // =========================================================================

  /**
   * POST /api/planning/cycles/:id/demand/preflight
   * Synchronous preflight check before running demand.
   */
  async preflight(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      const report = await runPreflight(cycle);
      return res.json({ data: report });
    } catch (err) {
      console.error('[pipelineController.preflight]', err);
      return res.status(500).json({
        message: 'Preflight check failed',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/demand/run
   * Enqueues DEMAND_RUN background job.
   */
  async enqueueDemand(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      const allowed = ['DRAFT', 'DEMAND_READY', 'SECTIONED'];
      if (!allowed.includes(cycle.status)) {
        return res.status(409).json({
          message: `Cannot run demand on cycle in state "${cycle.status}". Allowed states: ${allowed.join(', ')}`,
          code: 'CYCLE_STATE',
        });
      }

      const job = await addPlanningJob('DEMAND_RUN', {
        cycleId,
        user: {
          userId: req.user?.userId,
          username: req.user?.username,
        },
      });

      return res.status(202).json({
        data: {
          jobId: job.id,
          type: 'DEMAND_RUN',
          cycleId,
        },
      });
    } catch (err) {
      console.error('[pipelineController.enqueueDemand]', err);
      return res.status(500).json({
        message: 'Failed to enqueue demand job',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/copy-forward/run
   * Enqueues COPYFWD_RUN background job with options validation.
   */
  async enqueueCopyForward(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      if (cycle.status === 'LOCKED') {
        return res.status(409).json({
          message: 'Cannot run copy-forward on a locked cycle',
          code: 'CYCLE_LOCKED',
        });
      }

      const { source, source_cycle_id, source_academic_year, faculty, batches } = req.body || {};

      if (source && !['PRIOR_CYCLE', 'FOUNDATION_CORE_PLANNING'].includes(source)) {
        return res.status(400).json({
          message: 'source must be "PRIOR_CYCLE" or "FOUNDATION_CORE_PLANNING"',
          code: 'BAD_OPTS',
        });
      }

      if (faculty && !['NONE', 'REGULAR_ONLY', 'ALL'].includes(faculty)) {
        return res.status(400).json({
          message: 'faculty must be "NONE", "REGULAR_ONLY", or "ALL"',
          code: 'BAD_OPTS',
        });
      }

      if (batches !== undefined && batches !== null && !Array.isArray(batches)) {
        return res.status(400).json({
          message: 'batches must be an array of string batch names or null',
          code: 'BAD_OPTS',
        });
      }

      const job = await addPlanningJob('COPYFWD_RUN', {
        cycleId,
        opts: {
          source,
          source_cycle_id,
          source_academic_year,
          faculty,
          batches,
        },
        user: {
          userId: req.user?.userId,
          username: req.user?.username,
        },
      });

      return res.status(202).json({
        data: {
          jobId: job.id,
          type: 'COPYFWD_RUN',
          cycleId,
        },
      });
    } catch (err) {
      console.error('[pipelineController.enqueueCopyForward]', err);
      return res.status(500).json({
        message: 'Failed to enqueue copy-forward job',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/import/xlsx
   * Enqueues XLSX_IMPORT job for uploaded Excel workbook.
   */
  async enqueueXlsxImport(req, res) {
    try {
      if (!req.file) {
        return res.status(400).json({
          message: 'No file uploaded. Must be a .xlsx workbook under field "file".',
          code: 'FILE_REQUIRED',
        });
      }

      const { academic_year, as_baseline, annexure_academic_year } = req.body;
      if (!academic_year) {
        return res.status(400).json({
          message: 'academic_year is required',
          code: 'VALIDATION_ERROR',
        });
      }

      const isBaseline = as_baseline === 'true' || as_baseline === true;

      const job = await addPlanningJob('XLSX_IMPORT', {
        filePath: req.file.path,
        academicYear: academic_year,
        asBaseline: isBaseline,
        annexureAcademicYear: annexure_academic_year || null,
        user: {
          userId: req.user?.userId,
          username: req.user?.username,
        },
      });

      return res.status(202).json({
        data: {
          jobId: job.id,
          type: 'XLSX_IMPORT',
          asBaseline: isBaseline,
        },
      });
    } catch (err) {
      console.error('[pipelineController.enqueueXlsxImport]', err);
      return res.status(500).json({
        message: 'Failed to enqueue workbook import job',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },

  /**
   * GET /api/planning/jobs/:jobId
   * Retrieves BullMQ job status, progress, and result.
   */
  async getJob(req, res) {
    try {
      const { jobId } = req.params;
      const job = await planningQueue.getJob(jobId);

      if (!job) {
        return res.status(404).json({
          message: `Job ${jobId} not found`,
          code: 'JOB_NOT_FOUND',
        });
      }

      const state = await job.getState();

      return res.json({
        data: {
          id: job.id,
          type: job.name,
          state,
          progress: job.progress || 0,
          result: job.returnvalue || null,
          failedReason: job.failedReason || null,
        },
      });
    } catch (err) {
      console.error('[pipelineController.getJob]', err);
      return res.status(500).json({
        message: 'Failed to fetch job status',
        code: 'SERVER_ERROR',
        details: err.message,
      });
    }
  },
};

module.exports = pipelineController;
