// Code/src/services/planning/workflowStageService.js
import { api, downloadBinary } from './http';
import { downloadBlob } from '../../utils/planning/downloadBlob';

function parseFilename(disposition, fallback) {
  const match = disposition?.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
  return match?.[1]?.replace(/['"]/g, '').trim() || fallback;
}

export const workflowStageService = {
  /**
   * GET /cycles/:id/stages
   * Lists all 9 stages enriched with definition metadata, is_blocked, and is_stale.
   */
  async list(cycleId) {
    return api('GET', `/cycles/${cycleId}/stages`);
  },

  /**
   * POST /cycles/:id/stages/:key/start
   * Starts a stage (transitions NOT_STARTED -> IN_PROGRESS).
   */
  async start(cycleId, stageKey) {
    return api('POST', `/cycles/${cycleId}/stages/${stageKey}/start`);
  },

  /**
   * POST /cycles/:id/stages/:key/complete
   * Marks a stage COMPLETED after checking upstream dependencies, snapshots upstream versions.
   */
  async complete(cycleId, stageKey, { note } = {}) {
    return api('POST', `/cycles/${cycleId}/stages/${stageKey}/complete`, {
      data: { note },
    });
  },

  /**
   * POST /cycles/:id/stages/:key/reopen
   * Reopens a stage. Reason is mandatory. Bumps data_version to cascade staleness.
   */
  async reopen(cycleId, stageKey, { reason } = {}) {
    return api('POST', `/cycles/${cycleId}/stages/${stageKey}/reopen`, {
      data: { reason },
    });
  },

  /**
   * Generates direct download URL for stage Excel export
   */
  exportUrl(cycleId, stageKey) {
    return `/api/planning/cycles/${cycleId}/stages/${stageKey}/export`;
  },

  async downloadExport(cycleId, stageKey, params) {
    const filename = `plan_${String(stageKey).toLowerCase()}_cycle_${cycleId}.xlsx`;
    const res = await downloadBinary(`/cycles/${cycleId}/stages/${stageKey}/export`, { params });
    downloadBlob(res.data, parseFilename(res.headers['content-disposition'], filename));
  },
};
