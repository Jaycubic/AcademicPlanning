// Code/src/services/planning/ownershipService.js
import { api, isMockMode } from '../../../services/planning/http';
import { mockResponse } from '../../../services/planning/mock';

export const ownershipService = {
  /** GET /cycles/:id/ownership/summary */
  async getSummary(cycleId) {
    if (isMockMode()) {
      return mockResponse({
        total_courses: 0,
        by_method: {
          ANNEXURE_UNIQUE: 0,
          ANNEXURE_PREFIX: 0,
          ANNEXURE_MAJORITY: 0,
          MANUAL: 0,
          PRIOR_PLAN: 0,
        },
        ambiguous: 0,
        unresolved: 0,
        overrides: 0,
        unmapped_names: [],
      });
    }
    return api('GET', `/cycles/${cycleId}/ownership/summary`);
  },

  /** GET /cycles/:id/ownership?status=attention|unresolved|ambiguous|overridden|all&q=&page=&limit= */
  async list(cycleId, params = {}) {
    if (isMockMode()) {
      return mockResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } });
    }
    return api('GET', `/cycles/${cycleId}/ownership`, { params });
  },

  /** PUT /course-owners/:code */
  async putOverride(code, body) {
    return api('PUT', `/course-owners/${encodeURIComponent(code)}`, { data: body });
  },

  /** DELETE /course-owners/:code */
  async deleteOverride(code) {
    return api('DELETE', `/course-owners/${encodeURIComponent(code)}`);
  },

  /** POST /cycles/:id/ownership/apply */
  async apply(cycleId, body = {}) {
    return api('POST', `/cycles/${cycleId}/ownership/apply`, { data: body });
  },

  /** GET /master-aliases */
  async listAliases() {
    if (isMockMode()) {
      return mockResponse({ data: [] });
    }
    return api('GET', '/master-aliases');
  },

  /** POST /master-aliases */
  async createAlias(body) {
    return api('POST', '/master-aliases', { data: body });
  },

  /** DELETE /master-aliases/:id */
  async deleteAlias(id) {
    return api('DELETE', `/master-aliases/${id}`);
  },
};
