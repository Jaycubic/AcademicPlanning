// server/service/planning/generation/planNormalizer.js
'use strict';

const { normalizeSemester: normSem, parseCredits: parseCreds } = require('../normalizers');

/**
 * Normalizes credits value into a positive float or integer.
 * @param {string|number} value
 * @returns {number}
 */
function normalizeCredits(value) {
  const parsed = parseCreds(value);
  return !Number.isNaN(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Normalizes semester value using the project's canonical normalizer.
 * @param {string} value
 * @returns {string}
 */
function normalizeSemester(value) {
  const res = normSem(value);
  return res.label || String(value || '').trim();
}

/**
 * Builds the canonical unique key for an offering (§12):
 * OFFERING = batch|semester|course_code
 *
 * @param {object} offering
 * @returns {string}
 */
function buildOfferingKey(offering = {}) {
  const batch = String(offering.batch || '').trim();
  const semester = normalizeSemester(offering.semester);
  const courseCode = String(offering.courseCode || offering.course_code || '').trim().toUpperCase();
  return `${batch}|${semester}|${courseCode}`;
}

/**
 * Builds the canonical unique key for a section (§12):
 * SECTION = cycle_id|batch|semester|course_code|section_id
 *
 * @param {object} section
 * @param {object} [offering]
 * @param {number|string} [cycleId]
 * @returns {string}
 */
function buildSectionKey(section = {}, offering = {}, cycleId = '') {
  const offKey = buildOfferingKey(offering);
  const cId = cycleId || section.cycle_id || section.cycleId || '';
  const sId = section.sectionId || section.section_id || section.seq || '';
  return `${cId}|${offKey}|${sId}`;
}

/**
 * Normalizes a section placeholder item.
 * Guarantees faculty = [].
 *
 * @param {object} section
 * @param {number} [index=1]
 * @returns {object}
 */
function normalizeSectionPlaceholder(section = {}, index = 1) {
  return {
    seq: Number(section.seq || index),
    sectionId: section.sectionId || section.section_id || null,
    sectionLetters: section.sectionLetters || section.section_letters || '',
    capacity: Number(section.capacity || 40),
    enrolled: Number(section.enrolled || 0),
    majorAttribute: section.majorAttribute || section.major_attribute || null,
    minorAttribute: section.minorAttribute || section.minor_attribute || null,
    source: section.source || 'ENGINE',
    isMerged: Boolean(section.isMerged || section.is_merged || false),
    mergedLetters: section.mergedLetters || section.merged_letters || null,
    status: section.status || 'ACTIVE',
    remark: section.remark || null,
    faculty: [], // Enforced empty array during generation
  };
}

/**
 * Normalizes offerings into deterministic sort order (§12):
 * 1. batch ASC
 * 2. semesterNo ASC (with nulls last)
 * 3. courseCode ASC
 * 4. section seq ASC
 *
 * @param {Array<object>} offerings
 * @returns {Array<object>} Deterministically sorted and normalized offerings
 */
function normalizeOfferings(offerings = []) {
  if (!Array.isArray(offerings)) return [];

  const normalized = offerings.map((off) => {
    const key = buildOfferingKey(off);
    const semNorm = normSem(off.semester);
    const credits = normalizeCredits(off.credits);
    const sections = (Array.isArray(off.sections) ? off.sections : [])
      .map((sec, idx) => normalizeSectionPlaceholder(sec, idx + 1))
      .sort((a, b) => a.seq - b.seq);

    return {
      ...off,
      key,
      batch: String(off.batch || '').trim(),
      semester: semNorm.label || off.semester,
      semesterUnit: semNorm.unit || off.semesterUnit || off.semester_unit || null,
      semesterNo: semNorm.no !== null ? semNorm.no : (off.semesterNo !== undefined ? off.semesterNo : null),
      courseCode: String(off.courseCode || off.course_code || '').trim().toUpperCase(),
      courseTitle: String(off.courseTitle || off.course_title || '').trim(),
      credits,
      sections,
    };
  });

  // Deterministic sorting
  normalized.sort((a, b) => {
    // 1. batch ASC
    if (a.batch !== b.batch) {
      return a.batch.localeCompare(b.batch);
    }
    // 2. semesterNo ASC
    const aNo = a.semesterNo !== null && a.semesterNo !== undefined ? a.semesterNo : 999;
    const bNo = b.semesterNo !== null && b.semesterNo !== undefined ? b.semesterNo : 999;
    if (aNo !== bNo) {
      return aNo - bNo;
    }
    // 3. courseCode ASC
    return a.courseCode.localeCompare(b.courseCode);
  });

  return normalized;
}

module.exports = {
  normalizeCredits,
  normalizeSemester,
  buildOfferingKey,
  buildSectionKey,
  normalizeSectionPlaceholder,
  normalizeOfferings,
};
