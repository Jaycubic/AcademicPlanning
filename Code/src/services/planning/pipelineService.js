// src/services/planning/pipelineService.js
import { api, upload, isMockMode } from './http';
import { mockResponse, fixtures } from './mock';

export const pipelineService = {
  /** POST /cycles/:id/demand/preflight */
  async preflight(id) {
    if (isMockMode()) return mockResponse(fixtures.preflight);
    return api('POST', `/cycles/${id}/demand/preflight`);
  },

  /** POST /cycles/:id/demand/run → returns a job */
  async runDemand(id) {
    return api('POST', `/cycles/${id}/demand/run`);
  },

  /** POST /cycles/:id/copy-forward/run */
  async runCopyForward(id, opts) {
    return api('POST', `/cycles/${id}/copy-forward/run`, { data: opts });
  },

  /** POST /import/xlsx (multipart) */
  async importXlsx(formData) {
    return upload('/import/xlsx', formData);
  },

  /** POST /cycles/:id/sections/preview */
  async previewSectioning(id, body) {
    if (isMockMode()) return mockResponse(fixtures.preview);
    return api('POST', `/cycles/${id}/sections/preview`, { data: body });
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
