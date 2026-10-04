// src/services/planning/jobService.js
import { api } from './http';

export const jobService = {
  /** GET /jobs/:jobId */
  async get(jobId) {
    return api('GET', `/jobs/${jobId}`);
  },
};
