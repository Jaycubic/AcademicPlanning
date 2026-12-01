// src/services/planning/cycleService.js
import { api, isMockMode } from './http';
import { mockResponse, fixtures } from './mock';

export const cycleService = {
  /** GET /cycles */
  async list() {
    if (isMockMode()) return mockResponse(fixtures.cycles);
    return api('GET', '/cycles');
  },

  /** GET /cycles/:id */
  async get(id) {
    if (isMockMode()) return mockResponse(fixtures.cycles[0] ?? null);
    return api('GET', `/cycles/${id}`);
  },

  /** POST /cycles */
  async create(body) {
    return api('POST', '/cycles', { data: body });
  },

  /** DELETE /cycles/:id (DRAFT plans only; the server reports blockers) */
  async remove(id) {
    return api('DELETE', `/cycles/${id}`);
  },

  /** PATCH /cycles/:id */
  async update(id, body) {
    return api('PATCH', `/cycles/${id}`, { data: body });
  },

  /** POST /cycles/:id/transition */
  async transition(id, { to, reason }) {
    return api('POST', `/cycles/${id}/transition`, { data: { to, reason } });
  },

  /** GET /cycles/:id/policies */
  async getPolicies(id) {
    return api('GET', `/cycles/${id}/policies`);
  },

  /** PUT /cycles/:id/policies */
  async putPolicies(id, policies) {
    return api('PUT', `/cycles/${id}/policies`, { data: policies });
  },

  /** GET /section-id-rules */
  async getRules() {
    return api('GET', '/section-id-rules');
  },

  /** PUT /section-id-rules */
  async putRules(rules) {
    return api('PUT', '/section-id-rules', { data: rules });
  },

  /** GET /course-owners */
  async listOwners(params) {
    if (isMockMode()) return mockResponse(fixtures.owners);
    return api('GET', '/course-owners', { params });
  },

  /** PUT /course-owners/:code */
  async putOwner(code, body) {
    return api('PUT', `/course-owners/${encodeURIComponent(code)}`, { data: body });
  },

  /** POST /course-owners/bulk */
  async bulkOwners(rows) {
    return api('POST', '/course-owners/bulk', { data: rows });
  },
};
