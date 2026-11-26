// Code/src/services/planning/crossListService.js
import { api } from '../../../services/planning/http';

export const crossListService = {
  /**
   * GET /cycles/:id/crosslist/rules
   */
  async getRules(cycleId, params = {}) {
    return api('GET', `/cycles/${cycleId}/crosslist/rules`, { params });
  },

  /**
   * POST /cycles/:id/crosslist/rules
   */
  async createRule(cycleId, data) {
    return api('POST', `/cycles/${cycleId}/crosslist/rules`, { data });
  },

  /**
   * PATCH /cycles/:id/crosslist/rules/:ruleId
   */
  async updateRule(cycleId, ruleId, data) {
    return api('PATCH', `/cycles/${cycleId}/crosslist/rules/${ruleId}`, { data });
  },

  /**
   * POST /cycles/:id/crosslist/rules/bulk-status
   */
  async bulkSetStatus(cycleId, ruleIds, status) {
    return api('POST', `/cycles/${cycleId}/crosslist/rules/bulk-status`, {
      data: { ruleIds, status },
    });
  },

  /**
   * POST /cycles/:id/crosslist/snapshot
   */
  async takeSnapshot(cycleId, scopeBatches = null) {
    return api('POST', `/cycles/${cycleId}/crosslist/snapshot`, {
      data: { scopeBatches },
    });
  },

  /**
   * POST /cycles/:id/crosslist/pull-master
   */
  async pullMaster(cycleId) {
    return api('POST', `/cycles/${cycleId}/crosslist/pull-master`);
  },

  /**
   * POST /cycles/:id/crosslist/impact
   */
  async previewImpact(cycleId, draft) {
    return api('POST', `/cycles/${cycleId}/crosslist/impact`, { data: draft });
  },
};
