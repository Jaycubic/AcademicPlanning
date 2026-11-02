// Code/src/services/planning/reviewService.js
import { api } from './http';

export const reviewService = {
  /**
   * GET /cycles/:id/review/courses
   */
  async getCourses(cycleId, params = {}) {
    return api('GET', `/cycles/${cycleId}/review/courses`, { params });
  },

  /**
   * GET /cycles/:id/review/summary
   */
  async getSummary(cycleId, params = {}) {
    return api('GET', `/cycles/${cycleId}/review/summary`, { params });
  },

  /**
   * POST /cycles/:id/review/decisions
   */
  async setDecisions(cycleId, body) {
    return api('POST', `/cycles/${cycleId}/review/decisions`, { data: body });
  },

  /**
   * POST /cycles/:id/review/projections
   */
  async setProjections(cycleId, body) {
    return api('POST', `/cycles/${cycleId}/review/projections`, { data: body });
  },

  /**
   * POST /cycles/:id/review/projections/prefill
   */
  async prefillProjections(cycleId) {
    return api('POST', `/cycles/${cycleId}/review/projections/prefill`, {});
  },

  /**
   * Direct download link for stage Excel export
   */
  exportUrl(cycleId) {
    return `/api/planning/cycles/${cycleId}/stages/COURSE_REVIEW/export`;
  },
};
