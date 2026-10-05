// server/service/planning/guide/pipelineRunner.js
'use strict';

const { PlanCycle } = require('../../../models/planning');
const { redisConnection } = require('../../../queues/planningQueue');
const { runPreflight } = require('../preflightService');
const { runDemand } = require('../demandService');
const { runCopyForward } = require('../copyForwardService');
const rustPlanningProxy = require('../rustPlanningProxy');
const { getReadiness } = require('./readiness');
const { logAudit } = require('../auditLogger');

// In-memory fallback lock set if Redis connection is not ready
const localPipelineLocks = new Set();

/**
 * Acquires a concurrency lock for running the pipeline on a cycle.
 */
async function acquireLock(cycleId) {
  const lockKey = `planning:pipeline:${cycleId}`;
  try {
    const res = await redisConnection.set(lockKey, 'running', 'NX', 'EX', 1800);
    if (!res) {
      const err = new Error(`Pipeline already running for cycle ${cycleId}`);
      err.code = 'PIPELINE_RUNNING';
      err.status = 409;
      throw err;
    }
  } catch (err) {
    if (err.code === 'PIPELINE_RUNNING') throw err;
    // Redis unavailable, use local lock
    if (localPipelineLocks.has(cycleId)) {
      const lockErr = new Error(`Pipeline already running for cycle ${cycleId}`);
      lockErr.code = 'PIPELINE_RUNNING';
      lockErr.status = 409;
      throw lockErr;
    }
    localPipelineLocks.add(cycleId);
  }
}

/**
 * Releases concurrency lock.
 */
async function releaseLock(cycleId) {
  const lockKey = `planning:pipeline:${cycleId}`;
  try {
    await redisConnection.del(lockKey);
  } catch {
    /* ignore */
  }
  localPipelineLocks.delete(cycleId);
}

/**
 * Executes automatable front-half pipeline steps for a planning cycle.
 *
 * @param {number} cycleId
 * @param {object} body - { steps, copy_forward, sectioning_mode, stop_on }
 * @param {object} options - { user, onProgress }
 * @returns {Promise<object>} pipeline execution result
 */
async function run(cycleId, body = {}, { user, onProgress } = {}) {
  await acquireLock(cycleId);

  try {
    const cycle = await PlanCycle.findByPk(cycleId);
    if (!cycle) {
      const err = new Error(`Cycle ${cycleId} not found`);
      err.code = 'CYCLE_NOT_FOUND';
      err.status = 404;
      throw err;
    }

    // Guard cycle state: must be DRAFT, DEMAND_READY, or SECTIONED
    const allowedStates = ['DRAFT', 'DEMAND_READY', 'SECTIONED'];
    if (!allowedStates.includes(cycle.status)) {
      const err = new Error(
        `Cannot run pipeline on cycle in state "${cycle.status}". Allowed states: ${allowedStates.join(', ')}`
      );
      err.code = 'CYCLE_STATE';
      err.status = 409;
      throw err;
    }

    const ALL_STEPS = ['PREFLIGHT', 'DEMAND', 'COPY_FORWARD', 'SECTIONING', 'VALIDATE'];
    const requestedSteps = Array.isArray(body.steps) && body.steps.length > 0
      ? ALL_STEPS.filter((s) => body.steps.includes(s))
      : ALL_STEPS;

    const results = [];
    let overallState = 'DONE';
    const total = requestedSteps.length;

    for (let index = 0; index < total; index++) {
      const step = requestedSteps[index];
      const startMs = Date.now();

      if (onProgress) {
        onProgress({
          step,
          index: index + 1,
          total,
          state: 'RUNNING',
          summary: `Running ${step}...`,
        });
      }

      try {
        if (step === 'PREFLIGHT') {
          const preflight = await runPreflight(cycle);
          const duration_ms = Date.now() - startMs;

          // Update config.runs.preflight
          const runs = { ...(cycle.config?.runs || {}) };
          runs.preflight = {
            at: new Date().toISOString(),
            by: user?.userId || null,
            ok: Boolean(preflight.ok),
            blockers: (preflight.blockers || []).map((b) => b.code),
            ledger_rows: preflight.ledger?.rows || 0,
          };
          cycle.config = { ...cycle.config, runs };
          await cycle.save();

          if (!preflight.ok) {
            const stepResult = {
              step,
              state: 'BLOCKED',
              summary: `Preflight failed with ${preflight.blockers.length} blockers`,
              duration_ms,
              blockers: preflight.blockers,
              warnings: preflight.warnings || [],
            };
            results.push(stepResult);
            overallState = 'BLOCKED';

            if (onProgress) {
              onProgress({ step, index: index + 1, total, state: 'BLOCKED', summary: stepResult.summary });
            }
            break; // Stop immediately
          }

          const stepResult = {
            step,
            state: 'DONE',
            summary: `Preflight passed: ${preflight.eligible_batches?.length || 0} batches eligible`,
            duration_ms,
            warnings: preflight.warnings || [],
          };
          results.push(stepResult);

          if (onProgress) {
            onProgress({ step, index: index + 1, total, state: 'DONE', summary: stepResult.summary });
          }
        } else if (step === 'DEMAND') {
          const demandRes = await runDemand(cycleId, {
            user,
            onProgress: (p) => {
              if (onProgress) {
                onProgress({
                  step,
                  index: index + 1,
                  total,
                  state: 'RUNNING',
                  progress_pct: p,
                  summary: `Calculating demand (${p}%)...`,
                });
              }
            },
          });
          const duration_ms = Date.now() - startMs;
          await cycle.reload();

          const stepResult = {
            step,
            state: 'DONE',
            summary: `Demand calculated: ${demandRes.inserted || 0} created, ${demandRes.updated || 0} updated`,
            duration_ms,
            warnings: demandRes.warnings ? Object.keys(demandRes.warnings) : [],
          };
          results.push(stepResult);

          if (onProgress) {
            onProgress({ step, index: index + 1, total, state: 'DONE', summary: stepResult.summary });
          }
        } else if (step === 'COPY_FORWARD') {
          const copySource =
            body.copy_forward?.source || cycle.config?.start?.copy_forward?.source;
          const noPrior = !cycle.prior_cycle_id;

          if (copySource === 'NONE' || (!copySource && noPrior)) {
            const stepResult = {
              step,
              state: 'SKIPPED',
              summary: 'Skipped: no prior cycle or source is NONE',
              duration_ms: Date.now() - startMs,
              warnings: [],
            };
            results.push(stepResult);

            if (onProgress) {
              onProgress({ step, index: index + 1, total, state: 'SKIPPED', summary: stepResult.summary });
            }
          } else {
            const opts = body.copy_forward || {
              source: copySource || (cycle.prior_cycle_id ? 'PRIOR_CYCLE' : 'NONE'),
              faculty: cycle.config?.start?.copy_forward?.faculty || 'REGULAR_ONLY',
            };
            const cfRes = await runCopyForward(cycleId, opts, { user });
            const duration_ms = Date.now() - startMs;
            await cycle.reload();

            const stepResult = {
              step,
              state: 'DONE',
              summary: `Copied ${cfRes.offerings_copied || 0} offerings, ${cfRes.sections_copied || 0} sections`,
              duration_ms,
              warnings: cfRes.warnings || [],
            };
            results.push(stepResult);

            if (onProgress) {
              onProgress({ step, index: index + 1, total, state: 'DONE', summary: stepResult.summary });
            }
          }
        } else if (step === 'SECTIONING') {
          const mode = body.sectioning_mode || 'FILL_MISSING';
          const secRes = await rustPlanningProxy.apply({
            cycle_id: cycleId,
            mode,
            dry_run: false,
            user_id: user?.userId || null,
          });
          const duration_ms = Date.now() - startMs;

          // Advance status to SECTIONED if DEMAND_READY and sections created
          await cycle.reload();
          if (cycle.status === 'DEMAND_READY' && secRes.offerings_processed > 0) {
            cycle.status = 'SECTIONED';
          }

          // Persist sectioning run metadata
          const runs = { ...(cycle.config?.runs || {}) };
          runs.sectioning = {
            at: new Date().toISOString(),
            by: user?.userId || null,
            mode,
            summary: secRes,
          };
          cycle.config = { ...cycle.config, runs };
          await cycle.save();

          const stepResult = {
            step,
            state: 'DONE',
            summary: `Created sections for ${secRes.offerings_processed || 0} offerings (${secRes.sections_created || 0} sections)`,
            duration_ms,
            warnings: secRes.warnings || [],
          };
          results.push(stepResult);

          if (onProgress) {
            onProgress({ step, index: index + 1, total, state: 'DONE', summary: stepResult.summary });
          }
        } else if (step === 'VALIDATE') {
          const valRes = await rustPlanningProxy.validate({
            cycle_id: cycleId,
          });
          const duration_ms = Date.now() - startMs;
          const findings = valRes.findings || [];
          const errorFindings = findings.filter((f) => f.severity === 'ERROR');
          const warnFindings = findings.filter((f) => f.severity === 'WARN');

          // Persist validate run
          await cycle.reload();
          const runs = { ...(cycle.config?.runs || {}) };
          runs.validate = {
            at: new Date().toISOString(),
            counts: valRes.counts || {},
            error_rules: errorFindings.map((f) => f.rule_id),
          };
          cycle.config = { ...cycle.config, runs };
          await cycle.save();

          const hasErrors = errorFindings.length > 0;
          const stopOnWarn = body.stop_on === 'WARN';
          const hasIssues = hasErrors || (stopOnWarn && warnFindings.length > 0);

          const stepState = hasIssues ? 'NEEDS_ATTENTION' : 'DONE';
          if (hasIssues && overallState === 'DONE') {
            overallState = 'NEEDS_ATTENTION';
          }

          const stepResult = {
            step,
            state: stepState,
            summary: hasErrors
              ? `Validation found ${errorFindings.length} errors, ${warnFindings.length} warnings`
              : `Validation passed (${warnFindings.length} warnings)`,
            duration_ms,
            warnings: warnFindings.map((w) => `${w.rule_id}: ${w.message}`),
            errors: errorFindings.map((e) => `${e.rule_id}: ${e.message}`),
          };
          results.push(stepResult);

          if (onProgress) {
            onProgress({ step, index: index + 1, total, state: stepState, summary: stepResult.summary });
          }
        }
      } catch (stepErr) {
        const duration_ms = Date.now() - startMs;
        const isEngineDown =
          step === 'SECTIONING' &&
          (stepErr.code === 'RUST_DOWN' ||
            stepErr.code === 'ECONNREFUSED' ||
            /engine|unreachable/i.test(stepErr.message));

        const code = isEngineDown ? 'ENGINE_DOWN' : (stepErr.code || 'STEP_FAILED');
        const stepResult = {
          step,
          state: 'FAILED',
          code,
          summary: `${step} failed: ${stepErr.message}`,
          duration_ms,
          error: stepErr.message,
        };
        results.push(stepResult);
        overallState = 'FAILED';

        if (onProgress) {
          onProgress({ step, index: index + 1, total, state: 'FAILED', summary: stepResult.summary });
        }
        break; // Stop on failure
      }
    }

    // Persist final pipeline run record
    await cycle.reload();
    const runs = { ...(cycle.config?.runs || {}) };
    runs.pipeline = {
      at: new Date().toISOString(),
      by: user?.userId || null,
      state: overallState,
      steps: results,
    };
    cycle.config = { ...cycle.config, runs };
    await cycle.save();

    // Fetch updated readiness for next_step_key
    let nextStepKey = null;
    try {
      const rd = await getReadiness(cycleId, { user, scope: { is_admin: true } });
      nextStepKey = rd.next_step_key;
    } catch {
      /* fallback */
    }

    await logAudit({
      cycleId,
      entity: 'CYCLE',
      entityId: cycleId,
      action: 'PIPELINE_RUN',
      after: { state: overallState, steps: results.map((r) => ({ step: r.step, state: r.state })) },
      user,
    });

    return {
      state: overallState,
      steps: results,
      next_step_key: nextStepKey,
      cycle_status: cycle.status,
    };
  } finally {
    await releaseLock(cycleId);
  }
}

module.exports = {
  run,
};
