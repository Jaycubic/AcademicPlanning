// server/controllers/planning/pipelineController.js
'use strict';

const { PlanCycle } = require('../../../../models/planning');
const { addPlanningJob, planningQueue } = require('../../../../queues/planningQueue');
const { runPreflight } = require('../../../../service/planning/preflightService');
const rustPlanningProxy = require('../../../../service/planning/rustPlanningProxy');
const cycleValidator = require('../../../../service/planning/cycleValidator');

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

      try {
        const runs = { ...(cycle.config?.runs || {}) };
        runs.preflight = {
          at: new Date().toISOString(),
          by: req.user?.userId || null,
          ok: Boolean(report.ok),
          blockers: (report.blockers || []).map((b) => b.code),
          ledger_rows: report.ledger?.rows || 0,
        };
        cycle.config = { ...cycle.config, runs };
        await cycle.save();
      } catch (saveErr) {
        console.warn('[pipelineController.preflight] Failed to cache preflight run:', saveErr.message);
      }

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
      if (cycle.workflow_version === 2) {
        return res.status(409).json({
          message: 'Workflow v2 demand is frozen in the Capacity stage. Use sectioning generation after freezing demand.',
          code: 'V2_DEMAND_FROZEN',
        });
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
      return res.status(err.status || 500).json({
        message: err.message || 'Failed to enqueue demand job',
        code: err.code || 'SERVER_ERROR',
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
      return res.status(err.status || 500).json({
        message: err.message || 'Failed to enqueue copy-forward job',
        code: err.code || 'SERVER_ERROR',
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
      return res.status(err.status || 500).json({
        message: err.message || 'Failed to enqueue workbook import job',
        code: err.code || 'SERVER_ERROR',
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
      const isCompleted = state === 'completed';
      const isFailed = state === 'failed';
      const status = isCompleted ? 'COMPLETED' : (isFailed ? 'FAILED' : (state === 'active' ? 'RUNNING' : 'PENDING'));
      const rawProgress = job.progress || 0;
      const progress = isCompleted ? 100 : Math.min(Math.max(Math.round(rawProgress), 0), 100);

      return res.json({
        data: {
          id: job.id,
          type: job.name,
          state,
          status,
          progress,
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

  // =========================================================================
  // PHASE 3 (Rust Sectioning Engine + Cycle Validation)
  // =========================================================================

  /**
   * POST /api/planning/cycles/:id/sections/generate
   * Enqueues SECTIONING_APPLY job.
   */
  async generateSections(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      const { mode, offering_ids, batches } = req.body || {};
      const allowed = ['DEMAND_READY', 'SECTIONED'];
      const hasOfferingIds = Array.isArray(offering_ids) && offering_ids.length > 0;
      if (!allowed.includes(cycle.status) && !(cycle.status === 'FACULTY_ENTRY' && hasOfferingIds)) {
        return res.status(409).json({
          message: `Cannot run sectioning on cycle in state "${cycle.status}". Allowed states: ${allowed.join(', ')}`,
          code: 'CYCLE_STATE',
        });
      }

      const job = await addPlanningJob('SECTIONING_APPLY', {
        cycleId,
        mode: mode || 'FILL_MISSING',
        offering_ids: offering_ids || null,
        batches: batches || null,
        dry_run: false,
        user: {
          userId: req.user?.userId,
          username: req.user?.username,
        },
      });

      return res.status(202).json({
        data: {
          jobId: job.id,
          type: 'SECTIONING_APPLY',
          cycleId,
        },
      });
    } catch (err) {
      console.error('[pipelineController.generateSections]', err);
      return res.status(err.status || 500).json({
        message: err.message || 'Failed to enqueue sectioning job',
        code: err.code || 'SERVER_ERROR',
        details: err.rustError || err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/sections/preview
   * Synchronous preview of sectioning calculation without persisting mutations.
   */
  async previewSections(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      const { mode, offering_ids, batches } = req.body || {};
      const previewResp = await rustPlanningProxy.apply({
        cycle_id: cycleId,
        mode: mode || 'FILL_MISSING',
        offering_ids: offering_ids || null,
        batches: batches || null,
        dry_run: true,
        user_id: req.user?.userId,
      });

      return res.json({ data: previewResp });
    } catch (err) {
      console.error('[pipelineController.previewSections]', err);
      return res.status(err.status || 500).json({
        message: err.message || 'Failed to generate section preview',
        code: err.code || 'SERVER_ERROR',
        details: err.rustError || err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/validate
   * Proxies cycle validation catalogue (V001..V012) to Rust engine.
   */
  async validateCycle(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ message: 'Cycle not found', code: 'CYCLE_NOT_FOUND' });
      }

      const { department_id, rules } = req.body || {};
      let report;
      try {
        report = await rustPlanningProxy.validate({
          cycle_id: cycleId,
          department_id: department_id || null,
          rules: rules || null,
        });
      } catch (rustErr) {
        console.warn(
          '[pipelineController.validateCycle] Rust validator unavailable, using Node.js validator fallback:',
          rustErr.message
        );
        report = await cycleValidator.validateCycle(cycleId, {
          department_id,
          rules,
        });
      }

      // Persist validate run
      try {
        const errorFindings = (report.findings || []).filter((f) => f.severity === 'ERROR');
        const runs = { ...(cycle.config?.runs || {}) };
        runs.validate = {
          at: new Date().toISOString(),
          counts: report.counts || {},
          error_rules: errorFindings.map((f) => f.rule || f.rule_id),
        };
        cycle.config = { ...cycle.config, runs };
        await cycle.save();
      } catch (saveErr) {
        console.warn('[pipelineController.validateCycle] Failed to cache validate run:', saveErr.message);
      }

      return res.json({ data: report });
    } catch (err) {
      console.error('[pipelineController.validateCycle]', err);

      return res.status(err.status || 500).json({
        message: err.message || 'Cycle validation failed',
        code: err.code || 'SERVER_ERROR',
        details: err.rustError || err.message,
      });
    }
  },

  /**
   * GET /api/planning/engine/health
   * Proxies health check to Rust planning microservice.
   */
  async getEngineHealth(req, res) {
    try {
      const health = await rustPlanningProxy.health();
      return res.json({ data: health });
    } catch (err) {
      console.error('[pipelineController.getEngineHealth]', err);
      return res.status(err.status || 502).json({
        message: err.message || 'Planning engine unreachable',
        code: err.code || 'RUST_DOWN',
        details: err.rustError || err.message,
      });
    }
  },
};

module.exports = pipelineController;
