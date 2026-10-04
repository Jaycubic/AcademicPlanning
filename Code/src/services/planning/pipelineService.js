// src/services/planning/pipelineService.js
import { api, upload, isMockMode } from './http';
import { mockResponse, fixtures } from './mock';

export const pipelineService = {
  /** POST /cycles/:id/preflight */
  async preflight(id) {
    if (isMockMode()) return mockResponse(fixtures.preflight);
    return api('POST', `/cycles/${id}/preflight`);
  },

  /** POST /cycles/:id/demand → returns a job */
  async runDemand(id) {
    return api('POST', `/cycles/${id}/demand`);
  },

  /** POST /cycles/:id/copy-forward */
  async runCopyForward(id, opts) {
    return api('POST', `/cycles/${id}/copy-forward`, { data: opts });
  },

  /** POST /cycles/import (multipart) */
  async importXlsx(formData) {
    return upload('/cycles/import', formData);
  },

  /** POST /cycles/:id/section-preview */
  async previewSectioning(id, body) {
    if (isMockMode()) return mockResponse(fixtures.preview);
    return api('POST', `/cycles/${id}/section-preview`, { data: body });
  },

  /** POST /cycles/:id/sections/generate → returns a job */
  async generateSections(id, body) {
    return api('POST', `/cycles/${id}/sections/generate`, { data: body });
  },

  /** POST /cycles/:id/validate → returns findings */
  async validate(id, body) {
    if (isMockMode()) return mockResponse(fixtures.findings);
    return api('POST', `/cycles/${id}/validate`, { data: body });
  },

  /** GET /engine/health */
  async engineHealth() {
    return api('GET', '/engine/health');
  },
};
