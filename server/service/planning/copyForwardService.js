// server/service/planning/copyForwardService.js
'use strict';

/**
 * @deprecated [Phase 12C / Removal Ticket: AP-WORKFLOW-V2-CLEANUP]
 * Legacy copy-forward mutation service.
 * In the deterministic pipeline (and workflow v2), copy-forward is executed purely in-memory
 * via server/service/planning/generation/copyForwardBuilder.js during plan generation.
 * Retained for backward-compatibility.
 */

const { QueryTypes } = require('sequelize');
const sequelize = require('../../config/connection');
const {
  PlanCycle,
  PlanOffering,
  PlanSection,
  PlanSectionFaculty,
  PlanCourseOwner,
  PlanSectionIdRule,
} = require('../../models/planning');
const Department = require('../../models/Department');
const School = require('../../models/School');
const Area = require('../../models/Area');

const { shiftBatchYears, isDemandDrivenBatch } = require('./yearShift');
const { normalizeSemester, parseCredits } = require('./normalizers');
const { resolveOwner } = require('./ownerResolver');
const { getDerivedOwnershipMap } = require('./ownership/ownershipQueries');
const { buildFacultyIndex } = require('./facultyLinker');
const { resolveRule, buildSectionId } = require('./sectionIdBuilder');
const { lettersFor } = require('./sectionLetters');
const { logAudit } = require('./auditLogger');
const { getCycleAcademicYear } = require('./planningConfig');

/**
 * Runs copy-forward of curriculum, sections, and faculty from a prior cycle or foundation core planning.
 * @param {number} cycleId - Target cycle ID
 * @param {object} opts
 * @param {'PRIOR_CYCLE'|'FOUNDATION_CORE_PLANNING'} [opts.source='PRIOR_CYCLE']
 * @param {number} [opts.source_cycle_id]
 * @param {string} [opts.source_academic_year]
 * @param {'NONE'|'REGULAR_ONLY'|'ALL'} [opts.faculty='REGULAR_ONLY']
 * @param {string[]|null} [opts.batches]
 * @param {object} context
 * @param {object} [context.user]
 * @param {Function} [context.onProgress]
 * @returns {Promise<object>} copy-forward summary
 */
async function runCopyForward(cycleId, opts = {}, { user, onProgress } = {}) {
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error(`Target cycle ${cycleId} not found`);
    err.code = 'CYCLE_NOT_FOUND';
    err.http = 404;
    throw err;
  }

  const sourceMode = opts.source || (cycle.prior_cycle_id ? 'PRIOR_CYCLE' : 'FOUNDATION_CORE_PLANNING');
  const facultyMode = opts.faculty || 'REGULAR_ONLY';
  const targetBatchesFilter = Array.isArray(opts.batches) ? new Set(opts.batches) : null;
  const yearShift = cycle.config?.copy_forward_year_shift !== undefined
    ? Number(cycle.config.copy_forward_year_shift)
    : 1;

  if (onProgress) onProgress(5);

  // Load section rules and lookups
  const [sectionRules, ownersList, departments, schools, areas, facultyLinker, derivedMap] = await Promise.all([
    PlanSectionIdRule.findAll({ where: { enabled: true }, order: [['priority', 'ASC']], raw: true }),
    PlanCourseOwner.findAll({ raw: true }),
    Department.findAll({ raw: true }),
    School.findAll({ raw: true }),
    Area.findAll({ raw: true }),
    buildFacultyIndex(),
    getDerivedOwnershipMap(getCycleAcademicYear(cycle)),
  ]);

  const ownersMap = new Map();
  for (const o of ownersList) {
    if (o.course_code) ownersMap.set(o.course_code.trim().toUpperCase(), o);
  }

  const deptByName = new Map();
  for (const d of departments) {
    if (d.description) deptByName.set(d.description.trim().toLowerCase(), d);
  }

  const schoolById = new Map();
  const schoolByName = new Map();
  for (const s of schools) {
    schoolById.set(s.id, s);
    if (s.description) schoolByName.set(s.description.trim().toLowerCase(), s);
  }

  const areaByName = new Map();
  for (const a of areas) {
    if (a.name) areaByName.set(a.name.trim().toLowerCase(), a);
  }

  const lookups = { deptByName, schoolById, schoolByName, areaByName };

  if (onProgress) onProgress(15);

  // 1. Gather source data
  let sourceOfferings = [];

  if (sourceMode === 'PRIOR_CYCLE') {
    const sourceCycleId = opts.source_cycle_id || cycle.prior_cycle_id;
    if (!sourceCycleId) {
      const err = new Error('source_cycle_id is required when source="PRIOR_CYCLE" and target cycle has no prior_cycle_id.');
      err.code = 'BAD_OPTS';
      err.http = 400;
      throw err;
    }

    const priorOffers = await PlanOffering.findAll({
      where: { cycle_id: sourceCycleId, status: 'ACTIVE' },
      include: [
        {
          model: PlanSection,
          as: 'sections',
          where: { status: 'ACTIVE' },
          required: false,
          include: [
            {
              model: PlanSectionFaculty,
              as: 'faculty',
              required: false,
            },
          ],
        },
      ],
      order: [
        ['id', 'ASC'],
        [{ model: PlanSection, as: 'sections' }, 'seq', 'ASC'],
      ],
    });

    sourceOfferings = priorOffers.map(po => {
      const poJson = po.toJSON();
      return {
        id: poJson.id,
        batch: poJson.batch,
        semester: poJson.semester,
        course_code: poJson.course_code,
        course_title: poJson.course_title,
        credits: poJson.credits,
        area: poJson.area,
        department: poJson.department,
        school: poJson.school,
        department_id: poJson.department_id,
        school_id: poJson.school_id,
        major_attribute: poJson.major_attribute,
        minor_attribute: poJson.minor_attribute,
        sessions: poJson.sessions,
        sections: poJson.sections || [],
      };
    });
  } else if (sourceMode === 'FOUNDATION_CORE_PLANNING') {
    const sourceAY = opts.source_academic_year || 'AY 2026-27';
    const rows = await sequelize.query(
      `SELECT * FROM app.foundation_core_planning WHERE academic_year = :sourceAY ORDER BY id ASC`,
      { replacements: { sourceAY }, type: QueryTypes.SELECT }
    );

    // Group rows by (batch, semester, course_code)
    const grouped = new Map();
    for (const r of rows) {
      const b = r.batch ? String(r.batch).trim() : '';
      const sem = r.semester ? String(r.semester).trim() : '';
      const code = r.course_code ? String(r.course_code).trim().toUpperCase() : '';
      if (!b || !code) continue;

      const groupKey = `${b}|${sem}|${code}`;
      if (!grouped.has(groupKey)) {
        grouped.set(groupKey, {
          batch: b,
          semester: sem,
          course_code: code,
          course_title: r.course_title || code,
          credits: parseCredits(r.credits) || 3.0,
          area: r.area || 'Foundation Core',
          department: r.department || null,
          school: r.school || null,
          major_attribute: r.major || 'Foundation Core',
          minor_attribute: r.minor || '-',
          sessions: null,
          sections: [],
        });
      }

      const grp = grouped.get(groupKey);
      grp.sections.push({
        seq: grp.sections.length + 1,
        capacity: r.capacity ? parseInt(r.capacity, 10) : 40,
        section_id: r.section_id || null,
        faculty: r.faculty_name ? [
          {
            role: 'PRIMARY',
            faculty_name_raw: r.faculty_name,
            employment_type: r.regular_visiting || 'Regular',
            credits: grp.credits,
          },
        ] : [],
      });
    }

    sourceOfferings = Array.from(grouped.values());
  } else {
    const err = new Error(`Unsupported source mode: ${sourceMode}`);
    err.code = 'BAD_OPTS';
    err.http = 400;
    throw err;
  }

  if (onProgress) onProgress(35);

  // Preload existing offerings in target cycle to check precedence and collisions
  const existingTargetOfferings = await PlanOffering.findAll({
    where: { cycle_id: cycle.id },
    include: [{ model: PlanSection, as: 'sections' }],
  });

  const targetMap = new Map();
  for (const to of existingTargetOfferings) {
    const key = `${to.batch}|${to.semester}|${to.course_code.toUpperCase()}`;
    targetMap.set(key, to);
  }

  let offeringsCreated = 0;
  let offeringsUpdated = 0;
  let sectionsCreated = 0;
  let skipped = 0;
  const collisions = [];
  const warnings = [];

  const t = await sequelize.transaction();

  try {
    for (const src of sourceOfferings) {
      const targetBatch = shiftBatchYears(src.batch, yearShift);

      // Batch whitelist filter
      if (targetBatchesFilter && !targetBatchesFilter.has(targetBatch)) {
        skipped++;
        continue;
      }

      // Check if demand driven and not foundation
      const isFoundation =
        (String(src.area || '').trim().toLowerCase() === 'foundation core') ||
        (src.major_attribute === 'Foundation Core');

      if (isDemandDrivenBatch(targetBatch, cycle) && !isFoundation) {
        skipped++;
        continue;
      }

      const parsedSem = normalizeSemester(src.semester);
      const canonicalSemester = parsedSem.label || src.semester;
      const courseCode = src.course_code.toUpperCase();
      const targetKey = `${targetBatch}|${canonicalSemester}|${courseCode}`;

      const existing = targetMap.get(targetKey);

      // Precedence on collision: MANUAL > DEMAND > COPY_FORWARD > XLSX
      if (existing) {
        if (existing.source === 'MANUAL' || existing.source === 'DEMAND') {
          collisions.push(`[${existing.source}] ${targetKey}`);
          skipped++;
          continue;
        }
      }

      // Resolve owner: manual override wins, then annexure derivation, then source row
      const owner = resolveOwner({
        courseCode,
        ownersMap,
        derivedMap,
        lookups,
        annexureHint: {
          department: src.department,
          area: src.area,
        },
      });

      const offeringPayload = {
        cycle_id: cycle.id,
        batch: targetBatch,
        semester: canonicalSemester,
        semester_unit: parsedSem.unit,
        semester_no: parsedSem.no,
        course_code: courseCode,
        course_title: src.course_title || courseCode,
        credits: src.credits,
        area: owner.area || src.area,
        department: owner.department || src.department,
        school: owner.school || src.school,
        department_id: owner.department_id || null,
        school_id: owner.school_id || null,
        major_attribute: src.major_attribute || '-',
        minor_attribute: src.minor_attribute || '-',
        demand_count: 0,
        major_demand: 0,
        secondary_major_demand: 0,
        minor_demand: 0,
        sessions: src.sessions || null,
        source: 'COPY_FORWARD',
        flags: {
          copied_from_offering_id: src.id || null,
          source_mode: sourceMode,
        },
      };

      let targetOffering;
      if (existing) {
        await PlanOffering.update(offeringPayload, {
          where: { id: existing.id },
          transaction: t,
        });
        targetOffering = existing;
        offeringsUpdated++;
      } else {
        targetOffering = await PlanOffering.create(offeringPayload, { transaction: t });
        offeringsCreated++;
      }

      // Sections copy logic:
      // If target offering already has ANY locked or MANUAL section, do NOT overwrite
      const existingSections = existing ? (existing.sections || []) : [];
      const hasProtectedSections = existingSections.some(s => s.locked || s.source === 'MANUAL');

      if (hasProtectedSections) {
        warnings.push(`Sections preserved for ${targetKey} (contains locked or manual section)`);
        continue;
      }

      // Remove existing copy-forward sections if re-running
      if (existingSections.length > 0) {
        await PlanSection.destroy({
          where: { offering_id: targetOffering.id, source: 'COPY_FORWARD' },
          transaction: t,
        });
      }

      // Recreate sections
      const totalSections = Math.max(1, src.sections.length);
      const singleSuffix = cycle.config?.single_section_suffix || 'NONE';
      const matchedRule = resolveRule(sectionRules, targetBatch, parsedSem);

      let seq = 1;
      for (const srcSec of src.sections) {
        const letters = lettersFor(seq - 1);
        const secId = buildSectionId(matchedRule, parsedSem, letters, {
          totalSections,
          singleSectionSuffix: singleSuffix,
        });

        const createdSec = await PlanSection.create(
          {
            cycle_id: cycle.id,
            offering_id: targetOffering.id,
            batch: targetBatch,
            semester: canonicalSemester,
            course_code: courseCode,
            seq,
            section_id: secId || null,
            section_letters: letters,
            is_merged: false,
            capacity: srcSec.capacity || 40,
            enrolled: 0,
            major_attribute: null, // inherit
            minor_attribute: null,
            remark: null, // Remarks are last year's; never copied
            source: 'COPY_FORWARD',
            locked: false,
            status: 'ACTIVE',
          },
          { transaction: t }
        );
        sectionsCreated++;

        // Faculty copying
        if (facultyMode !== 'NONE' && Array.isArray(srcSec.faculty) && srcSec.faculty.length > 0) {
          for (const f of srcSec.faculty) {
            const empType = f.employment_type || 'Regular';
            const isRegular = /regular/i.test(empType);

            if (facultyMode === 'REGULAR_ONLY' && !isRegular) {
              continue;
            }

            const rawName = f.faculty_name_raw || f.faculty_name || '';
            const linkRes = facultyLinker.link(rawName, {
              departmentId: targetOffering.department_id,
            });

            await PlanSectionFaculty.create(
              {
                section_pk: createdSec.id,
                role: f.role || 'PRIMARY',
                faculty_id: linkRes.faculty_id,
                faculty_name_raw: rawName || 'TBD',
                is_tbd: linkRes.is_tbd,
                is_new: false,
                employment_type: empType,
                credits: f.credits || targetOffering.credits,
                assigned_by: user?.userId ? parseInt(user.userId, 10) : null,
              },
              { transaction: t }
            );
          }
        }

        seq++;
      }
    }

    // Save run in cycle config
    const runs = cycle.config.runs || {};
    runs.copy_forward = {
      at: new Date().toISOString(),
      by: user?.userId || null,
      source: sourceMode,
      offerings_created: offeringsCreated,
      offerings_updated: offeringsUpdated,
      sections_created: sectionsCreated,
      skipped,
      collisions_count: collisions.length,
    };
    cycle.config = { ...cycle.config, runs };
    cycle.updated_at = new Date();
    await cycle.save({ transaction: t });

    await t.commit();

    if (onProgress) onProgress(90);

    const summary = {
      offerings_created: offeringsCreated,
      offerings_updated: offeringsUpdated,
      sections_created: sectionsCreated,
      skipped,
      collisions,
      warnings,
    };

    await logAudit({
      cycleId: cycle.id,
      entity: 'CYCLE',
      entityId: cycle.id,
      action: 'COPY_FORWARD_RUN',
      after: {
        source: sourceMode,
        offerings_created: offeringsCreated,
        sections_created: sectionsCreated,
        skipped,
        collisions_count: collisions.length,
      },
      user,
    });

    if (onProgress) onProgress(100);

    return summary;
  } catch (err) {
    await t.rollback();
    console.error('[copyForwardService.runCopyForward] Failed:', err);
    throw err;
  }
}

module.exports = {
  runCopyForward,
};
