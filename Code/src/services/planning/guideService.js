// src/services/planning/guideService.js
'use strict';

import { api, isMockMode } from './http';
import startContextFixture from './__fixtures__/start_context.json';
import readinessMidwayFixture from './__fixtures__/readiness_midway.json';
import readinessBlockedFixture from './__fixtures__/readiness_blocked.json';
import readinessHodFixture from './__fixtures__/readiness_hod.json';
import pipelineResultFixture from './__fixtures__/pipeline_result.json';

export function emitPlanningChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('planning:changed'));
  }
}

export const guideService = {
  /**
   * GET /api/planning/start-context
   */
  async startContext() {
    if (isMockMode()) {
      return { data: startContextFixture };
    }
    return api('GET', '/start-context');
  },

  /**
   * POST /api/planning/cycles/start
   */
  async startCycle(body) {
    if (isMockMode()) {
      return {
        data: {
          cycle: {
            id: 99,
            academic_year: body?.academic_year || 'AY 2027-28',
            status: 'DRAFT',
          },
          jobId: body?.run_pipeline ? 'mock-pipe-job-1' : null,
        },
      };
    }
    return api('POST', '/cycles/start', { data: body });
  },

  /**
   * GET /api/planning/cycles/:id/readiness
   */
  async readiness(cycleId) {
    if (isMockMode()) {
      if (typeof location !== 'undefined') {
        if (location.search.includes('mock=blocked')) return { data: readinessBlockedFixture };
        if (location.search.includes('mock=hod')) return { data: readinessHodFixture };
      }
      return { data: readinessMidwayFixture };
    }
    return api('GET', `/cycles/${cycleId}/readiness`);
  },

  /**
   * POST /api/planning/cycles/:id/pipeline/run
   */
  async runPipeline(cycleId, body = {}) {
    if (isMockMode()) {
      return {
        data: {
          jobId: 'mock-pipe-job-1',
          type: 'PIPELINE_RUN',
          cycleId,
          result: pipelineResultFixture,
        },
      };
    }
    return api('POST', `/cycles/${cycleId}/pipeline/run`, { data: body });
  },
};
