// server/service/planning/generation/copyForwardBuilder.js
'use strict';

const { shiftBatchYears } = require('../yearShift');
const { normalizeSemester, parseCredits } = require('../normalizers');
const { isDemandCohort } = require('./cohortStrategy');
const { shouldCarryForwardRemark } = require('./generationRules');
const { createOfferingIR, createSectionIR } = require('../contracts/planIR');
const { createGenerationError } = require('./generationErrors');

/**
 * Maps a prior batch identifier to the corresponding target batch identifier.
 * Uses cohort year-shift (default +1 for consecutive academic years).
 * e.g. UGLE2026 in AY 2026-27 -> UGLE2027 in AY 2027-28.
 *
 * @param {object} params
 * @param {string} params.priorBatch - Batch string from prior cycle
 * @param {string} [params.targetAcademicYear] - Target academic year
 * @param {number} [params.yearShift=1] - Shift delta
 * @returns {string} Target batch string
 */
function mapPriorBatchToTargetBatch({ priorBatch, targetAcademicYear, yearShift = 1 } = {}) {
  if (!priorBatch || typeof priorBatch !== 'string') {
    return priorBatch || '';
  }

  return shiftBatchYears(priorBatch.trim(), Number(yearShift) || 1);
}

/**
 * Determines whether a prior offering should be copied into the new cycle.
 * Offerings belonging to demand-driven cohorts (e.g. UGLE Years 2-4) are skipped
 * because they are generated freshly from student demand.
 * First-year cohorts and postgraduate programs are copied forward.
 *
 * @param {object} params
 * @param {object} params.offering - Prior offering
 * @param {string} params.targetBatch - Target batch
 * @param {string} params.targetAcademicYear - Target AY
 * @param {object} [params.config] - Planning config
 * @returns {boolean}
 */
function shouldCopyOffering({ offering = {}, targetBatch, targetAcademicYear, config = {} } = {}) {
  const batchToCheck = targetBatch || offering.batch;
  if (!batchToCheck) return false;

  // If this target batch is a demand-driven cohort, demand ledger takes ownership
  if (isDemandCohort({ batch: batchToCheck, academicYear: targetAcademicYear, config })) {
    return false;
  }

  return true;
}

/**
 * Deeply copies an offering's structure and sections into the target cycle.
 *
 * CRITICAL RULE (§2 Rule 3, §8):
 * - Copies: courseCode, title, credits, area, department, school, semester,
 *   attributes, sessions, section count, letters, capacities, section IDs.
 * - NEVER COPIES: faculty assignments (Primary/Secondary faculty, IDs, credits).
 *   All copied sections have faculty = [].
 * - Remarks: default null unless explicit setting says to copy remarks.
 *
 * @param {object} params
 * @param {object} params.priorOffering
 * @param {Array<object>} [params.priorSections=[]]
 * @param {string} params.targetBatch
 * @param {string} params.targetAcademicYear
 * @param {object} [params.config={}]
 * @returns {object} Offering IR object
 */
function copyOfferingStructure({ priorOffering = {}, priorSections = [], targetBatch, targetAcademicYear, config = {} } = {}) {
  const batch = targetBatch || priorOffering.batch;
  const semNorm = normalizeSemester(priorOffering.semester);
  const semester = semNorm.label || priorOffering.semester;
  const courseCode = String(priorOffering.course_code || priorOffering.courseCode || '').trim().toUpperCase();
  const courseTitle = priorOffering.course_title || priorOffering.courseTitle || '';
  const credits = Number(priorOffering.credits || 0);

  const copyRemarks = shouldCarryForwardRemark(config);

  // Filter sections belonging to this offering
  const rawSections = Array.isArray(priorOffering.sections) && priorOffering.sections.length > 0
    ? priorOffering.sections
    : priorSections.filter((s) => s.offering_id === priorOffering.id);

  // Sort sections by seq
  const sortedSections = [...rawSections].sort((a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0));

  const sections = sortedSections.map((sec, idx) => {
    // Generate/shift section ID if batch changed
    let sectionId = sec.section_id || sec.sectionId || null;
    if (sectionId && priorOffering.batch && batch !== priorOffering.batch) {
      sectionId = sectionId.replace(priorOffering.batch, batch);
    }

    return createSectionIR({
      seq: Number(sec.seq || idx + 1),
      sectionId,
      sectionLetters: sec.section_letters || sec.sectionLetters || '',
      capacity: Number(sec.capacity || 40),
      enrolled: 0,
      majorAttribute: sec.major_attribute || sec.majorAttribute || priorOffering.major_attribute || null,
      minorAttribute: sec.minor_attribute || sec.minorAttribute || priorOffering.minor_attribute || null,
      source: 'COPY_FORWARD',
      isMerged: Boolean(sec.is_merged || sec.isMerged || false),
      mergedLetters: sec.merged_letters || sec.mergedLetters || null,
      status: 'ACTIVE',
      remark: copyRemarks ? (sec.remark || null) : null,
      faculty: [], // GUARANTEED EMPTY
    });
  });

  return createOfferingIR({
    key: `${batch}|${semester}|${courseCode}`,
    batch,
    semester,
    semesterUnit: semNorm.unit || null,
    semesterNo: semNorm.no !== null ? semNorm.no : null,
    courseCode,
    courseTitle,
    credits,
    area: priorOffering.area || null,
    department: priorOffering.department || null,
    school: priorOffering.school || null,
    departmentId: priorOffering.department_id ?? priorOffering.departmentId ?? null,
    schoolId: priorOffering.school_id ?? priorOffering.schoolId ?? null,
    majorAttribute: priorOffering.major_attribute || priorOffering.majorAttribute || null,
    minorAttribute: priorOffering.minor_attribute || priorOffering.minorAttribute || null,
    demandCount: 0,
    majorDemand: 0,
    secondaryMajorDemand: 0,
    minorDemand: 0,
    capacityResolved: Number(priorOffering.capacity_resolved || (sections[0]?.capacity || 40)),
    sessions: Number(priorOffering.sessions || 0),
    source: 'COPY_FORWARD',
    annexureId: null,
    sections,
  });
}

/**
 * Builds all copy-forward offerings for target cycle (§8).
 *
 * @param {object} params
 * @param {object} params.inputs - Loaded inputs from inputLoader
 * @param {object} params.context - Generation context
 * @returns {Promise<Array<object>>} Array of Offering IR objects
 */
async function buildCopyForwardOfferings({ inputs = {}, context = {} } = {}) {
  const cycle = inputs.cycle || {};
  const academicYear = cycle.academic_year || context.academicYear || '';
  const config = cycle.config || context.options || {};
  const priorOfferings = inputs.priorOfferings || [];
  const priorSections = inputs.priorSections || [];
  const yearShift = Number(config?.copy_forward_year_shift ?? config?.generation?.yearShift ?? 1);

  if (!cycle.prior_cycle_id || priorOfferings.length === 0) {
    if (context && typeof context.warnings === 'object' && Array.isArray(context.warnings)) {
      context.warnings.push({
        code: 'COPY_FORWARD_NO_SOURCE',
        message: 'No prior planning cycle available for copy-forward cohorts.',
        details: { prior_cycle_id: cycle.prior_cycle_id || null },
      });
    }

    const requirePriorCycle = config?.generation?.requirePriorCycle ?? config?.requirePriorCycle ?? context?.options?.requirePriorCycle;
    if (requirePriorCycle !== false) {
      throw createGenerationError(
        'COPY_FORWARD_NO_SOURCE',
        'No prior planning cycle available for copy-forward cohorts. Link a prior cycle or configure requirePriorCycle=false.',
        { prior_cycle_id: cycle.prior_cycle_id || null }
      );
    }

    return [];
  }

  const copyOfferings = [];
  const seenKeys = new Set();

  for (const po of priorOfferings) {
    const targetBatch = mapPriorBatchToTargetBatch({
      priorBatch: po.batch,
      targetAcademicYear: academicYear,
      yearShift,
    });

    if (!shouldCopyOffering({ offering: po, targetBatch, targetAcademicYear: academicYear, config })) {
      continue;
    }

    const copied = copyOfferingStructure({
      priorOffering: po,
      priorSections,
      targetBatch,
      targetAcademicYear: academicYear,
      config,
    });

    if (!seenKeys.has(copied.key)) {
      seenKeys.add(copied.key);
      copyOfferings.push(copied);
    }
  }

  return copyOfferings;
}

module.exports = {
  mapPriorBatchToTargetBatch,
  shouldCopyOffering,
  copyOfferingStructure,
  buildCopyForwardOfferings,
};
