// server/controllers/planning/workflowController.js
'use strict';

const sequelize = require('../../../../config/connection');
const { PlanCycle, PlanSubmission, PlanOffering, PlanSection } = require('../../../../models/planning');
const Department = require('../../../../models/Department');
const School = require('../../../../models/School');
const Hod = require('../../../../models/Hod');
const User = require('../../../../models/User');
const permissionGate = require('../../../../service/planning/permissionGate');
const { computeCompleteness } = require('../../../../service/planning/completeness');
const { logAudit } = require('../../../../service/planning/auditLogger');
const rustPlanningProxy = require('../../../../service/planning/rustPlanningProxy');
const { addPlanningJob } = require('../../../../queues/planningQueue');
const { isActiveToken } = require('../../../../service/planning/activeFlag');
const { assertCapacityCompleted } = require('../../../../service/planning/workflow/stageGuard');

const workflowController = {
  /**
   * GET /api/planning/me/scope
   * Returns current user's resolved scope along with capability hints for UI.
   */
  async getScope(req, res) {
    try {
      const scope = req.planningScope || {
        is_admin: false,
        roles: [],
        email: '',
        schools: [],
        departments: [],
        warnings: ['UNAUTHENTICATED'],
      };

      const isAdmin = !!scope.is_admin;
      const hasHodDept = !!(scope.departments && scope.departments.some(d => d.is_hod));
      const hasDeanSchool = !!(
        (scope.schools && scope.schools.length > 0) ||
        (scope.departments && scope.departments.some(d => d.is_dean))
      );
      const anyPlanning = isAdmin || hasHodDept || hasDeanSchool || (scope.roles && scope.roles.length > 0);

      const can = {
        structure_edit: isAdmin,
        faculty_edit: isAdmin || hasHodDept || hasDeanSchool,
        submit: isAdmin || hasHodDept,
        review: isAdmin || hasDeanSchool,
        any_planning: anyPlanning,
      };

      return res.json({
        data: {
          ...scope,
          can,
        },
      });
    } catch (err) {
      console.error('[workflowController.getScope]', err);
      return res.status(500).json({
        code: 'SERVER_ERROR',
        message: 'Failed to retrieve planning scope',
        details: err.message,
      });
    }
  },

  /**
   * GET /api/planning/cycles/:id/submissions
   * Returns scoped submission rows with live completeness metrics and rollup counts.
   */
  async getSubmissions(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found` });
      }

      permissionGate.assert(req, { action: 'GRID_READ', cycle });

      const { school_id, status } = req.query;
      const scope = req.planningScope;
      const isAdmin = !!scope?.is_admin;

      // Determine which departments are visible to the caller
      let allowedDeptIds = null;
      if (!isAdmin) {
        allowedDeptIds = (scope?.departments || []).map(d => Number(d.id)).filter(id => !isNaN(id));
        if (allowedDeptIds.length === 0) {
          return res.json({
            data: [],
            meta: {
              all_submitted: false,
              all_approved: false,
              counts: { OPEN: 0, SUBMITTED: 0, RETURNED: 0, APPROVED: 0, NA: 0 },
            },
          });
        }
      }

      // Query plan_submission rows
      const submissionWhere = { cycle_id: cycle.id };
      if (allowedDeptIds) {
        submissionWhere.department_id = { [sequelize.Sequelize.Op.in]: allowedDeptIds };
      }
      if (status) {
        submissionWhere.status = status;
      }

      const submissions = await PlanSubmission.findAll({
        where: submissionWhere,
        include: [
          {
            model: Department,
            as: 'department',
            include: [{ model: School, as: 'school' }],
          },
        ],
        raw: false,
      });

      // Filter by school_id if passed
      let filteredSubmissions = submissions;
      if (school_id) {
        const sId = parseInt(school_id, 10);
        filteredSubmissions = filteredSubmissions.filter(sub => sub.department?.school_id === sId);
      }

      const deptIds = filteredSubmissions.map(s => s.department_id);

      // Compute live completeness for all visible departments
      const completenessMap = await computeCompleteness(cycle.id, deptIds);

      // Load active HOD names
      const hodRows = await Hod.findAll({
        where: { department_id: deptIds },
        attributes: ['department_id', 'name', 'active'],
        raw: true,
      });
      const hodMap = new Map();
      for (const h of hodRows) {
        if (isActiveToken(h.active) && !hodMap.has(h.department_id)) {
          hodMap.set(h.department_id, h.name);
        }
      }

      // Load submitter user names
      const userIds = filteredSubmissions.map(s => s.submitted_by).filter(Boolean);
      const userMap = new Map();
      if (userIds.length > 0) {
        const users = await User.findAll({
          where: {
            [sequelize.Sequelize.Op.or]: [
              { user_id: { [sequelize.Sequelize.Op.in]: userIds } },
              { id: { [sequelize.Sequelize.Op.in]: userIds } },
            ],
          },
          attributes: ['id', 'user_id', 'username'],
          raw: true,
        });
        for (const u of users) {
          if (u.user_id) userMap.set(u.user_id, u.username);
          if (u.id) userMap.set(u.id, u.username);
        }
      }

      // Build rows and rollup metrics
      let all_submitted = true;
      let all_approved = true;
      const counts = { OPEN: 0, SUBMITTED: 0, RETURNED: 0, APPROVED: 0, NA: 0 };

      const rows = filteredSubmissions.map(sub => {
        const dept = sub.department;
        const school = dept?.school;
        const completeness = completenessMap.get(sub.department_id) || {
          sections: 0,
          with_pf: 0,
          tbd_pf: 0,
          missing_pf: 0,
          credit_mismatch: 0,
          with_remark: 0,
          pct: 0,
        };
        const applicable = completeness.sections > 0;

        if (!applicable) {
          counts.NA++;
        } else {
          counts[sub.status] = (counts[sub.status] || 0) + 1;
          if (sub.status !== 'SUBMITTED' && sub.status !== 'APPROVED') {
            all_submitted = false;
          }
          if (sub.status !== 'APPROVED') {
            all_approved = false;
          }
        }

        return {
          department_id: sub.department_id,
          department: dept?.description || `Dept ${sub.department_id}`,
          school_id: dept?.school_id || null,
          school: school?.description || school?.code || null,
          status: sub.status,
          applicable,
          hod: { name: hodMap.get(sub.department_id) || null },
          dean: { name: school?.dean || null },
          submitted_at: sub.submitted_at,
          submitted_by_name: sub.submitted_by ? (userMap.get(sub.submitted_by) || `User ${sub.submitted_by}`) : null,
          reviewed_at: sub.reviewed_at,
          review_note: sub.review_note,
          completeness,
        };
      });

      // Sort by school description/code, then department description
      rows.sort((a, b) => {
        const schoolCompare = (a.school || '').localeCompare(b.school || '');
        if (schoolCompare !== 0) return schoolCompare;
        return (a.department || '').localeCompare(b.department || '');
      });

      return res.json({
        data: rows,
        meta: {
          all_submitted: rows.some(r => r.applicable) ? all_submitted : false,
          all_approved: rows.some(r => r.applicable) ? all_approved : false,
          counts,
        },
      });
    } catch (err) {
      console.error('[workflowController.getSubmissions]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({
        code: 'SERVER_ERROR',
        message: 'Failed to retrieve submissions',
        details: err.message,
      });
    }
  },

  /**
   * GET /api/planning/cycles/:id/submissions/:departmentId/findings
   * Proxies Rust validation service for a single department.
   */
  async getFindings(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const departmentId = parseInt(req.params.departmentId, 10);

      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found` });
      }

      permissionGate.assert(req, {
        action: 'GRID_READ',
        cycle,
        departmentId,
      });

      try {
        const report = await rustPlanningProxy.validate({
          cycle_id: cycle.id,
          department_id: departmentId,
        });

        return res.json({
          data: {
            counts: report?.counts || {},
            findings: report?.findings || [],
          },
        });
      } catch (rustErr) {
        console.error('[workflowController.getFindings] Rust proxy error:', rustErr.message);
        return res.status(502).json({
          code: 'ENGINE_DOWN',
          message: 'Sectioning engine offline',
          details: rustErr.message,
        });
      }
    } catch (err) {
      console.error('[workflowController.getFindings]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({
        code: 'SERVER_ERROR',
        message: 'Failed to retrieve department findings',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/submissions/:departmentId/submit
   * Submits department faculty assignments for Dean review.
   */
  async submit(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const cycleId = parseInt(req.params.id, 10);
      const departmentId = parseInt(req.params.departmentId, 10);
      const { note } = req.body || {};

      const cycle = await PlanCycle.findByPk(cycleId, { transaction });
      if (!cycle) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found` });
      }
      await assertCapacityCompleted(cycle.id, { transaction });

      const submission = await PlanSubmission.findOne({
        where: {
          cycle_id: cycle.id,
          department_id: departmentId,
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!submission) {
        await transaction.rollback();
        return res.status(404).json({
          code: 'NOT_FOUND',
          message: `Submission record for department ${departmentId} in cycle ${cycleId} not found`,
        });
      }

      permissionGate.assert(req, {
        action: 'SUBMIT',
        cycle,
        departmentId,
        submission,
      });

      // Idempotency check: already SUBMITTED -> return 200 without email
      if (submission.status === 'SUBMITTED') {
        await transaction.commit();
        return res.json({ data: submission });
      }

      if (submission.status === 'APPROVED') {
        await transaction.rollback();
        return res.status(409).json({
          code: 'SUBMISSION_STATE',
          message: 'Cannot submit an approved department plan.',
          details: { current: submission.status },
        });
      }

      // Run Rust validation to detect blocking ERROR findings
      const BLOCKING_RULES = new Set(['V004', 'V005', 'V007', 'V010', 'V011', 'V012']);
      if (cycle.config?.allow_tbd_on_submit === false) {
        BLOCKING_RULES.add('V006');
      }

      try {
        const valResp = await rustPlanningProxy.validate({
          cycle_id: cycle.id,
          department_id: departmentId,
        });

        const findings = valResp?.findings || [];
        const blockers = findings.filter(
          f => BLOCKING_RULES.has(f.rule) && (f.severity === 'ERROR' || f.level === 'ERROR')
        );

        if (blockers.length > 0) {
          await transaction.rollback();
          return res.status(422).json({
            code: 'SUBMIT_BLOCKED',
            message: 'Submission blocked by validation findings',
            details: { findings: blockers },
          });
        }
      } catch (proxyErr) {
        console.warn('[workflowController.submit] Rust validate check error:', proxyErr.message);
        // Continue if engine is down or returns error, or handle gracefully
      }

      // Compute completeness snapshot
      const compSnapshot = await computeCompleteness(cycle.id, departmentId);

      const beforeState = submission.toJSON();
      submission.status = 'SUBMITTED';
      submission.submitted_by = req.user?.userId ? parseInt(req.user.userId, 10) : null;
      submission.submitted_at = new Date();
      submission.review_note = null;
      submission.completeness = compSnapshot;
      await submission.save({ transaction });

      await transaction.commit();

      await logAudit({
        cycleId: cycle.id,
        entity: 'SUBMISSION',
        entityId: submission.id,
        action: 'SUBMIT',
        before: beforeState,
        after: submission.toJSON(),
        user: req.user,
      });

      // Enqueue notification asynchronously
      try {
        await addPlanningJob('NOTIFY', {
          kind: 'SUBMITTED',
          cycleId: cycle.id,
          departmentId: departmentId,
          submittedByName: req.user?.username || req.user?.name,
        });
      } catch (notifyErr) {
        console.error('[workflowController.submit] Failed to enqueue NOTIFY job:', notifyErr.message);
      }

      return res.json({ data: submission });
    } catch (err) {
      await transaction.rollback();
      console.error('[workflowController.submit]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({
        code: 'SERVER_ERROR',
        message: 'Failed to submit department plan',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/submissions/:departmentId/return
   * Returns submission back to HOD with required review note.
   */
  async returnSubmission(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const cycleId = parseInt(req.params.id, 10);
      const departmentId = parseInt(req.params.departmentId, 10);
      const { note } = req.body || {};

      if (!note || typeof note !== 'string' || note.trim().length < 10) {
        await transaction.rollback();
        return res.status(400).json({
          code: 'VALIDATION',
          message: 'Review note is required and must be at least 10 characters long.',
        });
      }

      const cycle = await PlanCycle.findByPk(cycleId, { transaction });
      if (!cycle) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found` });
      }
      await assertCapacityCompleted(cycle.id, { transaction });

      const submission = await PlanSubmission.findOne({
        where: {
          cycle_id: cycle.id,
          department_id: departmentId,
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!submission) {
        await transaction.rollback();
        return res.status(404).json({
          code: 'NOT_FOUND',
          message: `Submission record for department ${departmentId} in cycle ${cycleId} not found`,
        });
      }

      permissionGate.assert(req, {
        action: 'RETURN',
        cycle,
        departmentId,
        submission,
      });

      if (submission.status !== 'SUBMITTED') {
        await transaction.rollback();
        return res.status(409).json({
          code: 'SUBMISSION_STATE',
          message: `Cannot return submission in status "${submission.status}". Only SUBMITTED plans can be returned.`,
          details: { current: submission.status },
        });
      }

      const beforeState = submission.toJSON();
      submission.status = 'RETURNED';
      submission.reviewed_by = req.user?.userId ? parseInt(req.user.userId, 10) : null;
      submission.reviewed_at = new Date();
      submission.review_note = note.trim();
      await submission.save({ transaction });

      await transaction.commit();

      await logAudit({
        cycleId: cycle.id,
        entity: 'SUBMISSION',
        entityId: submission.id,
        action: 'RETURN',
        before: beforeState,
        after: submission.toJSON(),
        user: req.user,
      });

      try {
        await addPlanningJob('NOTIFY', {
          kind: 'RETURNED',
          cycleId: cycle.id,
          departmentId: departmentId,
          note: note.trim(),
        });
      } catch (notifyErr) {
        console.error('[workflowController.returnSubmission] Failed to enqueue NOTIFY job:', notifyErr.message);
      }

      return res.json({ data: submission });
    } catch (err) {
      await transaction.rollback();
      console.error('[workflowController.returnSubmission]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({
        code: 'SERVER_ERROR',
        message: 'Failed to return submission',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/submissions/:departmentId/approve
   * Approves submission for the department.
   */
  async approve(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const cycleId = parseInt(req.params.id, 10);
      const departmentId = parseInt(req.params.departmentId, 10);
      const { note, force } = req.body || {};

      const cycle = await PlanCycle.findByPk(cycleId, { transaction });
      if (!cycle) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found` });
      }
      await assertCapacityCompleted(cycle.id, { transaction });

      const submission = await PlanSubmission.findOne({
        where: {
          cycle_id: cycle.id,
          department_id: departmentId,
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!submission) {
        await transaction.rollback();
        return res.status(404).json({
          code: 'NOT_FOUND',
          message: `Submission record for department ${departmentId} in cycle ${cycleId} not found`,
        });
      }

      permissionGate.assert(req, {
        action: 'APPROVE',
        cycle,
        departmentId,
        submission,
      });

      if (submission.status !== 'SUBMITTED') {
        await transaction.rollback();
        return res.status(409).json({
          code: 'SUBMISSION_STATE',
          message: `Cannot approve submission in status "${submission.status}". Only SUBMITTED plans can be approved.`,
          details: { current: submission.status },
        });
      }

      // Re-run validation: ERROR findings block approval unless admin passes { force: true }
      const isAdmin = !!(req.planningScope?.is_admin || req.user?.role === 'admin');
      const isForce = isAdmin && force === true;

      try {
        const valResp = await rustPlanningProxy.validate({
          cycle_id: cycle.id,
          department_id: departmentId,
        });

        const findings = valResp?.findings || [];
        const errors = findings.filter(f => f.severity === 'ERROR' || f.level === 'ERROR');

        if (errors.length > 0 && !isForce) {
          await transaction.rollback();
          return res.status(422).json({
            code: 'APPROVE_BLOCKED',
            message: 'Approval blocked by validation errors. Resolve errors or require administrator force approval.',
            details: { findings: errors },
          });
        }
      } catch (proxyErr) {
        console.warn('[workflowController.approve] Rust validate error:', proxyErr.message);
      }

      const beforeState = submission.toJSON();
      submission.status = 'APPROVED';
      submission.reviewed_by = req.user?.userId ? parseInt(req.user.userId, 10) : null;
      submission.reviewed_at = new Date();
      if (note && String(note).trim()) {
        submission.review_note = String(note).trim();
      }
      await submission.save({ transaction });

      await transaction.commit();

      await logAudit({
        cycleId: cycle.id,
        entity: 'SUBMISSION',
        entityId: submission.id,
        action: 'APPROVE',
        before: beforeState,
        after: { ...submission.toJSON(), forced: isForce },
        user: req.user,
      });

      try {
        await addPlanningJob('NOTIFY', {
          kind: 'APPROVED',
          cycleId: cycle.id,
          departmentId: departmentId,
        });
      } catch (notifyErr) {
        console.error('[workflowController.approve] Failed to enqueue NOTIFY job:', notifyErr.message);
      }

      return res.json({ data: submission });
    } catch (err) {
      await transaction.rollback();
      console.error('[workflowController.approve]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({
        code: 'SERVER_ERROR',
        message: 'Failed to approve submission',
        details: err.message,
      });
    }
  },

  /**
   * POST /api/planning/cycles/:id/submissions/reopen (admin only)
   * Reopens any department submission back to OPEN.
   */
  async reopen(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const cycleId = parseInt(req.params.id, 10);
      const { department_id, note } = req.body || {};

      const isAdmin = !!(req.planningScope?.is_admin || req.user?.role === 'admin');
      if (!isAdmin) {
        await transaction.rollback();
        return res.status(403).json({ code: 'FORBIDDEN', message: 'Administrator privileges required to reopen submissions.' });
      }

      if (!department_id) {
        await transaction.rollback();
        return res.status(400).json({ code: 'VALIDATION', message: 'department_id is required.' });
      }

      const cycle = await PlanCycle.findByPk(cycleId, { transaction });
      if (!cycle) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found` });
      }
      await assertCapacityCompleted(cycle.id, { transaction });

      const submission = await PlanSubmission.findOne({
        where: {
          cycle_id: cycleId,
          department_id: parseInt(department_id, 10),
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!submission) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: 'Submission not found' });
      }

      const beforeState = submission.toJSON();
      submission.status = 'OPEN';
      submission.review_note = note || null;
      await submission.save({ transaction });

      await transaction.commit();

      await logAudit({
        cycleId,
        entity: 'SUBMISSION',
        entityId: submission.id,
        action: 'REOPEN',
        before: beforeState,
        after: submission.toJSON(),
        user: req.user,
      });

      return res.json({ data: submission });
    } catch (err) {
      await transaction.rollback();
      console.error('[workflowController.reopen]', err);
      if (err.http) {
        return res.status(err.http).json({ code: err.code, message: err.message });
      }
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to reopen submission', details: err.message });
    }
  },

  /**
   * POST /api/planning/cycles/:id/submissions/notify (admin only)
   * Enqueues batch KICKOFF or REMINDER notifications.
   */
  async notify(req, res) {
    try {
      const cycleId = parseInt(req.params.id, 10);
      const { kind, department_ids } = req.body || {};

      const isAdmin = !!(req.planningScope?.is_admin || req.user?.role === 'admin');
      if (!isAdmin) {
        return res.status(403).json({ code: 'FORBIDDEN', message: 'Administrator privileges required.' });
      }

      if (!['KICKOFF', 'REMINDER'].includes(kind)) {
        return res.status(400).json({
          code: 'VALIDATION',
          message: 'kind must be "KICKOFF" or "REMINDER".',
        });
      }

      const cycle = await PlanCycle.findByPk(cycleId);
      if (!cycle) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Cycle ${cycleId} not found` });
      }

      // Determine applicable departments
      const applicableDepts = await PlanOffering.findAll({
        attributes: [[sequelize.fn('DISTINCT', sequelize.col('plan_offering.department_id')), 'department_id']],
        include: [{
          model: PlanSection,
          as: 'sections',
          attributes: [],
          where: { status: 'ACTIVE' },
          required: true,
        }],
        where: {
          cycle_id: cycle.id,
          status: 'ACTIVE',
          department_id: { [sequelize.Sequelize.Op.ne]: null },
        },
        raw: true,
      });

      const applicableDeptIds = applicableDepts.map(d => Number(d.department_id));

      let targetIds = applicableDeptIds;
      if (Array.isArray(department_ids) && department_ids.length > 0) {
        const set = new Set(department_ids.map(Number));
        targetIds = targetIds.filter(id => set.has(id));
      }

      if (kind === 'REMINDER') {
        // Filter to OPEN or RETURNED only
        const activeSubmissions = await PlanSubmission.findAll({
          where: {
            cycle_id: cycle.id,
            department_id: { [sequelize.Sequelize.Op.in]: targetIds },
            status: { [sequelize.Sequelize.Op.in]: ['OPEN', 'RETURNED'] },
          },
          attributes: ['department_id'],
          raw: true,
        });
        targetIds = activeSubmissions.map(s => Number(s.department_id));
      }

      if (targetIds.length > 0) {
        await addPlanningJob('NOTIFY', {
          kind,
          cycleId: cycle.id,
          departmentIds: targetIds,
          force: true,
        });
      }

      return res.json({ data: { queued: targetIds.length } });
    } catch (err) {
      console.error('[workflowController.notify]', err);
      return res.status(500).json({ code: 'SERVER_ERROR', message: 'Failed to enqueue notifications', details: err.message });
    }
  },
};

module.exports = workflowController;
