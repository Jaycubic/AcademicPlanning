// Code/src/services/planning/capacityService.js
import { api } from '../../../services/planning/http';

export const capacityService = {
  /**
   * GET /cycles/:id/capacity/courses
   */
  async getCourses(cycleId, params = {}, { signal } = {}) {
    return api('GET', `/cycles/${cycleId}/capacity/courses`, { params, signal });
  },

  /**
   * PUT /cycles/:id/capacity/courses
   */
  async setCapacity(cycleId, body) {
    return api('PUT', `/cycles/${cycleId}/capacity/courses`, { data: body });
  },

  /**
   * POST /cycles/:id/capacity/reconcile
   */
  async reconcile(cycleId, body) {
    return api('POST', `/cycles/${cycleId}/capacity/reconcile`, { data: body });
  },

  /**
   * POST /cycles/:id/capacity/bulk-reconcile
   */
  async bulkReconcile(cycleId, body) {
    return api('POST', `/cycles/${cycleId}/capacity/bulk-reconcile`, { data: body });
  },

  /**
   * POST /cycles/:id/capacity/unreconcile
   */
  async unreconcile(cycleId, body) {
    return api('POST', `/cycles/${cycleId}/capacity/unreconcile`, { data: body });
  },

  /**
   * GET /cycles/:id/capacity/summary
   */
  async getSummary(cycleId) {
    return api('GET', `/cycles/${cycleId}/capacity/summary`);
  },

  /**
   * POST /cycles/:id/capacity/freeze-demand
   */
  async freezeDemand(cycleId, body) {
    return api('POST', `/cycles/${cycleId}/capacity/freeze-demand`, { data: body });
  },

  /**
   * Direct download link for stage Excel export
   */
  exportUrl(cycleId) {
    return `/api/planning/cycles/${cycleId}/stages/CAPACITY/export`;
  },
};
