// server/controllers/planning/sectionController.js
'use strict';

const sequelize = require('../../../../config/connection');
const { PlanOffering, PlanSection, PlanCycle } = require('../../../../models/planning');
const permissionGate = require('../../../../service/planning/permissionGate');
const { assertCapacityCompleted } = require('../../../../service/planning/workflow/stageGuard');
const { normalizeAttribute } = require('../../../../service/planning/normalizers');
const { logAudit } = require('../../../../service/planning/auditLogger');
const {
  tokenize,
  extractLettersFromSectionId,
  cancelSection,
  mergeSections,
  unmergeSection,
} = require('../../../../service/planning/sectionOps');
const { fetchSectionRow } = require('./gridController');

// Allowed fields for PATCH /sections/:pk
const SECTION_PATCH_WHITELIST = new Set([
  'capacity',
  'section_id',
  'major_attribute',
  'minor_attribute',
  'remark',
  'locked',
  'keep_unlocked',
  'expected_updated_at',
]);

const sectionController = {
  /**
   * 3.1 PATCH /sections/:pk (STRUCT_EDIT)
   */
  async patchSection(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const sectionPk = parseInt(req.params.pk, 10);
      const body = req.body || {};

      // Validate whitelist
      for (const key of Object.keys(body)) {
        if (!SECTION_PATCH_WHITELIST.has(key)) {
          await transaction.rollback();
          return res.status(400).json({
            code: 'VALIDATION',
            message: `Unknown field in request body: '${key}'`,
          });
        }
      }

      // Load section
      const section = await PlanSection.findByPk(sectionPk, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!section) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Section ${sectionPk} not found` });
      }

      // Lock offering
      const offering = await PlanOffering.findByPk(section.offering_id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const cycle = await PlanCycle.findByPk(section.cycle_id, { transaction });
      await assertCapacityCompleted(cycle.id, { transaction });
      permissionGate.assert(req, {
        action: 'STRUCT_EDIT',
        cycle,
        departmentId: offering.department_id,
      });

      // Stale check
      if (body.expected_updated_at) {
        const expected = new Date(body.expected_updated_at).getTime();
        const current = new Date(section.updated_at).getTime();
        if (expected !== current) {
          await transaction.rollback();
          const fresh = await fetchSectionRow(sectionPk);
          return res.status(409).json({
            code: 'STALE',
            message: 'Row has been modified concurrently.',
            data: fresh,
          });
        }
      }

      const beforeState = section.toJSON();
      let structFieldChanged = false;

      // 1. Capacity
      if (body.capacity !== undefined) {
        const cap = parseInt(body.capacity, 10);
        if (isNaN(cap) || cap < 1 || cap > 1000) {
          await transaction.rollback();
          return res.status(400).json({
            code: 'VALIDATION',
            message: 'Capacity must be an integer between 1 and 1000.',
          });
        }
        if (section.capacity !== cap) {
          section.capacity = cap;
          structFieldChanged = true;
        }
      }

      // 2. Section ID
      if (body.section_id !== undefined) {
        const rawSid = body.section_id === null ? null : String(body.section_id).trim().toUpperCase();
        if (rawSid && rawSid.length > 40) {
          await transaction.rollback();
          return res.status(400).json({
            code: 'VALIDATION',
            message: 'Section ID must be at most 40 characters.',
          });
        }

        if (section.section_id !== rawSid) {
          // Check collision with another active section of same offering
          if (rawSid) {
            const conflict = await PlanSection.findOne({
              where: {
                offering_id: section.offering_id,
                section_id: rawSid,
                status: 'ACTIVE',
              },
              transaction,
            });
            if (conflict && conflict.id !== section.id) {
              await transaction.rollback();
              return res.status(409).json({
                code: 'DUPLICATE_SECTION_ID',
                message: `Section ID ${rawSid} is already in use by another active section in this offering.`,
              });
            }
          }

          section.section_id = rawSid;
          structFieldChanged = true;

          // Recompute letters
          if (rawSid) {
            const extracted = extractLettersFromSectionId(rawSid);
            section.section_letters = extracted || null;
            section.merged_letters = extracted ? tokenize(extracted) : null;
          } else {
            section.section_letters = null;
            section.merged_letters = null;
          }
        }
      }

      // 3. Major / Minor attributes
      if (body.major_attribute !== undefined) {
        const norm = normalizeAttribute(body.major_attribute);
        if (section.major_attribute !== norm) {
          section.major_attribute = norm;
          structFieldChanged = true;
        }
      }

      if (body.minor_attribute !== undefined) {
        const norm = normalizeAttribute(body.minor_attribute);
        if (section.minor_attribute !== norm) {
          section.minor_attribute = norm;
          structFieldChanged = true;
        }
      }

      // 4. Remark
      if (body.remark !== undefined) {
        const rem = body.remark === null ? null : String(body.remark).trim();
        if (rem && rem.length > 500) {
          await transaction.rollback();
          return res.status(400).json({
            code: 'VALIDATION',
            message: 'Remark must be at most 500 characters.',
          });
        }
        section.remark = rem;
      }

      // 5. Locked
      if (body.locked !== undefined) {
        section.locked = Boolean(body.locked);
      }

      // Rule 1: struct field changed -> source='MANUAL', locked=true unless keep_unlocked: true
      if (structFieldChanged) {
        section.source = 'MANUAL';
        if (body.keep_unlocked !== true) {
          section.locked = true;
        }
      }

      section.updated_at = new Date();
      await section.save({ transaction });

      // Audit log
      await logAudit({
        cycleId: section.cycle_id,
        entity: 'SECTION',
        entityId: section.id,
        action: 'UPDATE',
        before: beforeState,
        after: section.toJSON(),
        user: req.user,
      });

      await transaction.commit();

      // Return fresh row in 2.2 shape
      const freshRow = await fetchSectionRow(section.id);
      const warnings = [];

      // Check under-capacity
      const activeSections = await PlanSection.findAll({
        where: { offering_id: offering.id, status: 'ACTIVE' },
        attributes: ['capacity'],
      });
      const totalCap = activeSections.reduce((sum, s) => sum + (s.capacity || 0), 0);
      if (totalCap < (offering.demand_count || 0)) {
        warnings.push('UNDER_CAPACITY');
      }

      return res.status(200).json({
        data: freshRow,
        warnings,
      });
    } catch (err) {
      if (transaction && !transaction.finished) await transaction.rollback();
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
      });
    }
  },

  /**
   * 3.5 DELETE /sections/:pk (STRUCT_EDIT)
   */
  async cancelSection(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const sectionPk = parseInt(req.params.pk, 10);
      const hard = String(req.query.hard).toLowerCase() === 'true';

      const section = await PlanSection.findByPk(sectionPk, { transaction });
      if (!section) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Section ${sectionPk} not found` });
      }

      const cycle = await PlanCycle.findByPk(section.cycle_id, { transaction });
      await assertCapacityCompleted(cycle.id, { transaction });
      permissionGate.assert(req, { action: 'STRUCT_EDIT', cycle });

      const result = await cancelSection({
        sectionPk,
        hard,
        user: req.user,
        transaction,
      });

      await transaction.commit();

      if (result.hard) {
        return res.status(200).json({ success: true, deleted: true, hard: true });
      }

      const freshRow = await fetchSectionRow(sectionPk);
      return res.status(200).json({
        success: true,
        deleted: true,
        hard: false,
        data: freshRow,
      });
    } catch (err) {
      if (transaction && !transaction.finished) await transaction.rollback();
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
      });
    }
  },

  /**
   * 3.6 POST /sections/merge (STRUCT_EDIT)
   */
  async mergeSections(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const { section_pks, capacity, faculty_from_pk, drop_faculty } = req.body || {};
      if (!Array.isArray(section_pks) || section_pks.length < 2) {
        await transaction.rollback();
        return res.status(400).json({
          code: 'VALIDATION',
          message: 'section_pks array with at least 2 IDs is required.',
        });
      }

      const firstSec = await PlanSection.findByPk(section_pks[0], { transaction });
      if (!firstSec) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Section ${section_pks[0]} not found` });
      }

      const cycle = await PlanCycle.findByPk(firstSec.cycle_id, { transaction });
      await assertCapacityCompleted(cycle.id, { transaction });
      permissionGate.assert(req, { action: 'STRUCT_EDIT', cycle });

      const keptSection = await mergeSections({
        sectionPks: section_pks,
        capacity,
        facultyFromPk: faculty_from_pk,
        dropFaculty: Boolean(drop_faculty),
        user: req.user,
        transaction,
      });

      await transaction.commit();

      const freshRow = await fetchSectionRow(keptSection.id);
      const warnings = [];

      // Under capacity warning
      const offering = await PlanOffering.findByPk(keptSection.offering_id);
      const activeSections = await PlanSection.findAll({
        where: { offering_id: keptSection.offering_id, status: 'ACTIVE' },
        attributes: ['capacity'],
      });
      const totalCap = activeSections.reduce((sum, s) => sum + (s.capacity || 0), 0);
      if (offering && totalCap < offering.demand_count) {
        warnings.push('UNDER_CAPACITY');
      }

      return res.status(200).json({
        data: freshRow,
        warnings,
      });
    } catch (err) {
      if (transaction && !transaction.finished) await transaction.rollback();
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
        conflicts: err.conflicts || undefined,
      });
    }
  },

  /**
   * 3.7 POST /sections/:pk/unmerge (STRUCT_EDIT)
   */
  async unmergeSection(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const sectionPk = parseInt(req.params.pk, 10);
      const section = await PlanSection.findByPk(sectionPk, { transaction });
      if (!section) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Section ${sectionPk} not found` });
      }

      const cycle = await PlanCycle.findByPk(section.cycle_id, { transaction });
      await assertCapacityCompleted(cycle.id, { transaction });
      permissionGate.assert(req, { action: 'STRUCT_EDIT', cycle });

      const unmerged = await unmergeSection({
        sectionPk,
        user: req.user,
        transaction,
      });

      await transaction.commit();

      const rows = [];
      for (const s of unmerged) {
        const r = await fetchSectionRow(s.id);
        if (r) rows.push(r);
      }

      return res.status(200).json({ data: rows });
    } catch (err) {
      if (transaction && !transaction.finished) await transaction.rollback();
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
      });
    }
  },

  /**
   * 3.10 POST /sections/bulk-update (admin)
   */
  async bulkUpdateSections(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const { section_pks, patch } = req.body || {};
      if (!Array.isArray(section_pks) || section_pks.length === 0) {
        await transaction.rollback();
        return res.status(400).json({ code: 'VALIDATION', message: 'section_pks array is required.' });
      }
      if (section_pks.length > 500) {
        await transaction.rollback();
        return res.status(400).json({ code: 'VALIDATION', message: 'Maximum 500 section_pks allowed in bulk-update.' });
      }
      if (!patch || typeof patch !== 'object') {
        await transaction.rollback();
        return res.status(400).json({ code: 'VALIDATION', message: 'patch object is required.' });
      }

      // Whitelist only locked and capacity
      const patchKeys = Object.keys(patch);
      for (const k of patchKeys) {
        if (k !== 'locked' && k !== 'capacity') {
          await transaction.rollback();
          return res.status(400).json({ code: 'VALIDATION', message: `Field '${k}' not allowed in bulk patch.` });
        }
      }

      let updatedCount = 0;
      const skipped = [];

      for (const pk of section_pks) {
        const section = await PlanSection.findByPk(pk, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        if (!section) {
          skipped.push({ pk, reason: 'NOT_FOUND' });
          continue;
        }

        const cycle = await PlanCycle.findByPk(section.cycle_id, { transaction });
        await assertCapacityCompleted(cycle.id, { transaction });
        try {
          permissionGate.assert(req, { action: 'STRUCT_EDIT', cycle });
        } catch (gateErr) {
          skipped.push({ pk, reason: gateErr.code || 'FORBIDDEN' });
          continue;
        }

        const before = section.toJSON();
        if (patch.locked !== undefined) {
          section.locked = Boolean(patch.locked);
        }
        if (patch.capacity !== undefined) {
          const cap = parseInt(patch.capacity, 10);
          if (isNaN(cap) || cap < 1 || cap > 1000) {
            skipped.push({ pk, reason: 'INVALID_CAPACITY' });
            continue;
          }
          section.capacity = cap;
          section.source = 'MANUAL';
        }

        section.updated_at = new Date();
        await section.save({ transaction });

        await logAudit({
          cycleId: section.cycle_id,
          entity: 'SECTION',
          entityId: section.id,
          action: 'UPDATE',
          before,
          after: section.toJSON(),
          user: req.user,
        });

        updatedCount++;
      }

      await transaction.commit();
      return res.status(200).json({ updated: updatedCount, skipped });
    } catch (err) {
      if (transaction && !transaction.finished) await transaction.rollback();
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
      });
    }
  },
};

module.exports = sectionController;
