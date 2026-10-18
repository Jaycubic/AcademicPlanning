// server/service/planning/crosslist/crosslistService.js
'use strict';

const { Op } = require('sequelize');
const { assertEditable } = require('../workflow/stageGuard');
const { bumpVersion } = require('../workflow/stageService');
const { logAudit } = require('../auditLogger');
const { normalizeCourseCode, parseConflictCodes } = require('./ruleParser');
const {
  cleanScopeName,
  appliesToStudent,
  expandMasterRulesForBatches,
} = require('./conflictIndex');
const { normalizeStoredAcademicYear } = require('../planningConfig');
const { registerStageExport, addTableSheet } = require('../workflow/exportKit');

/**
 * Helper to get clean user ID
 */
function getUserId(user) {
  if (!user) return null;
  return user.userId ? parseInt(user.userId, 10) : (user.id ? parseInt(user.id, 10) : null);
}

/**
 * Returns scope batches configured for this cycle.
 */
async function getScopeBatches(cycleId) {
  const { PlanCycle } = require('../../../models/planning');
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) return [];

  const configured = cycle.config?.allocation?.batches;
  if (Array.isArray(configured) && configured.length > 0) {
    return configured;
  }

  // Fallback: use setupService.getSetup to get eligible in-scope batches
  try {
    const setupService = require('../workflow/setupService');
    const setupData = await setupService.getSetup(cycleId);
    if (setupData?.scope?.selected_batches?.length > 0) {
      return setupData.scope.selected_batches;
    }
  } catch (_) {}

  // Fallback: distinct batches from Annexure for this cycle's annexure academic year
  const Annexure = require('../../../models/Annexure');
  const storedAcademicYear = cycle.annexure_academic_year || cycle.academic_year;
  const rows = await Annexure.findAll({
    attributes: [[Annexure.sequelize.fn('DISTINCT', Annexure.sequelize.col('batch')), 'batch']],
    where: {
      academic_year: normalizeStoredAcademicYear(storedAcademicYear) || storedAcademicYear,
    },
    raw: true,
  });
  return rows.map(r => r.batch).filter(Boolean);
}

/**
 * Snapshots rules from app.negative_prerequisites (master table) into app.plan_cross_listing_rule.
 * Idempotent: Never overwrites rows that have been edited by an admin (updated_by IS NOT NULL or source = 'MANUAL').
 *
 * @param {number|string} cycleId
 * @param {string[]} [scopeBatches]
 * @param {object} [user]
 * @returns {Promise<{ count: number, created: number, updated: number, preserved: number }>}
 */
async function snapshotFromMaster(cycleId, scopeBatches = null, user = null) {
  await assertEditable(cycleId, 'CROSSLIST');

  const NegativePrerequisite = require('../../../models/NegativePrerequisite');
  const { PlanCrossListingRule } = require('../../../models/planning');

  const batches = (Array.isArray(scopeBatches) && scopeBatches.length > 0)
    ? scopeBatches
    : await getScopeBatches(cycleId);

  if (batches.length === 0) {
    return { count: 0, created: 0, updated: 0, preserved: 0 };
  }

  // Master negative rules are academic-year independent. UG source rules are
  // copied to each in-scope UG batch while preserving their major/minor limits.
  const masterRules = expandMasterRulesForBatches(
    await NegativePrerequisite.findAll({ raw: true }),
    batches
  );

  // Fetch existing cycle rules
  const existingRules = await PlanCrossListingRule.findAll({
    where: { cycle_id: cycleId },
  });

  // Key existing rules by (batch, major, minor, course_code)
  const existingMap = new Map();
  for (const er of existingRules) {
    const key = `${cleanScopeName(er.batch)}::${cleanScopeName(er.major)}::${cleanScopeName(er.minor)}::${normalizeCourseCode(er.course_code)}`;
    existingMap.set(key, er);
  }

  let createdCount = 0;
  let updatedCount = 0;
  let preservedCount = 0;

  for (const master of masterRules) {
    const mainCode = normalizeCourseCode(master.course_code);
    if (!mainCode) continue;

    const key = `${cleanScopeName(master.batch)}::${cleanScopeName(master.major)}::${cleanScopeName(master.minor)}::${mainCode}`;
    const parsedConflicts = parseConflictCodes(master.conflict_codes || master.negative_prerequisites)
      .filter(c => c !== mainCode);

    const existing = existingMap.get(key);

    if (existing) {
      // If admin modified it (updated_by is set or source is MANUAL), preserve admin decisions!
      if (existing.updated_by !== null || existing.source === 'MANUAL') {
        preservedCount++;
        continue;
      }

      // Update snapshot if master changed
      const currentConflicts = (existing.conflict_codes || []).slice().sort().join(',');
      const newConflicts = parsedConflicts.slice().sort().join(',');

      if (currentConflicts !== newConflicts || existing.master_rule_id !== master.id) {
        existing.conflict_codes = parsedConflicts;
        existing.master_rule_id = master.id;
        existing.updated_at = new Date();
        await existing.save();
        updatedCount++;
      } else {
        preservedCount++;
      }
    } else {
      // Create new snapshot row
      await PlanCrossListingRule.create({
        cycle_id: cycleId,
        batch: master.batch,
        major: master.major || null,
        minor: master.minor || null,
        course_code: mainCode,
        conflict_codes: parsedConflicts,
        source: 'MASTER',
        master_rule_id: master.id,
        status: 'ACTIVE',
        created_by: getUserId(user),
        created_at: new Date(),
        updated_at: new Date(),
      });
      createdCount++;
    }
  }

  await bumpVersion(cycleId, 'CROSSLIST');

  await logAudit({
    cycleId,
    entity: 'CROSSLIST',
    action: 'SNAPSHOT_FROM_MASTER',
    after: { created: createdCount, updated: updatedCount, preserved: preservedCount },
    user,
  });

  return {
    count: masterRules.length,
    created: createdCount,
    updated: updatedCount,
    preserved: preservedCount,
  };
}

/**
 * Lists rules with filtering, search, pagination, and summary statistics.
 */
async function listRules(cycleId, query = {}) {
  const { PlanCrossListingRule } = require('../../../models/planning');

  const where = { cycle_id: cycleId };
  const search = String(query.search || '').trim();

  if (query.batch) {
    const batches = String(query.batch).split(',').map(b => b.trim()).filter(Boolean);
    if (batches.length > 0) where.batch = { [Op.in]: batches };
  }

  if (query.major) {
    const majors = String(query.major).split(',').map(m => m.trim());
    const nonNull = majors.filter(Boolean);
    const hasBlank = majors.includes('');
    const conditions = [];
    if (nonNull.length > 0) conditions.push({ [Op.in]: nonNull });
    if (hasBlank) conditions.push({ [Op.or]: [{ [Op.is]: null }, { [Op.eq]: '' }] });
    if (conditions.length > 0) where.major = { [Op.or]: conditions };
  }

  if (query.minor) {
    const minors = String(query.minor).split(',').map(m => m.trim());
    const nonNull = minors.filter(Boolean);
    const hasBlank = minors.includes('');
    const conditions = [];
    if (nonNull.length > 0) conditions.push({ [Op.in]: nonNull });
    if (hasBlank) conditions.push({ [Op.or]: [{ [Op.is]: null }, { [Op.eq]: '' }] });
    if (conditions.length > 0) where.minor = { [Op.or]: conditions };
  }

  if (query.course_code) {
    where.course_code = { [Op.iLike]: `%${String(query.course_code).trim()}%` };
  }

  if (query.status) {
    const statuses = String(query.status).split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
    if (statuses.length > 0) where.status = { [Op.in]: statuses };
  }

  if (query.source) {
    where.source = String(query.source).toUpperCase();
  }

  if (search) {
    where[Op.or] = [
      { batch: { [Op.iLike]: `%${search}%` } },
      { major: { [Op.iLike]: `%${search}%` } },
      { minor: { [Op.iLike]: `%${search}%` } },
      { course_code: { [Op.iLike]: `%${search}%` } },
      { note: { [Op.iLike]: `%${search}%` } },
    ];
  }

  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = parseInt(query.limit, 10) || 100;
  const offset = (page - 1) * limit;

  const sortField = query.sortField || 'batch';
  const sortDir = (query.sortDir || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';

  const { count, rows } = await PlanCrossListingRule.findAndCountAll({
    where,
    limit: limit > 0 ? limit : undefined,
    offset: limit > 0 ? offset : undefined,
    order: [[sortField, sortDir], ['course_code', 'ASC']],
  });

  // Calculate summary stats for the entire cycle
  const allCycleRules = await PlanCrossListingRule.findAll({
    where: { cycle_id: cycleId },
    attributes: ['status', 'source', 'course_code', 'batch'],
    raw: true,
  });

  let activeCount = 0;
  let disabledCount = 0;
  let removedCount = 0;
  let manualCount = 0;
  const courseSet = new Set();
  const batchSet = new Set();

  for (const r of allCycleRules) {
    if (r.status === 'ACTIVE') activeCount++;
    else if (r.status === 'DISABLED') disabledCount++;
    else if (r.status === 'REMOVED') removedCount++;

    if (r.source === 'MANUAL') manualCount++;
    if (r.course_code) courseSet.add(r.course_code);
    if (r.batch) batchSet.add(r.batch);
  }

  return {
    data: rows,
    total: count,
    page,
    pages: limit > 0 ? Math.ceil(count / limit) : 1,
    stats: {
      activeCount,
      disabledCount,
      removedCount,
      manualCount,
      coursesCovered: courseSet.size,
      batchesCovered: batchSet.size,
    },
  };
}

/**
 * Creates a manual cross-listing rule for the cycle.
 */
async function createRule(cycleId, ruleDraft, user) {
  await assertEditable(cycleId, 'CROSSLIST');

  const { PlanCrossListingRule } = require('../../../models/planning');

  const batch = String(ruleDraft.batch || '').trim();
  const mainCode = normalizeCourseCode(ruleDraft.course_code);
  const rawConflicts = ruleDraft.conflict_codes || [];
  const parsedConflicts = parseConflictCodes(rawConflicts).filter(c => c !== mainCode);

  if (!batch) {
    const error = new Error('Batch is required for cross-listing rule');
    error.status = 400;
    throw error;
  }
  if (!mainCode) {
    const error = new Error('Course code is required');
    error.status = 400;
    throw error;
  }
  if (parsedConflicts.length === 0) {
    const error = new Error('At least one conflicting course code is required');
    error.status = 400;
    throw error;
  }

  // Check unique constraint for this cycle
  const existing = await PlanCrossListingRule.findOne({
    where: {
      cycle_id: cycleId,
      batch,
      major: ruleDraft.major ? String(ruleDraft.major).trim() : null,
      minor: ruleDraft.minor ? String(ruleDraft.minor).trim() : null,
      course_code: mainCode,
    },
  });

  if (existing) {
    const error = new Error(`Rule for ${mainCode} already exists in ${batch}`);
    error.status = 409;
    throw error;
  }

  const newRule = await PlanCrossListingRule.create({
    cycle_id: cycleId,
    batch,
    major: ruleDraft.major ? String(ruleDraft.major).trim() : null,
    minor: ruleDraft.minor ? String(ruleDraft.minor).trim() : null,
    course_code: mainCode,
    conflict_codes: parsedConflicts,
    source: 'MANUAL',
    status: 'ACTIVE',
    note: ruleDraft.note ? String(ruleDraft.note).trim() : null,
    created_by: getUserId(user),
    created_at: new Date(),
    updated_at: new Date(),
  });

  // Automatically maintain vice-versa / reciprocal rules
  for (const conflictCode of parsedConflicts) {
    if (conflictCode === mainCode) continue;
    const recip = await PlanCrossListingRule.findOne({
      where: {
        cycle_id: cycleId,
        batch,
        major: ruleDraft.major ? String(ruleDraft.major).trim() : null,
        minor: ruleDraft.minor ? String(ruleDraft.minor).trim() : null,
        course_code: conflictCode,
      },
    });

    if (recip) {
      const current = (recip.conflict_codes || []).map(normalizeCourseCode);
      if (!current.includes(mainCode)) {
        recip.conflict_codes = [...current, mainCode];
        recip.updated_at = new Date();
        await recip.save();
      }
    } else {
      await PlanCrossListingRule.create({
        cycle_id: cycleId,
        batch,
        major: ruleDraft.major ? String(ruleDraft.major).trim() : null,
        minor: ruleDraft.minor ? String(ruleDraft.minor).trim() : null,
        course_code: conflictCode,
        conflict_codes: [mainCode],
        source: 'MANUAL',
        status: 'ACTIVE',
        note: `Reciprocal rule for ${mainCode}`,
        created_by: getUserId(user),
        created_at: new Date(),
        updated_at: new Date(),
      });
    }
  }

  await bumpVersion(cycleId, 'CROSSLIST');

  await logAudit({
    cycleId,
    entity: 'CROSSLIST',
    entityId: newRule.id,
    action: 'CREATE_RULE',
    after: newRule.toJSON(),
    user,
  });

  return newRule;
}

/**
 * Updates an existing cross-listing rule.
 */
async function updateRule(cycleId, ruleId, updates, user) {
  await assertEditable(cycleId, 'CROSSLIST');

  const { PlanCrossListingRule } = require('../../../models/planning');

  const rule = await PlanCrossListingRule.findOne({
    where: { id: ruleId, cycle_id: cycleId },
  });

  if (!rule) {
    const error = new Error(`Rule ${ruleId} not found in cycle ${cycleId}`);
    error.status = 404;
    throw error;
  }

  const before = rule.toJSON();

  if (updates.course_code) {
    rule.course_code = normalizeCourseCode(updates.course_code);
  }
  if (updates.conflict_codes !== undefined) {
    rule.conflict_codes = parseConflictCodes(updates.conflict_codes).filter(c => c !== rule.course_code);
  }
  if (updates.batch !== undefined) {
    rule.batch = String(updates.batch).trim();
  }
  if (updates.major !== undefined) {
    rule.major = updates.major ? String(updates.major).trim() : null;
  }
  if (updates.minor !== undefined) {
    rule.minor = updates.minor ? String(updates.minor).trim() : null;
  }
  if (updates.note !== undefined) {
    rule.note = updates.note ? String(updates.note).trim() : null;
  }
  if (updates.status !== undefined) {
    const s = String(updates.status).toUpperCase();
    if (['ACTIVE', 'DISABLED', 'REMOVED'].includes(s)) {
      rule.status = s;
    }
  }

  rule.updated_by = getUserId(user);
  rule.updated_at = new Date();
  await rule.save();

  await bumpVersion(cycleId, 'CROSSLIST');

  await logAudit({
    cycleId,
    entity: 'CROSSLIST',
    entityId: rule.id,
    action: 'UPDATE_RULE',
    before,
    after: rule.toJSON(),
    user,
  });

  return rule;
}

/**
 * Sets status of a rule (ACTIVE | DISABLED | REMOVED).
 */
async function setStatus(cycleId, ruleId, status, user) {
  const normStatus = String(status).toUpperCase();
  if (!['ACTIVE', 'DISABLED', 'REMOVED'].includes(normStatus)) {
    const error = new Error(`Invalid status: ${status}. Must be ACTIVE, DISABLED, or REMOVED.`);
    error.status = 400;
    throw error;
  }
  return await updateRule(cycleId, ruleId, { status: normStatus }, user);
}

/**
 * Bulk updates status for multiple rules.
 */
async function bulkSetStatus(cycleId, ruleIds, status, user) {
  await assertEditable(cycleId, 'CROSSLIST');

  const normStatus = String(status).toUpperCase();
  if (!['ACTIVE', 'DISABLED', 'REMOVED'].includes(normStatus)) {
    const error = new Error(`Invalid status: ${status}`);
    error.status = 400;
    throw error;
  }

  if (!Array.isArray(ruleIds) || ruleIds.length === 0) {
    return { count: 0 };
  }

  const { PlanCrossListingRule } = require('../../../models/planning');

  const [updatedCount] = await PlanCrossListingRule.update(
    {
      status: normStatus,
      updated_by: getUserId(user),
      updated_at: new Date(),
    },
    {
      where: {
        cycle_id: cycleId,
        id: { [Op.in]: ruleIds },
      },
    }
  );

  await bumpVersion(cycleId, 'CROSSLIST');

  await logAudit({
    cycleId,
    entity: 'CROSSLIST',
    action: 'BULK_SET_STATUS',
    after: { ruleIds, status: normStatus, updatedCount },
    user,
  });

  return { count: updatedCount };
}

/**
 * Live preview of how many students would be affected by a rule.
 */
async function impactPreview(cycleId, ruleDraft) {
  const StudentsMajorMinor = require('../../../models/StudentsMajorMinor');
  const AnnexureStudentCourses = require('../../../models/AnnexureStudentCourses');
  const { PlanAllocation } = require('../../../models/planning');

  const batch = String(ruleDraft.batch || '').trim();
  const mainCode = normalizeCourseCode(ruleDraft.course_code);
  const conflicts = parseConflictCodes(ruleDraft.conflict_codes).filter(c => c !== mainCode);

  if (!batch || !mainCode || conflicts.length === 0) {
    return { matchingStudentsCount: 0, conflictingStudentsCount: 0, sampleStudents: [] };
  }

  // 1. Find all active students in the batch
  const allStudents = await StudentsMajorMinor.findAll({
    where: { batch },
    attributes: ['student_id', 'student_name', 'batch', 'major', 'secondary_major', 'minor'],
    raw: true,
  });

  // Filter students who match this rule's scope
  const matchingStudents = allStudents.filter(stu =>
    appliesToStudent(
      { batch, major: ruleDraft.major, minor: ruleDraft.minor, status: 'ACTIVE' },
      stu
    )
  );

  if (matchingStudents.length === 0) {
    return { matchingStudentsCount: 0, conflictingStudentsCount: 0, sampleStudents: [] };
  }

  const studentIds = matchingStudents.map(s => s.student_id);

  // 2. Check if students hold both mainCode and any conflict code in PlanAllocation or AnnexureStudentCourses
  let records = [];
  try {
    records = await PlanAllocation.findAll({
      where: {
        cycle_id: cycleId,
        student_id: { [Op.in]: studentIds },
        course_code: { [Op.in]: [mainCode, ...conflicts] },
      },
      attributes: ['student_id', 'course_code'],
      raw: true,
    });
  } catch (err) {
    // If PlanAllocation is empty or not yet filled, fallback to AnnexureStudentCourses
    records = await AnnexureStudentCourses.findAll({
      where: {
        student_id: { [Op.in]: studentIds },
        course_code: { [Op.in]: [mainCode, ...conflicts] },
      },
      attributes: ['student_id', 'course_code'],
      raw: true,
    });
  }

  const coursesByStudent = new Map();
  for (const r of records) {
    if (!coursesByStudent.has(r.student_id)) {
      coursesByStudent.set(r.student_id, new Set());
    }
    coursesByStudent.get(r.student_id).add(normalizeCourseCode(r.course_code));
  }

  const conflictingStudents = [];
  for (const stu of matchingStudents) {
    const courses = coursesByStudent.get(stu.student_id);
    if (!courses) continue;

    const hasMain = courses.has(mainCode);
    const hasConflict = conflicts.some(c => courses.has(c));

    if (hasMain && hasConflict) {
      conflictingStudents.push({
        student_id: stu.student_id,
        student_name: stu.student_name,
        major: stu.major,
      });
    }
  }

  return {
    matchingStudentsCount: matchingStudents.length,
    conflictingStudentsCount: conflictingStudents.length,
    sampleStudents: conflictingStudents.slice(0, 10),
  };
}

/**
 * Compares fresh Google Sheet data with the cycle's snapshot without changing
 * the shared master table. DOES NOT auto-apply! Returns { added, changed, removedInMaster }.
 */
async function pullFreshMaster(cycleId, { refreshMaster = true } = {}) {
  const NegativePrerequisite = require('../../../models/NegativePrerequisite');
  const { PlanCrossListingRule } = require('../../../models/planning');

  let importResult = { success: true, message: 'Compared with the current master records; no sheet import was run.' };
  let sheetRules = null;
  if (refreshMaster) {
    const { importNegativeCourseData } = require('../../../controllers/importNegativeCourseController');
    const sheetResult = await importNegativeCourseData({ persist: false });
    if (!sheetResult?.success) {
      const error = new Error(sheetResult?.message || 'The master cross-listing sheet could not be imported.');
      error.status = 502;
      error.code = 'MASTER_IMPORT_FAILED';
      throw error;
    }
    if (!Array.isArray(sheetResult.records)) {
      const error = new Error('The Google Sheet import returned no records.');
      error.status = 502;
      error.code = 'MASTER_IMPORT_INVALID_RESULT';
      throw error;
    }
    sheetRules = sheetResult.records;
    importResult = { success: true, message: sheetResult.message };
  }

  // 2. Fetch shared master rules or filter the sheet rows to this cycle's scope
  const batches = await getScopeBatches(cycleId);
  const sourceRules = sheetRules || await NegativePrerequisite.findAll({ raw: true });
  const masterRules = expandMasterRulesForBatches(sourceRules, batches);

  // 3. Fetch cycle snapshot
  const snapshotRules = await PlanCrossListingRule.findAll({
    where: { cycle_id: cycleId },
    raw: true,
  });

  const masterMap = new Map();
  for (const m of masterRules) {
    const mainCode = normalizeCourseCode(m.course_code);
    if (!mainCode) continue;
    const key = `${cleanScopeName(m.batch)}::${cleanScopeName(m.major)}::${cleanScopeName(m.minor)}::${mainCode}`;
    masterMap.set(key, {
      ...m,
      mainCode,
      conflictCodes: parseConflictCodes(m.conflict_codes || m.negative_prerequisites)
        .filter(c => c !== mainCode),
    });
  }

  const snapshotMap = new Map();
  for (const s of snapshotRules) {
    const mainCode = normalizeCourseCode(s.course_code);
    const key = `${cleanScopeName(s.batch)}::${cleanScopeName(s.major)}::${cleanScopeName(s.minor)}::${mainCode}`;
    snapshotMap.set(key, {
      ...s,
      mainCode,
      conflictCodes: (s.conflict_codes || []).map(normalizeCourseCode).filter(c => c !== mainCode).sort(),
    });
  }

  const added = [];
  const changed = [];
  const removedInMaster = [];

  for (const [key, master] of masterMap.entries()) {
    const snap = snapshotMap.get(key);
    if (!snap) {
      added.push({
        batch: master.batch,
        major: master.major,
        minor: master.minor,
        course_code: master.mainCode,
        conflict_codes: master.conflictCodes,
        master_rule_id: master.id,
      });
    } else {
      const snapStr = snap.conflictCodes.slice().sort().join(',');
      const masterStr = master.conflictCodes.slice().sort().join(',');
      if (snapStr !== masterStr) {
        changed.push({
          id: snap.id,
          batch: master.batch,
          major: master.major,
          minor: master.minor,
          course_code: master.mainCode,
          old_conflict_codes: snap.conflictCodes,
          new_conflict_codes: master.conflictCodes,
          master_rule_id: master.id,
          is_admin_edited: snap.updated_by !== null,
        });
      }
    }
  }

  for (const [key, snap] of snapshotMap.entries()) {
    if (snap.source === 'MASTER' && !masterMap.has(key)) {
      removedInMaster.push({
        id: snap.id,
        batch: snap.batch,
        major: snap.major,
        minor: snap.minor,
        course_code: snap.mainCode,
        conflict_codes: snap.conflictCodes,
      });
    }
  }

  return {
    importResult,
    diff: {
      added,
      changed,
      removedInMaster,
    },
  };
}

// ── Register Stage Export ────────────────────────────────────────────────────
registerStageExport('CROSSLIST', async (cycle, query, wb) => {
  const { PlanCrossListingRule } = require('../../../models/planning');

  // Sheet 1: Active rules
  const activeRules = await PlanCrossListingRule.findAll({
    where: { cycle_id: cycle.id, status: 'ACTIVE' },
    order: [['batch', 'ASC'], ['course_code', 'ASC']],
    raw: true,
  });

  const activeRows = activeRules.map(r => ({
    batch: r.batch,
    major: r.major || '—',
    minor: r.minor || '—',
    course_code: r.course_code,
    conflict_codes: Array.isArray(r.conflict_codes) ? r.conflict_codes.join(', ') : '',
    source: r.source,
    status: r.status,
    note: r.note || '',
  }));

  addTableSheet(wb, 'Active Rules', [
    { header: 'Batch', key: 'batch', width: 14 },
    { header: 'Major', key: 'major', width: 22 },
    { header: 'Minor', key: 'minor', width: 20 },
    { header: 'Course Code', key: 'course_code', width: 16 },
    { header: 'Conflicting Courses', key: 'conflict_codes', width: 35 },
    { header: 'Source', key: 'source', width: 12 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Note', key: 'note', width: 30 },
  ], activeRows);

  // Sheet 2: Disabled / Removed
  const inactiveRules = await PlanCrossListingRule.findAll({
    where: {
      cycle_id: cycle.id,
      status: { [Op.in]: ['DISABLED', 'REMOVED'] },
    },
    order: [['status', 'ASC'], ['batch', 'ASC']],
    raw: true,
  });

  const inactiveRows = inactiveRules.map(r => ({
    batch: r.batch,
    major: r.major || '—',
    minor: r.minor || '—',
    course_code: r.course_code,
    conflict_codes: Array.isArray(r.conflict_codes) ? r.conflict_codes.join(', ') : '',
    source: r.source,
    status: r.status,
    note: r.note || '',
  }));

  addTableSheet(wb, 'Disabled & Removed', [
    { header: 'Batch', key: 'batch', width: 14 },
    { header: 'Major', key: 'major', width: 22 },
    { header: 'Minor', key: 'minor', width: 20 },
    { header: 'Course Code', key: 'course_code', width: 16 },
    { header: 'Conflicting Courses', key: 'conflict_codes', width: 35 },
    { header: 'Source', key: 'source', width: 12 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Note', key: 'note', width: 30 },
  ], inactiveRows);

  // Sheet 3: Changes vs master
  const { diff } = await pullFreshMaster(cycle.id, { refreshMaster: false });

  const diffRows = [
    ...diff.added.map(a => ({
      diff_type: 'ADDED IN MASTER',
      batch: a.batch,
      major: a.major || '—',
      minor: a.minor || '—',
      course_code: a.course_code,
      cycle_conflicts: '—',
      master_conflicts: (a.conflict_codes || []).join(', '),
    })),
    ...diff.changed.map(c => ({
      diff_type: 'CHANGED IN MASTER',
      batch: c.batch,
      major: c.major || '—',
      minor: c.minor || '—',
      course_code: c.course_code,
      cycle_conflicts: (c.old_conflict_codes || []).join(', '),
      master_conflicts: (c.new_conflict_codes || []).join(', '),
    })),
    ...diff.removedInMaster.map(r => ({
      diff_type: 'REMOVED IN MASTER',
      batch: r.batch,
      major: r.major || '—',
      minor: r.minor || '—',
      course_code: r.course_code,
      cycle_conflicts: (r.conflict_codes || []).join(', '),
      master_conflicts: '—',
    })),
  ];

  addTableSheet(wb, 'Changes vs Master', [
    { header: 'Diff Type', key: 'diff_type', width: 20 },
    { header: 'Batch', key: 'batch', width: 14 },
    { header: 'Major', key: 'major', width: 22 },
    { header: 'Minor', key: 'minor', width: 20 },
    { header: 'Course Code', key: 'course_code', width: 16 },
    { header: 'Cycle Conflicts', key: 'cycle_conflicts', width: 30 },
    { header: 'Master Conflicts', key: 'master_conflicts', width: 30 },
  ], diffRows);
});

module.exports = {
  getScopeBatches,
  snapshotFromMaster,
  listRules,
  createRule,
  updateRule,
  setStatus,
  bulkSetStatus,
  impactPreview,
  pullFreshMaster,
};
