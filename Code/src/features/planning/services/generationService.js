// Code/src/services/planning/generationService.js
import { api } from '../../../services/planning/http';

export const generationService = {
  /**
   * POST /api/planning/cycles/:id/generate
   * Generates the academic plan synchronously in a single request.
   *
   * @param {number} cycleId
   * @param {object} [settingsOverride={}]
   * @returns {Promise<object>}
   */
  async generate(cycleId, settingsOverride = {}) {
    return api('POST', `/cycles/${cycleId}/generate`, {
      data: { force: true, ...settingsOverride },
    });
  },

  /**
   * GET /api/planning/cycles/:id/generation-readiness
   * Checks generation readiness criteria.
   *
   * @param {number} cycleId
   * @returns {Promise<object>}
   */
  async getReadiness(cycleId) {
    return api('GET', `/cycles/${cycleId}/generation-readiness`);
  },

  /**
   * GET /api/planning/cycles/:id/summary
   * Fetches current plan summary.
   *
   * @param {number} cycleId
   * @returns {Promise<object>}
   */
  async getSummary(cycleId) {
    return api('GET', `/cycles/${cycleId}/summary`);
  },
};
