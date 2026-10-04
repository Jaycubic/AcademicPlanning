// src/services/planning/gridService.js
import { api, isMockMode } from './http';
import { mockResponse, fixtures } from './mock';

export const gridService = {
  /** GET /cycles/:id/offerings */
  async listOffering(id, params, signal) {
    if (isMockMode()) return mockResponse(fixtures.offerings);
    return api('GET', `/cycles/${id}/offerings`, { params, signal });
  },

  /** GET /cycles/:id/sections */
  async listSections(id, params, signal) {
    if (isMockMode()) return mockResponse(fixtures.sections);
    return api('GET', `/cycles/${id}/sections`, { params, signal });
  },

  /** GET /cycles/:id/sections/unique?column=&search= */
  async unique(id, column, search, signal) {
    return api('GET', `/cycles/${id}/sections/unique`, {
      params: { column, search },
      signal,
    });
  },

  /** GET /offerings/:id */
  async getOffering(id) {
    if (isMockMode()) {
      const row = fixtures.offerings[0] ?? {};
      return mockResponse(row);
    }
    return api('GET', `/offerings/${id}`);
  },

  /** PATCH /sections/:pk */
  async patchSection(pk, body) {
    return api('PATCH', `/sections/${pk}`, { data: body });
  },

  /** PATCH /offerings/:id */
  async patchOffering(id, body) {
    return api('PATCH', `/offerings/${id}`, { data: body });
  },

  /** POST /offerings/:id/resplit */
  async resplit(id, body) {
    return api('POST', `/offerings/${id}/resplit`, { data: body });
  },

  /** POST /offerings/:id/sections */
  async addSection(id, body) {
    return api('POST', `/offerings/${id}/sections`, { data: body });
  },

  /** DELETE /sections/:pk */
  async cancelSection(pk, { hard } = {}) {
    return api('DELETE', `/sections/${pk}`, { params: { hard } });
  },

  /** POST /sections/merge */
  async merge(body) {
    return api('POST', '/sections/merge', { data: body });
  },

  /** POST /sections/:pk/unmerge */
  async unmerge(pk) {
    return api('POST', `/sections/${pk}/unmerge`);
  },

  /** POST /offerings/:id/reletter */
  async reletter(id, { preview } = {}) {
    return api('POST', `/offerings/${id}/reletter`, { data: { preview } });
  },

  /** POST /sections/bulk-update */
  async bulkUpdate(body) {
    return api('POST', '/sections/bulk-update', { data: body });
  },

  /** GET /sections/:pk/history */
  async history(pk) {
    return api('GET', `/sections/${pk}/history`);
  },
};
