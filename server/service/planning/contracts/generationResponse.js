// server/service/planning/contracts/generationResponse.js
'use strict';

/**
 * Builds the standard planning generation response envelope.
 *
 * Guaranteed shape:
 * {
 *   data: {
 *     cycle_id, academic_year, status,
 *     summary: { section_rows, offerings, unique_courses, total_credits, faculty_assigned },
 *     source_summary: { demand_offerings, copied_forward_offerings, manual_offerings },
 *     warnings: []
 *   },
 *   meta: { request_id }
 * }
 *
 * Never returns BullMQ job or queue IDs.
 *
 * @param {object} params
 * @param {object} params.cycle - Cycle model instance or plain object
 * @param {object} [params.summary] - Summary metrics
 * @param {object} [params.sourceSummary] - Offerings breakdown by source
 * @param {Array} [params.warnings=[]] - Array of warning objects or strings
 * @param {string|null} [params.requestId=null] - Request tracing ID
 * @returns {object} Normalized response envelope
 */
function buildGenerationResponse({ cycle = {}, summary = {}, sourceSummary = {}, warnings = [], requestId = null } = {}) {
  return {
    data: {
      cycle_id: cycle.id !== undefined ? cycle.id : null,
      academic_year: cycle.academic_year || null,
      status: cycle.status || null,
      summary: {
        section_rows: Number(summary?.section_rows || 0),
        offerings: Number(summary?.offerings || 0),
        unique_courses: Number(summary?.unique_courses || 0),
        total_credits: Number(summary?.total_credits || 0),
        faculty_assigned: Number(summary?.faculty_assigned || 0),
      },
      source_summary: {
        demand_offerings: Number(sourceSummary?.demand_offerings || 0),
        copied_forward_offerings: Number(sourceSummary?.copied_forward_offerings || 0),
        manual_offerings: Number(sourceSummary?.manual_offerings || 0),
      },
      warnings: Array.isArray(warnings) ? warnings : [],
    },
    meta: {
      request_id: requestId || null,
    },
  };
}

module.exports = {
  buildGenerationResponse,
};
