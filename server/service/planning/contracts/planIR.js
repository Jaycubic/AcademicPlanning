// server/service/planning/contracts/planIR.js
'use strict';

/**
 * Plan IR (Intermediate Representation) Contract.
 * Plain JavaScript object representation of a plan in-flight.
 *
 * CRITICAL RULE (§2 Rule 3, §10):
 * `faculty = [] during generation`. Generation never assigns primary or secondary faculty.
 */

/**
 * Creates a top-level Plan IR structure.
 *
 * @param {object} params
 * @param {object} params.cycle - Cycle metadata
 * @param {Array<object>} [params.offerings=[]] - List of offering IR objects
 * @returns {object} Normalized Plan IR
 */
function createPlanIR({ cycle = {}, offerings = [] } = {}) {
  return {
    cycle: {
      id: cycle.id ?? null,
      academicYear: cycle.academicYear || cycle.academic_year || null,
      annexureAcademicYear: cycle.annexureAcademicYear || cycle.annexure_academic_year || null,
      defaultCapacity: Number(cycle.defaultCapacity ?? cycle.default_capacity ?? 40),
      minTailRatio: Number(cycle.minTailRatio ?? cycle.min_tail_ratio ?? 0.75),
      sectioningStrategy: cycle.sectioningStrategy || cycle.sectioning_strategy || 'FILL_THEN_REBALANCE',
    },
    offerings: Array.isArray(offerings) ? offerings : [],
  };
}

/**
 * Creates an Offering IR item.
 *
 * @param {object} data
 * @returns {object}
 */
function createOfferingIR(data = {}) {
  const batch = data.batch || '';
  const semester = data.semester || '';
  const courseCode = data.courseCode || data.course_code || '';

  return {
    key: data.key || `${batch}|${semester}|${courseCode}`,
    batch,
    semester,
    semesterUnit: data.semesterUnit || data.semester_unit || null,
    semesterNo: data.semesterNo !== undefined ? data.semesterNo : (data.semester_no !== undefined ? data.semester_no : null),
    courseCode,
    courseTitle: data.courseTitle || data.course_title || '',
    credits: Number(data.credits || 0),
    area: data.area || null,
    department: data.department || null,
    school: data.school || null,
    departmentId: data.departmentId !== undefined ? data.departmentId : (data.department_id !== undefined ? data.department_id : null),
    schoolId: data.schoolId !== undefined ? data.schoolId : (data.school_id !== undefined ? data.school_id : null),
    majorAttribute: data.majorAttribute || data.major_attribute || null,
    minorAttribute: data.minorAttribute || data.minor_attribute || null,
    demandCount: Number(data.demandCount ?? data.demand_count ?? 0),
    sectionDemand: data.sectionDemand !== undefined ? Number(data.sectionDemand) : (data.section_demand !== undefined ? Number(data.section_demand) : null),
    demandBasis: data.demandBasis || data.demand_basis || null,
    majorDemand: Number(data.majorDemand ?? data.major_demand ?? 0),
    secondaryMajorDemand: Number(data.secondaryMajorDemand ?? data.secondary_major_demand ?? 0),
    minorDemand: Number(data.minorDemand ?? data.minor_demand ?? 0),
    capacityResolved: Number(data.capacityResolved ?? data.capacity_resolved ?? 40),
    sessions: Number(data.sessions || 0),
    source: data.source || 'DEMAND',
    annexureId: data.annexureId !== undefined ? data.annexureId : (data.annexure_id !== undefined ? data.annexure_id : null),
    sections: Array.isArray(data.sections) ? data.sections : [],
  };
}

/**
 * Creates a Section IR item.
 *
 * In accordance with §2 Rule 3 and §10:
 * faculty = [] during generation.
 *
 * @param {object} data
 * @returns {object}
 */
function createSectionIR(data = {}) {
  return {
    seq: Number(data.seq || 1),
    sectionId: data.sectionId || data.section_id || null,
    sectionLetters: data.sectionLetters || data.section_letters || '',
    capacity: Number(data.capacity || 40),
    enrolled: Number(data.enrolled || 0),
    majorAttribute: data.majorAttribute || data.major_attribute || null,
    minorAttribute: data.minorAttribute || data.minor_attribute || null,
    source: data.source || 'ENGINE',
    isMerged: Boolean(data.isMerged ?? data.is_merged ?? false),
    mergedLetters: data.mergedLetters || data.merged_letters || null,
    status: data.status || 'ACTIVE',
    remark: data.remark || null,
    faculty: [], // MUST always be empty array during generation
  };
}

/**
 * Validates a Plan IR for structure and invariants.
 *
 * Invariants:
 * - cycle has id and academicYear
 * - no duplicate offering keys
 * - offerings contain array of sections
 * - all sections have faculty = [] during generation
 *
 * @param {object} plan - Plan IR to validate
 * @returns {Array<string>} Validation error messages (empty if valid)
 */
function validatePlanIR(plan) {
  const errors = [];
  if (!plan || typeof plan !== 'object') {
    return ['Plan IR must be a non-null object'];
  }
  if (!plan.cycle || !plan.cycle.academicYear) {
    errors.push('Plan IR must contain cycle with academicYear');
  }

  const seenKeys = new Set();
  if (Array.isArray(plan.offerings)) {
    for (let i = 0; i < plan.offerings.length; i++) {
      const off = plan.offerings[i];
      if (!off.key) {
        errors.push(`Offering at index ${i} is missing key`);
      } else if (seenKeys.has(off.key)) {
        errors.push(`Duplicate offering key detected: ${off.key}`);
      } else {
        seenKeys.add(off.key);
      }

      if (Array.isArray(off.sections)) {
        for (let j = 0; j < off.sections.length; j++) {
          const sec = off.sections[j];
          if (sec.faculty && sec.faculty.length > 0) {
            errors.push(`Section ${sec.sectionId || j} in offering ${off.key} must not have faculty assigned during generation`);
          }
        }
      }
    }
  }

  return errors;
}

module.exports = {
  createPlanIR,
  createOfferingIR,
  createSectionIR,
  validatePlanIR,
};
