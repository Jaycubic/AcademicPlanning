// Code/src/services/planning/setupService.js
import { api } from '../../../services/planning/http';

export const setupService = {
  /**
   * GET /cycles/:id/setup
   * Fetches scope batches, attribute rules, prior cycle, and data readiness findings.
   */
  async getSetup(cycleId) {
    return api('GET', `/cycles/${cycleId}/setup`);
  },

  /**
   * PUT /cycles/:id/setup
   * Updates cycle allocation config: batches, attributeRules, excludeCompleted, etc.
   */
  async updateSetup(cycleId, payload) {
    return api('PUT', `/cycles/${cycleId}/setup`, { data: payload });
  },
};
