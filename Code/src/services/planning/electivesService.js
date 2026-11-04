// Code/src/services/planning/electivesService.js
import { api, upload } from './http';

export const electivesService = {
  /**
   * GET /cycles/:id/electives/courses
   */
  async getCourses(cycleId, params = {}) {
    return api('GET', `/cycles/${cycleId}/electives/courses`, { params });
  },

  /**
   * GET /cycles/:id/electives/students/:studentId
   */
  async getStudentElectives(cycleId, studentId) {
    return api('GET', `/cycles/${cycleId}/electives/students/${studentId}`);
  },

  /**
   * POST /cycles/:id/electives/force
   */
  async forceAllocate(cycleId, body) {
    return api('POST', `/cycles/${cycleId}/electives/force`, { data: body });
  },

  /**
   * POST /cycles/:id/electives/unforce
   */
  async unforce(cycleId, body) {
    return api('POST', `/cycles/${cycleId}/electives/unforce`, { data: body });
  },

  /**
   * POST /cycles/:id/electives/release
   */
  async release(cycleId, body) {
    return api('POST', `/cycles/${cycleId}/electives/release`, { data: body });
  },

  /**
   * GET /cycles/:id/electives/credit-shortfall
   */
  async getCreditShortfall(cycleId, params = {}) {
    return api('GET', `/cycles/${cycleId}/electives/credit-shortfall`, { params });
  },

  /**
   * GET /cycles/:id/electives/needs-reselect
   */
  async getNeedsReselect(cycleId) {
    return api('GET', `/cycles/${cycleId}/electives/needs-reselect`);
  },

  /**
   * POST /cycles/:id/electives/low-enrolment/drop
   */
  async dropLowEnrolment(cycleId, body) {
    return api('POST', `/cycles/${cycleId}/electives/low-enrolment/drop`, { data: body });
  },

  /**
   * POST /cycles/:id/electives/import/sheet
   */
  async importFromSheet(cycleId) {
    return api('POST', `/cycles/${cycleId}/electives/import/sheet`);
  },

  /**
   * POST /cycles/:id/electives/import/upload
   */
  async importFromUpload(cycleId, file) {
    const formData = new FormData();
    formData.append('file', file);
    return upload(`/cycles/${cycleId}/electives/import/upload`, formData);
  },

  /**
   * GET /cycles/:id/electives/import/:importId
   */
  async getImport(cycleId, importId, status) {
    const params = status ? { status } : {};
    return api('GET', `/cycles/${cycleId}/electives/import/${importId}`, { params });
  },

  /**
   * GET /cycles/:id/electives/import/:importId/preview
   */
  async previewImport(cycleId, importId) {
    return api('GET', `/cycles/${cycleId}/electives/import/${importId}/preview`);
  },

  /**
   * POST /cycles/:id/electives/import/:importId/commit
   */
  async commitImport(cycleId, importId, options) {
    return api('POST', `/cycles/${cycleId}/electives/import/${importId}/commit`, { data: options });
  },

  /**
   * POST /cycles/:id/electives/import/:importId/discard
   */
  async discardImport(cycleId, importId) {
    return api('POST', `/cycles/${cycleId}/electives/import/${importId}/discard`);
  },

  /**
   * Direct download link for stage Excel export
   */

  /**
   * GET /cycles/:id/electives/selection-config
   */
  async getSelectionConfig(cycleId) {
    return api('GET', `/cycles/${cycleId}/electives/selection-config`);
  },

  async getCreditScopes(cycleId, params) {
    return api('GET', `/cycles/${cycleId}/electives/selection-config/credit-scopes`, { params });
  },

  /**
   * PUT /cycles/:id/electives/selection-config
   */
  async saveSelectionConfig(cycleId, body) {
    return api('PUT', `/cycles/${cycleId}/electives/selection-config`, { data: body });
  },

  /**
   * GET /cycles/:id/electives/selection-config/preview
   */
  async getSelectionPreview(cycleId) {
    return api('GET', `/cycles/${cycleId}/electives/selection-config/preview`);
  },

  /**
   * POST /cycles/:id/electives/selection-config/publish
   */
  async publishSelectionWindow(cycleId) {
    return api('POST', `/cycles/${cycleId}/electives/selection-config/publish`);
  },

  /**
   * POST /cycles/:id/electives/selection-config/pause
   */
  async pauseSelectionWindow(cycleId) {
    return api('POST', `/cycles/${cycleId}/electives/selection-config/pause`);
  },

  /**
   * POST /cycles/:id/electives/selection-config/resume
   */
  async resumeSelectionWindow(cycleId) {
    return api('POST', `/cycles/${cycleId}/electives/selection-config/resume`);
  },

  /**
   * POST /cycles/:id/electives/selection-config/close
   */
  async closeSelectionWindow(cycleId) {
    return api('POST', `/cycles/${cycleId}/electives/selection-config/close`);
  },

  exportUrl(cycleId) {
    return `/api/planning/cycles/${cycleId}/stages/ELECTIVES/export`;
  },
};
