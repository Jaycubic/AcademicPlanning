// src/services/planning/facultyService.js
import { api } from '../../../services/planning/http';

export const facultyService = {
  /**
   * Search faculty: GET /faculty/search
   * @param {{ q, scope, department_id, cycle_id, limit, signal }} params
   */
  async search({ q, scope, department_id, cycle_id, limit = 15, signal } = {}) {
    return api('GET', '/faculty/search', {
      params: { q, scope, department_id, cycle_id, limit },
      signal,
    });
  },

  /** GET /faculty/:id/feedback-summary?terms= */
  async feedbackSummary(id, { terms = 4 } = {}) {
    return api('GET', `/faculty/${id}/feedback-summary`, {
      params: { terms },
    });
  },

  /** POST /faculty/feedback-bulk — body: { faculty_ids: number[] } */
  async feedbackBulk(ids) {
    return api('POST', '/faculty/feedback-bulk', {
      data: { faculty_ids: ids },
    });
  },

  /** GET /faculty/:id/load?cycle_id= */
  async load(id, cycleId) {
    return api('GET', `/faculty/${id}/load`, { params: { cycle_id: cycleId } });
  },

  /** GET /courses/:code/faculty-history?cycle_id= */
  async courseHistory(code, cycleId) {
    return api('GET', `/courses/${encodeURIComponent(code)}/faculty-history`, {
      params: { cycle_id: cycleId },
    });
  },

  /**
   * PUT /sections/:pk/faculty
   * body: { primary?: {...}, secondary?: {...}, expected_updated_at }
   */
  async setFaculty(sectionPk, body) {
    return api('PUT', `/sections/${sectionPk}/faculty`, { data: body });
  },

  /** POST /sections/bulk-assign */
  async bulkAssign(body) {
    return api('POST', '/sections/bulk-assign', { data: body });
  },

  /** GET /faculty/unlinked?cycle_id=&limit= */
  async unlinked({ cycle_id, limit = 50 } = {}) {
    return api('GET', '/faculty/unlinked', { params: { cycle_id, limit } });
  },

  /** POST /faculty/aliases */
  async createAlias(body) {
    return api('POST', '/faculty/aliases', { data: body });
  },

  /** GET /faculty/aliases?faculty_id= */
  async listAliases(facultyId) {
    return api('GET', '/faculty/aliases', { params: { faculty_id: facultyId } });
  },
};
