// Code/src/services/planning/allocationService.js
import { api } from '../../../services/planning/http';

export const allocationService = {
  /**
   * GET /cycles/:id/allocation/rows
   */
  async getRows(cycleId, params = {}) {
    return api('GET', `/cycles/${cycleId}/allocation/rows`, { params });
  },

  /**
   * GET /cycles/:id/allocation/runs
   */
  async getRuns(cycleId) {
    return api('GET', `/cycles/${cycleId}/allocation/runs`);
  },

  /**
   * GET /cycles/:id/allocation/runs/:runId
   */
  async getRun(cycleId, runId) {
    return api('GET', `/cycles/${cycleId}/allocation/runs/${runId}`);
  },

  /**
   * POST /cycles/:id/allocation/run
   */
  async startRun(cycleId) {
    return api('POST', `/cycles/${cycleId}/allocation/run`);
  },

  /**
   * GET /cycles/:id/allocation/students/:studentId
   */
  async getStudentAllocations(cycleId, studentId) {
    return api('GET', `/cycles/${cycleId}/allocation/students/${studentId}`);
  },

  /**
   * GET /cycles/:id/allocation/conflicts
   */
  async getConflicts(cycleId, params = {}) {
    return api('GET', `/cycles/${cycleId}/allocation/conflicts`, { params });
  },

  /**
   * POST /cycles/:id/allocation/conflicts/:allocationId/acknowledge
   */
  async acknowledgeConflict(cycleId, allocationId) {
    return api('POST', `/cycles/${cycleId}/allocation/conflicts/${allocationId}/acknowledge`);
  },

  /**
   * Direct download link for stage Excel export
   */
  exportUrl(cycleId) {
    return `/api/planning/cycles/${cycleId}/stages/ALLOCATION/export`;
  },
};
