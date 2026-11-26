// server/service/planning/facultyAssign.js
'use strict';

const sequelize = require('../../config/connection');
const { PlanOffering, PlanSection, PlanSectionFaculty, PlanCycle, PlanSubmission } = require('../../models/planning');
const Faculty = require('../../models/Faculty');
const permissionGate = require('./permissionGate');
const { assertCapacityCompleted } = require('./workflow/stageGuard');
const { normalizeName } = require('./normalizers');
const { isActiveToken } = require('./activeFlag');
const { buildFacultyIndex } = require('./facultyLinker');
const { sectionFindings } = require('./sectionFindings');
const { plannedLoad } = require('./facultyLoad');
const { logAudit } = require('../../service/planning/auditLogger');
const { fetchSectionRow } = require('../../modules/planning/controllers/planning/gridController');

const DEFAULT_EMPLOYMENT_TYPES = ['Regular', 'Visiting', 'Adjunct', 'Academic Specialist'];

/**
 * Normalizes raw employment type string into canonical config type.
 * @param {string|null|undefined} raw
 * @param {string[]} allowedTypes
 * @returns {string|null}
 */
function normalizeEmploymentType(raw, allowedTypes = DEFAULT_EMPLOYMENT_TYPES) {
  if (!raw) return null;
  const str = String(raw).trim();
  const lower = str.toLowerCase();

  for (const t of allowedTypes) {
    if (t.toLowerCase() === lower) return t;
  }
  // Common variants
  if (lower.includes('visiting')) return 'Visiting';
  if (lower.includes('regular') || lower.includes('permanent')) return 'Regular';
  if (lower.includes('adjunct')) return 'Adjunct';
  if (lower.includes('specialist')) return 'Academic Specialist';

  return str;
}

/**
 * Pure calculation & validation of faculty assignment before DB write.
 *
 * @param {object} current - { offeringCredits, departmentId, currentPrimary, currentSecondary }
 * @param {object} body - { primary, secondary, remark }
 * @param {object} ctx - { config, facultyLinker, facultyById }
 * @returns {{ targetPrimary: object|null, targetSecondary: object|null, remark: string|undefined, warnings: string[], error?: { http: number, code: string, message: string } }}
 */
function planAssignment(current, body = {}, ctx = {}) {
  const cfg = ctx.config || {};
  const allowedEmploymentTypes = cfg.employment_types || DEFAULT_EMPLOYMENT_TYPES;
  const warnings = [];

  const C = Number(current.offeringCredits !== undefined ? current.offeringCredits : (current.credits || 0));

  // Determine effective targets
  let targetPrimary = body.primary === undefined ? (current.currentPrimary || null) : body.primary;
  let targetSecondary = body.secondary === undefined ? (current.currentSecondary || null) : body.secondary;

  // Clone objects to avoid mutation of input
  if (targetPrimary) targetPrimary = { ...targetPrimary };
  if (targetSecondary) targetSecondary = { ...targetSecondary };

  // Rule 7: Removing PRIMARY while SECONDARY exists -> 422 SF_REQUIRES_PF
  const hasSecondary = targetSecondary !== null && targetSecondary !== undefined && !targetSecondary.is_tbd;
  const hasPrimary = targetPrimary !== null && targetPrimary !== undefined && !targetPrimary.is_tbd;

  if (targetPrimary === null && hasSecondary) {
    return {
      error: {
        http: 422,
        code: 'SF_REQUIRES_PF',
        message: 'Secondary faculty cannot exist without a valid primary faculty.',
      },
    };
  }

  // Resolve person for PRIMARY
  if (targetPrimary) {
    if (targetPrimary.is_tbd) {
      targetPrimary.name_raw = 'TBD';
      targetPrimary.faculty_id = null;
      targetPrimary.is_tbd = true;
    } else if (targetPrimary.faculty_id) {
      const fac = ctx.facultyById?.get(Number(targetPrimary.faculty_id));
      if (!fac) {
        return {
          error: {
            http: 400,
            code: 'FACULTY_NOT_FOUND',
            message: `Faculty ID ${targetPrimary.faculty_id} not found.`,
          },
        };
      }
      if (!isActiveToken(fac.active, cfg)) {
        warnings.push('INACTIVE_FACULTY');
      }
      targetPrimary.name_raw = fac.name;
      if (!targetPrimary.employment_type && fac.regular_visiting) {
        targetPrimary.employment_type = normalizeEmploymentType(fac.regular_visiting, allowedEmploymentTypes);
      }
    } else if (targetPrimary.name_raw) {
      const rawName = String(targetPrimary.name_raw).trim();
      if (rawName.toLowerCase() === 'tbd') {
        targetPrimary.name_raw = 'TBD';
        targetPrimary.faculty_id = null;
        targetPrimary.is_tbd = true;
      } else {
        if (ctx.facultyLinker) {
          const linkRes = ctx.facultyLinker.link(rawName, { departmentId: current.departmentId });
          if (['ALIAS', 'EXACT', 'EXACT_DEPT'].includes(linkRes.confidence)) {
            targetPrimary.faculty_id = linkRes.faculty_id;
            const fac = ctx.facultyById?.get(Number(linkRes.faculty_id));
            if (fac && !targetPrimary.employment_type && fac.regular_visiting) {
              targetPrimary.employment_type = normalizeEmploymentType(fac.regular_visiting, allowedEmploymentTypes);
            }
          } else {
            targetPrimary.faculty_id = null;
            warnings.push('UNLINKED_NAME');
            if (linkRes.confidence === 'AMBIGUOUS') {
              warnings.push('AMBIGUOUS_NAME');
            }
          }
        }
      }
    }

    if (targetPrimary.is_new && targetPrimary.faculty_id) {
      return {
        error: {
          http: 400,
          code: 'VALIDATION',
          message: 'is_new is only permitted for visiting faculty without existing faculty_id.',
        },
      };
    }

    if (targetPrimary.employment_type) {
      const normEmp = normalizeEmploymentType(targetPrimary.employment_type, allowedEmploymentTypes);
      if (!allowedEmploymentTypes.includes(normEmp)) {
        return {
          error: {
            http: 400,
            code: 'VALIDATION',
            message: `Invalid employment_type: "${targetPrimary.employment_type}". Allowed types: ${allowedEmploymentTypes.join(', ')}`,
          },
        };
      }
      targetPrimary.employment_type = normEmp;
    }
  }

  // Resolve person for SECONDARY
  if (targetSecondary) {
    if (targetSecondary.is_tbd) {
      targetSecondary.name_raw = 'TBD';
      targetSecondary.faculty_id = null;
      targetSecondary.is_tbd = true;
    } else if (targetSecondary.faculty_id) {
      const fac = ctx.facultyById?.get(Number(targetSecondary.faculty_id));
      if (!fac) {
        return {
          error: {
            http: 400,
            code: 'FACULTY_NOT_FOUND',
            message: `Faculty ID ${targetSecondary.faculty_id} not found.`,
          },
        };
      }
      if (!isActiveToken(fac.active, cfg)) {
        warnings.push('INACTIVE_FACULTY');
      }
      targetSecondary.name_raw = fac.name;
      if (!targetSecondary.employment_type && fac.regular_visiting) {
        targetSecondary.employment_type = normalizeEmploymentType(fac.regular_visiting, allowedEmploymentTypes);
      }
    } else if (targetSecondary.name_raw) {
      const rawName = String(targetSecondary.name_raw).trim();
      if (rawName.toLowerCase() === 'tbd') {
        targetSecondary.name_raw = 'TBD';
        targetSecondary.faculty_id = null;
        targetSecondary.is_tbd = true;
      } else {
        if (ctx.facultyLinker) {
          const linkRes = ctx.facultyLinker.link(rawName, { departmentId: current.departmentId });
          if (['ALIAS', 'EXACT', 'EXACT_DEPT'].includes(linkRes.confidence)) {
            targetSecondary.faculty_id = linkRes.faculty_id;
            const fac = ctx.facultyById?.get(Number(linkRes.faculty_id));
            if (fac && !targetSecondary.employment_type && fac.regular_visiting) {
              targetSecondary.employment_type = normalizeEmploymentType(fac.regular_visiting, allowedEmploymentTypes);
            }
          } else {
            targetSecondary.faculty_id = null;
            warnings.push('UNLINKED_NAME');
            if (linkRes.confidence === 'AMBIGUOUS') {
              warnings.push('AMBIGUOUS_NAME');
            }
          }
        }
      }
    }

    if (targetSecondary.employment_type) {
      const normEmp = normalizeEmploymentType(targetSecondary.employment_type, allowedEmploymentTypes);
      if (!allowedEmploymentTypes.includes(normEmp)) {
        return {
          error: {
            http: 400,
            code: 'VALIDATION',
            message: `Invalid employment_type: "${targetSecondary.employment_type}". Allowed types: ${allowedEmploymentTypes.join(', ')}`,
          },
        };
      }
      targetSecondary.employment_type = normEmp;
    }
  }

  // Rule 5: Secondary without real primary -> 422 SF_REQUIRES_PF
  if (targetSecondary && !targetSecondary.is_tbd && (!targetPrimary || targetPrimary.is_tbd)) {
    return {
      error: {
        http: 422,
        code: 'SF_REQUIRES_PF',
        message: 'Secondary faculty requires a valid primary faculty.',
      },
    };
  }

  // Rule 5: Same person as PRIMARY and SECONDARY -> 400 SAME_FACULTY
  if (targetPrimary && targetSecondary && !targetPrimary.is_tbd && !targetSecondary.is_tbd) {
    const sameId = targetPrimary.faculty_id && targetSecondary.faculty_id && targetPrimary.faculty_id === targetSecondary.faculty_id;
    const sameNorm = normalizeName(targetPrimary.name_raw) && normalizeName(targetPrimary.name_raw) === normalizeName(targetSecondary.name_raw);
    if (sameId || sameNorm) {
      return {
        error: {
          http: 400,
          code: 'SAME_FACULTY',
          message: 'The same faculty member cannot be assigned as both Primary and Secondary instructor.',
        },
      };
    }
  }

  // Rule 4: Credits derivation and validation (multiples of 0.5)
  if (targetPrimary && !targetSecondary) {
    if (targetPrimary.credits === undefined || targetPrimary.credits === null) {
      targetPrimary.credits = C;
    }
  } else if (targetPrimary && targetSecondary) {
    const pfCredOmitted = targetPrimary.credits === undefined || targetPrimary.credits === null;
    const sfCredOmitted = targetSecondary.credits === undefined || targetSecondary.credits === null;

    if (pfCredOmitted && sfCredOmitted) {
      return {
        error: {
          http: 400,
          code: 'CREDITS_REQUIRED',
          message: 'Both primary and secondary credits cannot be omitted simultaneously.',
        },
      };
    }

    if (pfCredOmitted) {
      targetPrimary.credits = Number((C - Number(targetSecondary.credits)).toFixed(1));
    } else if (sfCredOmitted) {
      targetSecondary.credits = Number((C - Number(targetPrimary.credits)).toFixed(1));
    }
  }

  // Validate credit values
  for (const slotObj of [targetPrimary, targetSecondary]) {
    if (!slotObj || slotObj.credits === undefined || slotObj.credits === null) continue;
    const cred = Number(slotObj.credits);
    if (isNaN(cred) || cred < 0 || cred > C || (cred * 10) % 5 !== 0) {
      return {
        error: {
          http: 400,
          code: 'VALIDATION',
          message: `Credits (${cred}) must be a non-negative multiple of 0.5 not exceeding course credits (${C}).`,
        },
      };
    }
    slotObj.credits = cred;
  }

  return {
    targetPrimary,
    targetSecondary,
    remark: body.remark !== undefined ? (body.remark ? String(body.remark).trim() : null) : undefined,
    warnings,
  };
}

/**
 * Main transactional section faculty assignment handler.
 *
 * @param {object} params
 * @param {number} params.sectionPk
 * @param {object} params.body
 * @param {object} params.req
 * @returns {Promise<object>} { data, findings, load_warnings, warnings }
 */
async function assignSectionFaculty({ sectionPk, body, req }) {
  const transaction = await sequelize.transaction();
  try {
    const section = await PlanSection.findByPk(sectionPk, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!section) {
      await transaction.rollback();
      const err = new Error(`Section ${sectionPk} not found`);
      err.http = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    const offering = await PlanOffering.findByPk(section.offering_id, { transaction });
    const cycle = await PlanCycle.findByPk(section.cycle_id, { transaction });
    await assertCapacityCompleted(cycle.id, { transaction });

    let submission = null;
    if (offering.department_id) {
      submission = await PlanSubmission.findOne({
        where: {
          cycle_id: cycle.id,
          department_id: offering.department_id,
        },
        transaction,
      });
    }

    // Gate checks
    const action = body.remark !== undefined ? 'REMARK_EDIT' : 'FACULTY_EDIT';
    permissionGate.assert(req, {
      action,
      cycle,
      departmentId: offering.department_id,
      submission,
    });

    // Stale check
    if (body.expected_updated_at) {
      const expected = new Date(body.expected_updated_at).getTime();
      const current = new Date(section.updated_at).getTime();
      if (expected !== current) {
        await transaction.rollback();
        const fresh = await fetchSectionRow(sectionPk);
        const err = new Error('Row has been modified concurrently.');
        err.http = 409;
        err.code = 'STALE';
        err.data = fresh;
        throw err;
      }
    }

    // Load current faculty rows
    const currentFacRows = await PlanSectionFaculty.findAll({
      where: { section_pk: sectionPk },
      raw: true,
      transaction,
    });
    const currentPrimary = currentFacRows.find(f => f.role === 'PRIMARY') || null;
    const currentSecondary = currentFacRows.find(f => f.role === 'SECONDARY') || null;

    // Load faculty linker & lookup maps
    const facultyLinker = await buildFacultyIndex();
    const facultyIdsToLoad = [];
    if (body.primary?.faculty_id) facultyIdsToLoad.push(Number(body.primary.faculty_id));
    if (body.secondary?.faculty_id) facultyIdsToLoad.push(Number(body.secondary.faculty_id));
    if (currentPrimary?.faculty_id) facultyIdsToLoad.push(Number(currentPrimary.faculty_id));
    if (currentSecondary?.faculty_id) facultyIdsToLoad.push(Number(currentSecondary.faculty_id));

    const facultyById = new Map();
    if (facultyIdsToLoad.length > 0) {
      const facRows = await Faculty.findAll({
        where: { id: facultyIdsToLoad },
        attributes: ['id', 'name', 'regular_visiting', 'active', 'workload'],
        raw: true,
        transaction,
      });
      for (const f of facRows) {
        facultyById.set(Number(f.id), f);
      }
    }

    // Plan assignment using pure logic
    const plan = planAssignment(
      {
        offeringCredits: offering.credits,
        departmentId: offering.department_id,
        currentPrimary,
        currentSecondary,
      },
      body,
      {
        config: cycle.config,
        facultyLinker,
        facultyById,
      }
    );

    if (plan.error) {
      await transaction.rollback();
      const err = new Error(plan.error.message);
      err.http = plan.error.http;
      err.code = plan.error.code;
      throw err;
    }

    const { targetPrimary, targetSecondary, remark, warnings } = plan;

    // Clear existing faculty rows for this section
    await PlanSectionFaculty.destroy({
      where: { section_pk: sectionPk },
      transaction,
    });

    const currentUserId = req.user?.userId ? parseInt(req.user.userId, 10) : null;
    const now = new Date();

    if (targetPrimary) {
      await PlanSectionFaculty.create({
        section_pk: sectionPk,
        role: 'PRIMARY',
        faculty_id: targetPrimary.faculty_id || null,
        faculty_name_raw: targetPrimary.name_raw || null,
        is_tbd: !!targetPrimary.is_tbd,
        is_new: !!targetPrimary.is_new,
        employment_type: targetPrimary.employment_type || null,
        credits: targetPrimary.credits !== undefined ? targetPrimary.credits : null,
        assigned_by: currentUserId,
        assigned_at: now,
      }, { transaction });
    }

    if (targetSecondary) {
      await PlanSectionFaculty.create({
        section_pk: sectionPk,
        role: 'SECONDARY',
        faculty_id: targetSecondary.faculty_id || null,
        faculty_name_raw: targetSecondary.name_raw || null,
        is_tbd: !!targetSecondary.is_tbd,
        is_new: !!targetSecondary.is_new,
        employment_type: targetSecondary.employment_type || null,
        credits: targetSecondary.credits !== undefined ? targetSecondary.credits : null,
        assigned_by: currentUserId,
        assigned_at: now,
      }, { transaction });
    }

    if (remark !== undefined) {
      section.remark = remark;
    }
    section.updated_at = now;
    await section.save({ transaction });

    await transaction.commit();

    // Audit log
    await logAudit({
      cycleId: cycle.id,
      entity: 'SECTION',
      entityId: section.id,
      action: 'FACULTY_SET',
      before: { primary: currentPrimary, secondary: currentSecondary, remark: section.remark },
      after: { primary: targetPrimary, secondary: targetSecondary, remark: section.remark },
      user: req.user,
    });

    // Fetch fresh row in P4 §2.2 format
    const row = await fetchSectionRow(sectionPk);
    const findings = sectionFindings(row, cycle.config);

    // Compute load warnings (V009)
    const load_warnings = [];
    const assignedFacIds = [];
    if (row.pf?.faculty_id) assignedFacIds.push(row.pf.faculty_id);
    if (row.sf?.faculty_id) assignedFacIds.push(row.sf.faculty_id);

    if (assignedFacIds.length > 0) {
      const loadMap = await plannedLoad(cycle.id, assignedFacIds);
      const facRecs = await Faculty.findAll({
        where: { id: assignedFacIds },
        attributes: ['id', 'name', 'workload'],
        raw: true,
      });

      for (const fac of facRecs) {
        const planned = loadMap.get(Number(fac.id)) || 0;
        const workload = fac.workload !== null && fac.workload !== undefined
          ? Number(fac.workload)
          : (cycle.workload_credits_per_faculty || 12);

        if (planned > workload) {
          load_warnings.push({
            faculty_id: Number(fac.id),
            name: fac.name,
            planned,
            workload,
          });
        }
      }
    }

    return {
      data: row,
      findings,
      load_warnings,
      warnings,
    };
  } catch (err) {
    if (transaction && !transaction.finished) {
      await transaction.rollback();
    }
    throw err;
  }
}

/**
 * Bulk assigns faculty across multiple sections inside independent savepoints.
 *
 * @param {object} params
 * @param {number[]} params.sectionPks
 * @param {object} [params.primary]
 * @param {object} [params.secondary]
 * @param {string} [params.remark]
 * @param {'FILL_EMPTY'|'OVERWRITE'} [params.mode='FILL_EMPTY']
 * @param {object} params.req
 * @returns {Promise<{ updated: number, skipped: Array<{ section_pk: number, reason: string }>, load_warnings: Array<object> }>}
 */
async function bulkAssign({ sectionPks, primary, secondary, remark, mode = 'FILL_EMPTY', req }) {
  const pks = Array.from(new Set(sectionPks.map(Number).filter(n => !isNaN(n))));
  let updated = 0;
  const skipped = [];

  if (pks.length === 0) {
    return { updated: 0, skipped: [], load_warnings: [] };
  }

  const sections = await PlanSection.findAll({
    where: { id: pks },
    include: [{ model: PlanOffering, as: 'offering' }],
  });

  const sectionMap = new Map();
  for (const s of sections) {
    sectionMap.set(s.id, s);
  }

  let cycle = null;
  if (sections.length > 0) {
    cycle = await PlanCycle.findByPk(sections[0].cycle_id);
    if (sections.some(section => section.cycle_id !== cycle.id)) {
      const err = new Error('Bulk faculty assignment cannot span multiple planning cycles.');
      err.http = 400;
      err.code = 'CROSS_CYCLE_BULK_ASSIGNMENT';
      throw err;
    }
    await assertCapacityCompleted(cycle.id);
  }

  const touchedFacultyIds = new Set();

  for (const pk of pks) {
    const sec = sectionMap.get(pk);
    if (!sec) {
      skipped.push({ section_pk: pk, reason: 'NOT_FOUND' });
      continue;
    }

    // Permission check
    const allowed = permissionGate.canDo(req, 'FACULTY_EDIT', {
      cycle,
      departmentId: sec.offering?.department_id,
    });

    if (!allowed) {
      skipped.push({ section_pk: pk, reason: 'OUT_OF_SCOPE' });
      continue;
    }

    // Mode check: FILL_EMPTY skips if already has PRIMARY
    if (mode === 'FILL_EMPTY') {
      const hasPrimary = await PlanSectionFaculty.count({
        where: { section_pk: pk, role: 'PRIMARY' },
      });
      if (hasPrimary > 0) {
        skipped.push({ section_pk: pk, reason: 'ALREADY_ASSIGNED' });
        continue;
      }
    }

    // Credit check
    const C = Number(sec.offering?.credits || 0);
    if (secondary && secondary.credits !== undefined && Number(secondary.credits) >= C) {
      skipped.push({ section_pk: pk, reason: 'SF_CREDITS_TOO_LARGE' });
      continue;
    }

    try {
      await assignSectionFaculty({
        sectionPk: pk,
        body: { primary, secondary, remark },
        req,
      });
      updated++;
      if (primary?.faculty_id) touchedFacultyIds.add(Number(primary.faculty_id));
      if (secondary?.faculty_id) touchedFacultyIds.add(Number(secondary.faculty_id));
    } catch (assignErr) {
      skipped.push({ section_pk: pk, reason: assignErr.code || 'ASSIGN_FAILED' });
    }
  }

  // Load warnings across touched faculty
  const load_warnings = [];
  if (cycle && touchedFacultyIds.size > 0) {
    const ids = Array.from(touchedFacultyIds);
    const loadMap = await plannedLoad(cycle.id, ids);
    const facRecs = await Faculty.findAll({
      where: { id: ids },
      attributes: ['id', 'name', 'workload'],
      raw: true,
    });

    for (const fac of facRecs) {
      const planned = loadMap.get(Number(fac.id)) || 0;
      const workload = fac.workload !== null && fac.workload !== undefined
        ? Number(fac.workload)
        : (cycle.workload_credits_per_faculty || 12);

      if (planned > workload) {
        load_warnings.push({
          faculty_id: Number(fac.id),
          name: fac.name,
          planned,
          workload,
        });
      }
    }
  }

  return {
    updated,
    skipped,
    load_warnings,
  };
}

module.exports = {
  planAssignment,
  assignSectionFaculty,
  bulkAssign,
  normalizeEmploymentType,
};
