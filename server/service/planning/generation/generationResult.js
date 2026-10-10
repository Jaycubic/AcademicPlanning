// server/service/planning/generation/generationResult.js
'use strict';

/**
 * Computes metrics summary from a generated Plan IR.
 *
 * @param {object} plan - Plan IR
 * @returns {{
 *   section_rows: number,
 *   offerings: number,
 *   unique_courses: number,
 *   total_credits: number,
 *   faculty_assigned: number
 * }}
 */
function computeGenerationSummary(plan) {
  if (!plan || !Array.isArray(plan.offerings)) {
    return {
      section_rows: 0,
      offerings: 0,
      unique_courses: 0,
      total_credits: 0,
      faculty_assigned: 0,
    };
  }

  const offerings = plan.offerings;
  const uniqueCourses = new Set();
  let sectionRows = 0;
  let totalCredits = 0;
  let facultyAssigned = 0;

  for (const offering of offerings) {
    if (offering.courseCode) {
      uniqueCourses.add(offering.courseCode.toUpperCase().trim());
    }

    const sections = Array.isArray(offering.sections) ? offering.sections : [];
    sectionRows += sections.length;

    const offeringCredits = Number(offering.credits || 0);
    // Total section-row credits: each section row contributes the offering credits
    totalCredits += offeringCredits * sections.length;

    for (const sec of sections) {
      if (Array.isArray(sec.faculty) && sec.faculty.length > 0) {
        facultyAssigned += sec.faculty.length;
      }
    }
  }

  return {
    section_rows: sectionRows,
    offerings: offerings.length,
    unique_courses: uniqueCourses.size,
    total_credits: totalCredits,
    faculty_assigned: facultyAssigned,
  };
}

/**
 * Computes offering breakdown by source.
 *
 * @param {object} plan - Plan IR
 * @returns {{
 *   demand_offerings: number,
 *   copied_forward_offerings: number,
 *   manual_offerings: number
 * }}
 */
function computeSourceSummary(plan) {
  if (!plan || !Array.isArray(plan.offerings)) {
    return {
      demand_offerings: 0,
      copied_forward_offerings: 0,
      manual_offerings: 0,
    };
  }

  let demandCount = 0;
  let copiedCount = 0;
  let manualCount = 0;

  for (const offering of plan.offerings) {
    const src = String(offering.source || '').toUpperCase();
    if (src === 'DEMAND') {
      demandCount++;
    } else if (src === 'COPY_FORWARD' || src === 'PRIOR_CYCLE' || src === 'FOUNDATION_CORE_PLANNING') {
      copiedCount++;
    } else if (src === 'MANUAL') {
      manualCount++;
    } else {
      // Default fallback based on whether demandCount exists
      if (Number(offering.demandCount || 0) > 0) {
        demandCount++;
      } else {
        copiedCount++;
      }
    }
  }

  return {
    demand_offerings: demandCount,
    copied_forward_offerings: copiedCount,
    manual_offerings: manualCount,
  };
}

/**
 * Assembles the full generation result from cycle, plan IR, and warnings.
 *
 * @param {object} params
 * @param {object} params.cycle
 * @param {object} params.plan
 * @param {Array} [params.warnings=[]]
 * @returns {object}
 */
function buildGenerationResult({ cycle, plan, warnings = [] }) {
  const summary = computeGenerationSummary(plan);
  const sourceSummary = computeSourceSummary(plan);

  return {
    cycleId: cycle?.id || null,
    academicYear: cycle?.academic_year || null,
    status: cycle?.status || 'SECTIONED',
    summary,
    sourceSummary,
    warnings: Array.isArray(warnings) ? warnings : [],
  };
}

module.exports = {
  computeGenerationSummary,
  computeSourceSummary,
  buildGenerationResult,
};
