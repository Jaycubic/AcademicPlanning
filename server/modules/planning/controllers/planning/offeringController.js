// server/controllers/planning/offeringController.js
'use strict';

const sequelize = require('../../../../config/connection');
const {
  PlanOffering,
  PlanSection,
  PlanSectionFaculty,
  PlanCycle,
  PlanCoursePolicy,
  PlanSectionIdRule,
} = require('../../../../models/planning');
const Department = require('../../../../models/Department');
const School = require('../../../../models/School');
const SectionCoding = require('../../../../models/SectionCoding');
const permissionGate = require('../../../../service/planning/permissionGate');
const { normalizeAttribute, normalizeSemester } = require('../../../../service/planning/normalizers');
const { logAudit } = require('../../../../service/planning/auditLogger');
const { addSection, reletterOffering } = require('../../../../service/planning/sectionOps');
const { resolveRule, buildSectionId } = require('../../../../service/planning/sectionIdBuilder');
const { loadLetterSource, lettersFor } = require('../../../../service/planning/sectionLetters');
const rustPlanningProxy = require('../../../../service/planning/rustPlanningProxy');
const { fetchSectionRow } = require('./gridController');

// Whitelist for PATCH /offerings/:id
const OFFERING_PATCH_WHITELIST = new Set([
  'department_id',
  'school_id',
  'area',
  'major_attribute',
  'minor_attribute',
  'credits',
  'status',
  'capacity',
  'expected_updated_at',
]);

const offeringController = {
  /**
   * 3.2 PATCH /offerings/:id (OFFERING_EDIT)
   */
  async patchOffering(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const offeringId = parseInt(req.params.id, 10);
      const body = req.body || {};

      // Whitelist validation
      for (const k of Object.keys(body)) {
        if (!OFFERING_PATCH_WHITELIST.has(k)) {
          await transaction.rollback();
          return res.status(400).json({
            code: 'VALIDATION',
            message: `Unknown field in request body: '${k}'`,
          });
        }
      }

      const offering = await PlanOffering.findByPk(offeringId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!offering) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Offering ${offeringId} not found` });
      }

      const cycle = await PlanCycle.findByPk(offering.cycle_id, { transaction });
      permissionGate.assert(req, {
        action: 'OFFERING_EDIT',
        cycle,
        departmentId: offering.department_id,
      });

      // Stale check
      if (body.expected_updated_at) {
        const expected = new Date(body.expected_updated_at).getTime();
        const current = new Date(offering.updated_at).getTime();
        if (expected !== current) {
          await transaction.rollback();
          return res.status(409).json({
            code: 'STALE',
            message: 'Row has been modified concurrently.',
            data: offering.toJSON(),
          });
        }
      }

      const beforeState = offering.toJSON();
      const warnings = [];
      let needsResection = false;

      // Department & School ID resolution
      if (body.department_id !== undefined) {
        const deptId = body.department_id === null ? null : parseInt(body.department_id, 10);
        offering.department_id = deptId;
        if (deptId) {
          const dept = await Department.findByPk(deptId, { transaction });
          if (dept) offering.department = dept.name || dept.title || offering.department;
        } else {
          offering.department = null;
        }
        offering.flags = {
          ...(offering.flags || {}),
          owner_locked: true,
          owner_unresolved: false,
        };
      }

      if (body.school_id !== undefined) {
        const schId = body.school_id === null ? null : parseInt(body.school_id, 10);
        offering.school_id = schId;
        if (schId) {
          const sch = await School.findByPk(schId, { transaction });
          if (sch) offering.school = sch.name || sch.title || offering.school;
        } else {
          offering.school = null;
        }
        offering.flags = {
          ...(offering.flags || {}),
          owner_locked: true,
        };
      }

      if (body.area !== undefined) {
        offering.area = body.area === null ? null : String(body.area).trim();
        offering.flags = {
          ...(offering.flags || {}),
          owner_locked: true,
        };
      }

      // Attributes
      if (body.major_attribute !== undefined) {
        offering.major_attribute = normalizeAttribute(body.major_attribute);
      }
      if (body.minor_attribute !== undefined) {
        offering.minor_attribute = normalizeAttribute(body.minor_attribute);
      }

      // Credits (0 < credits <= 12)
      if (body.credits !== undefined) {
        const cr = parseFloat(body.credits);
        if (isNaN(cr) || cr <= 0 || cr > 12) {
          await transaction.rollback();
          return res.status(400).json({
            code: 'VALIDATION',
            message: 'Credits must be a number greater than 0 and at most 12.',
          });
        }

        if (offering.credits !== cr) {
          offering.credits = cr;

          // Check V005: faculty split check on active sections
          const sections = await PlanSection.findAll({
            where: { offering_id: offering.id, status: 'ACTIVE' },
            include: [{ model: PlanSectionFaculty, as: 'faculty' }],
            transaction,
          });

          const failingSections = [];
          for (const s of sections) {
            const fac = s.faculty || [];
            if (fac.length > 0) {
              const facCreditsSum = fac.reduce((sum, f) => sum + (parseFloat(f.credits) || 0), 0);
              if (Math.abs(facCreditsSum - cr) > 0.001) {
                failingSections.push(s.section_id || `pk:${s.id}`);
              }
            }
          }

          if (failingSections.length > 0) {
            warnings.push({
              code: 'CREDITS_CHANGED_CHECK_FACULTY_SPLIT',
              message: `Credits changed to ${cr}. The following sections now have faculty credit mismatches: ${failingSections.join(', ')}`,
              failing_sections: failingSections,
            });
          }
        }
      }

      // Status cascade (ACTIVE | CANCELLED)
      if (body.status !== undefined) {
        const st = String(body.status).toUpperCase();
        if (st !== 'ACTIVE' && st !== 'CANCELLED') {
          await transaction.rollback();
          return res.status(400).json({
            code: 'VALIDATION',
            message: "Status must be either 'ACTIVE' or 'CANCELLED'.",
          });
        }

        if (offering.status !== st) {
          offering.status = st;
          if (st === 'CANCELLED') {
            const activeSecs = await PlanSection.findAll({
              where: { offering_id: offering.id, status: 'ACTIVE' },
              attributes: ['id'],
              transaction,
            });
            const cascadePks = activeSecs.map(s => s.id);
            if (cascadePks.length > 0) {
              await PlanSection.update(
                { status: 'CANCELLED', updated_at: new Date() },
                { where: { id: cascadePks }, transaction }
              );
            }
            offering.flags = {
              ...(offering.flags || {}),
              cascade_cancelled_section_pks: cascadePks,
            };
          } else if (st === 'ACTIVE') {
            const cascadePks = offering.flags?.cascade_cancelled_section_pks || [];
            if (cascadePks.length > 0) {
              await PlanSection.update(
                { status: 'ACTIVE', updated_at: new Date() },
                { where: { id: cascadePks, offering_id: offering.id }, transaction }
              );
            }
            const updatedFlags = { ...(offering.flags || {}) };
            delete updatedFlags.cascade_cancelled_section_pks;
            offering.flags = updatedFlags;
          }
        }
      }

      // Course-level capacity: upsert course policy & flag needs_resection
      if (body.capacity !== undefined) {
        const cap = parseInt(body.capacity, 10);
        if (isNaN(cap) || cap < 1 || cap > 1000) {
          await transaction.rollback();
          return res.status(400).json({
            code: 'VALIDATION',
            message: 'Capacity must be an integer between 1 and 1000.',
          });
        }

        // Upsert plan_course_policy (batch + course_code scope)
        let policy = await PlanCoursePolicy.findOne({
          where: {
            cycle_id: offering.cycle_id,
            batch: offering.batch,
            course_code: offering.course_code,
          },
          transaction,
        });

        if (policy) {
          policy.capacity = cap;
          await policy.save({ transaction });
        } else {
          policy = await PlanCoursePolicy.create({
            cycle_id: offering.cycle_id,
            batch: offering.batch,
            course_code: offering.course_code,
            capacity: cap,
            min_tail_ratio: cycle?.min_tail_ratio || 0.75,
          }, { transaction });
        }

        offering.capacity_resolved = cap;
        offering.flags = {
          ...(offering.flags || {}),
          needs_resection: true,
        };
        needsResection = true;
      }

      offering.updated_at = new Date();
      await offering.save({ transaction });

      await logAudit({
        cycleId: offering.cycle_id,
        entity: 'OFFERING',
        entityId: offering.id,
        action: 'UPDATE',
        before: beforeState,
        after: offering.toJSON(),
        user: req.user,
      });

      await transaction.commit();

      return res.status(200).json({
        data: offering.toJSON(),
        needs_resection: needsResection,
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
   * 3.3 POST /offerings/:id/resplit (STRUCT_EDIT)
   */
  async resplitOffering(req, res) {
    try {
      const offeringId = parseInt(req.params.id, 10);
      const { capacity, min_tail_ratio, save_as_policy = true, preview = false } = req.body || {};

      const offering = await PlanOffering.findByPk(offeringId);
      if (!offering) {
        return res.status(404).json({ code: 'NOT_FOUND', message: `Offering ${offeringId} not found` });
      }

      const cycle = await PlanCycle.findByPk(offering.cycle_id);
      permissionGate.assert(req, {
        action: 'STRUCT_EDIT',
        cycle,
        departmentId: offering.department_id,
      });

      const effectiveCap = capacity !== undefined && capacity !== null
        ? parseInt(capacity, 10)
        : (offering.capacity_resolved || cycle?.default_capacity || 40);

      const effectiveRatio = min_tail_ratio !== undefined && min_tail_ratio !== null
        ? parseFloat(min_tail_ratio)
        : (cycle?.min_tail_ratio || 0.75);

      const ratioPct = Math.round(effectiveRatio * 100);
      const strategy = cycle?.sectioning_strategy || 'FILL_THEN_REBALANCE';

      // Preserved sections: locked or MANUAL active sections
      const activeSections = await PlanSection.findAll({
        where: { offering_id: offering.id, status: 'ACTIVE' },
        order: [['seq', 'ASC']],
      });

      const preserved = activeSections
        .filter(s => s.locked || s.source === 'MANUAL')
        .map(s => ({
          section_pk: s.id,
          section_id: s.section_id,
          capacity: s.capacity,
          enrolled: s.enrolled || 0,
        }));

      const preservedEnrolled = preserved.reduce((sum, p) => sum + p.enrolled, 0);
      const remainingDemand = Math.max(0, (offering.demand_count || 0) - preservedEnrolled);

      if (preview) {
        // --- PREVIEW: pure calculation via Rust /v1/sectioning/plan ---
        let sizes = [];
        if (remainingDemand > 0) {
          try {
            const planResp = await rustPlanningProxy.plan([
              {
                key: String(offering.id),
                enrolled: remainingDemand,
                cap: effectiveCap,
                ratio_pct: ratioPct,
                strategy,
              },
            ]);
            sizes = planResp?.items?.[0]?.sizes || [];
          } catch (rustErr) {
            return res.status(502).json({
              code: 'ENGINE_DOWN',
              message: `Rust sectioning engine is unreachable: ${rustErr.message}`,
            });
          }
        }

        // Section IDs computation
        const rules = await PlanSectionIdRule.findAll({
          where: { enabled: true },
          order: [['priority', 'ASC']],
        });
        const parsed = normalizeSemester(offering.semester);
        const rule = resolveRule(rules, offering.batch, parsed);
        const letterSource = await loadLetterSource(SectionCoding);

        const totalSections = preserved.length + sizes.length;
        const sectionIds = [];
        const usedLetters = new Set();

        for (const p of preserved) {
          if (p.section_id) {
            const ext = p.section_id.match(/(?:SEM|TERM|T)\d+([A-Z]*)$/i);
            if (ext && ext[1]) usedLetters.add(ext[1]);
          }
        }

        let lIdx = 0;
        for (let i = 0; i < sizes.length; i++) {
          while (true) {
            const candidate = letterSource && lIdx < letterSource.length ? letterSource[lIdx] : lettersFor(lIdx);
            lIdx++;
            if (!usedLetters.has(candidate)) {
              usedLetters.add(candidate);
              const sid = buildSectionId(rule, parsed, candidate, {
                totalSections,
                singleSectionSuffix: cycle?.config?.single_section_suffix || 'NONE',
              });
              sectionIds.push(sid);
              break;
            }
          }
        }

        const unlockedActiveCount = activeSections.filter(s => !s.locked && s.source !== 'MANUAL').length;
        const willCreate = Math.max(0, sizes.length - unlockedActiveCount);
        const willUpdate = Math.min(sizes.length, unlockedActiveCount);
        const willCancel = Math.max(0, unlockedActiveCount - sizes.length);

        return res.status(200).json({
          sizes,
          section_ids: sectionIds,
          preserved,
          will_create: willCreate,
          will_update: willUpdate,
          will_cancel: willCancel,
        });
      }

      // --- APPLY: transaction, policy upsert, and Rust REGENERATE_UNLOCKED ---
      if (save_as_policy && capacity !== undefined && capacity !== null) {
        let policy = await PlanCoursePolicy.findOne({
          where: {
            cycle_id: offering.cycle_id,
            batch: offering.batch,
            course_code: offering.course_code,
          },
        });

        if (policy) {
          policy.capacity = effectiveCap;
          policy.min_tail_ratio = effectiveRatio;
          await policy.save();
        } else {
          await PlanCoursePolicy.create({
            cycle_id: offering.cycle_id,
            batch: offering.batch,
            course_code: offering.course_code,
            capacity: effectiveCap,
            min_tail_ratio: effectiveRatio,
          });
        }
      }

      // Call Rust apply
      try {
        await rustPlanningProxy.apply({
          cycle_id: offering.cycle_id,
          mode: 'REGENERATE_UNLOCKED',
          offering_ids: [offering.id],
          dry_run: false,
          user_id: req.user?.userId || null,
        });
      } catch (rustErr) {
        return res.status(502).json({
          code: 'ENGINE_DOWN',
          message: `Rust sectioning engine is unreachable: ${rustErr.message}`,
        });
      }

      // Return fresh offering in 2.4 shape
      const gridCtrl = require('./gridController');
      return await gridCtrl.getOffering(req, res);
    } catch (err) {
      const status = err.http || 500;
      return res.status(status).json({
        code: err.code || 'INTERNAL_ERROR',
        message: err.message,
      });
    }
  },

  /**
   * 3.4 POST /offerings/:id/sections (STRUCT_EDIT)
   */
  async addSection(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const offeringId = parseInt(req.params.id, 10);
      const { capacity, letters } = req.body || {};

      if (capacity === undefined || capacity === null) {
        await transaction.rollback();
        return res.status(400).json({ code: 'VALIDATION', message: 'Capacity is required.' });
      }

      const cap = parseInt(capacity, 10);
      if (isNaN(cap) || cap < 1 || cap > 1000) {
        await transaction.rollback();
        return res.status(400).json({ code: 'VALIDATION', message: 'Capacity must be between 1 and 1000.' });
      }

      const offering = await PlanOffering.findByPk(offeringId, { transaction });
      if (!offering) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Offering ${offeringId} not found` });
      }

      const cycle = await PlanCycle.findByPk(offering.cycle_id, { transaction });
      permissionGate.assert(req, {
        action: 'STRUCT_EDIT',
        cycle,
        departmentId: offering.department_id,
      });

      const { section, warnings } = await addSection({
        offeringId,
        capacity: cap,
        letters,
        user: req.user,
        transaction,
      });

      await transaction.commit();

      const freshRow = await fetchSectionRow(section.id);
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
   * 3.8 POST /offerings/:id/reletter (STRUCT_EDIT)
   */
  async reletterOffering(req, res) {
    const transaction = await sequelize.transaction();
    try {
      const offeringId = parseInt(req.params.id, 10);
      const preview = Boolean(req.body?.preview);

      const offering = await PlanOffering.findByPk(offeringId, { transaction });
      if (!offering) {
        await transaction.rollback();
        return res.status(404).json({ code: 'NOT_FOUND', message: `Offering ${offeringId} not found` });
      }

      const cycle = await PlanCycle.findByPk(offering.cycle_id, { transaction });
      permissionGate.assert(req, {
        action: 'STRUCT_EDIT',
        cycle,
        departmentId: offering.department_id,
      });

      const result = await reletterOffering({
        offeringId,
        preview,
        user: req.user,
        transaction,
      });

      await transaction.commit();
      return res.status(200).json(result);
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

module.exports = offeringController;
