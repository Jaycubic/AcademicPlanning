// server/controllers/planning/generationController.js
'use strict';

const sequelize = require('../../../../config/connection');
const { QueryTypes } = require('sequelize');
const { PlanCycle } = require('../../../../models/planning');
const { generatePlan } = require('../../../../service/planning/generation/planningGenerationOrchestrator');
const {
  normalizeGenerationRequest,
  validateGenerationOptions,
} = require('../../../../service/planning/contracts/generationRequest');
const {
  createGenerationError,
  httpStatusForGenerationError,
  formatErrorEnvelope,
  PlanningGenerationError,
} = require('../../../../service/planning/generation/generationErrors');
const { runPreflight } = require('../../../../service/planning/preflightService');
const { getCycleAcademicYear } = require('../../../../service/planning/planningConfig');

const generationController = {
  /**
   * POST /api/planning/cycles/:id/generate
   * Executes synchronous, direct plan generation.
   * Returns HTTP 200 with plan summary on success, or structured error envelope on failure.
   */
  async generate(req, res) {
    const requestId = req.id || req.headers['x-request-id'] || null;

    try {
      const cycleId = parseInt(req.params.id, 10);
      if (!cycleId || Number.isNaN(cycleId)) {
        const err = createGenerationError('PLANNING_INVALID_OPTIONS', 'Invalid cycle ID supplied in route.');
        return res.status(err.status).json(formatErrorEnvelope(err, requestId));
      }

      // 1. Normalize and validate options upfront
      const normalized = normalizeGenerationRequest(req.body, cycleId);
      const validationErrors = validateGenerationOptions(normalized.options);
      if (validationErrors.length > 0) {
        const err = createGenerationError(
          'PLANNING_INVALID_OPTIONS',
          'Validation failed for generation options.',
          { errors: validationErrors }
        );
        return res.status(err.status).json(formatErrorEnvelope(err, requestId));
      }

      // 2. Preflight validation check (Phase 2 / Defect D6)
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        const err = createGenerationError('CYCLE_NOT_FOUND', `Cycle ${cycleId} not found.`);
        return res.status(err.status).json(formatErrorEnvelope(err, requestId));
      }
      if (!normalized.options.force) {
        const preflight = await runPreflight(cycle);
        if (!preflight.ok) {
          const err = createGenerationError(
            'PREFLIGHT_BLOCKED',
            `Preflight failed with ${preflight.blockers.length} blocker(s): ${preflight.blockers.map(b => b.message).join(' ')}. Pass force=true to proceed anyway.`,
            { blockers: preflight.blockers, warnings: preflight.warnings }
          );
          return res.status(err.status).json(formatErrorEnvelope(err, requestId));
        }
      }

      // 3. Invoke orchestrator
      const response = await generatePlan({
        cycleId,
        actor: req.user,
        requestId,
        options: normalized.options,
      });

      // Synchronous completion returns 200 (not 202)
      return res.status(200).json(response);
    } catch (err) {
      console.error('[generationController.generate]', err.code || err.name, err.message, JSON.stringify(err.details || {}, null, 2));
      const status = err.status || httpStatusForGenerationError(err.code);
      return res.status(status).json(formatErrorEnvelope(err, requestId));
    }
  },

  /**
   * GET /api/planning/cycles/:id/generation-readiness
   * Lightweight preflight check that tells the UI whether generation can start.
   * Strictly read-only; does not mutate any state.
   */
  async getGenerationReadiness(req, res) {
    const requestId = req.id || req.headers['x-request-id'] || null;

    try {
      const cycleId = parseInt(req.params.id, 10);
      if (!cycleId || Number.isNaN(cycleId)) {
        const err = createGenerationError('PLANNING_INVALID_OPTIONS', 'Invalid cycle ID');
        return res.status(err.status).json(formatErrorEnvelope(err, requestId));
      }

      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        const err = createGenerationError('CYCLE_NOT_FOUND', `Cycle ${cycleId} not found.`);
        return res.status(err.status).json(formatErrorEnvelope(err, requestId));
      }

      const reasons = [];
      const warnings = [];

      // Check lock state
      if (cycle.status === 'LOCKED') {
        reasons.push('Cycle is locked and cannot be modified.');
      } else if (cycle.status === 'UNDER_REVIEW') {
        reasons.push('Cycle is under review and cannot be modified.');
      }

      // If already generated, note force flag requirement
      if (cycle.status !== 'DRAFT') {
        warnings.push(`Cycle already has status "${cycle.status}". Force regeneration is required.`);
      }

      // Check ledger course allocation data
      const targetAy = getCycleAcademicYear(cycle);
      try {
        const [ledgerCheck] = cycle.workflow_version === 2
          ? await sequelize.query(
              `SELECT COUNT(*) AS total FROM app.plan_allocation WHERE cycle_id = :cycleId`,
              { replacements: { cycleId: cycle.id }, type: QueryTypes.SELECT }
            )
          : await sequelize.query(
              `SELECT COUNT(*) AS total FROM app.annexurestudentcourses WHERE academic_year = :ay`,
              {
                replacements: { ay: targetAy },
                type: QueryTypes.SELECT,
              }
            );
        const totalRows = parseInt(ledgerCheck?.total || '0', 10);
        if (totalRows === 0) {
          reasons.push(
            cycle.workflow_version === 2
              ? `No student allocation rows found in plan_allocation for cycle ${cycle.id}. Run Allocation stage first.`
              : `No course allocation data found for "${targetAy}". Run Course Allocation first.`
          );
        }
      } catch (dbErr) {
        warnings.push(`Could not verify course allocation ledger count: ${dbErr.message}`);
      }

      const ready = reasons.length === 0;

      return res.status(200).json({
        data: {
          ready,
          cycle_id: cycle.id,
          reasons,
          warnings,
        },
        meta: {
          request_id: requestId,
        },
      });
    } catch (err) {
      console.error('[generationController.getGenerationReadiness]', err);
      const status = err.status || 500;
      return res.status(status).json(formatErrorEnvelope(err, requestId));
    }
  },
};

module.exports = generationController;
