// src/services/planning/workflowService.js
import { api } from './http';

/**
 * Workflow service for the HOD/Dean submission flow.
 * scope() is also used by usePlanningScope hook.
 */
export const workflowService = {
  /** GET /me/scope — returns { is_admin, departments, schools, can } */
  async scope() {
    return api('GET', '/me/scope');
  },

  /** GET /cycles/:cycleId/submissions?school_id=&status= */
  async submissions(cycleId, { school_id, status } = {}) {
    return api('GET', `/cycles/${cycleId}/submissions`, {
      params: { school_id, status },
    });
  },

  /** GET /cycles/:cycleId/findings?department_id= */
  async findings(cycleId, deptId) {
    return api('GET', `/cycles/${cycleId}/findings`, {
      params: { department_id: deptId },
    });
  },

  /** POST /cycles/:cycleId/submit?department_id= */
  async submit(cycleId, deptId, { note } = {}) {
    return api('POST', `/cycles/${cycleId}/submit`, {
      data: { department_id: deptId, note },
    });
  },

  /** POST /cycles/:cycleId/return?department_id= */
  async returnBack(cycleId, deptId, { note } = {}) {
    return api('POST', `/cycles/${cycleId}/return`, {
      data: { department_id: deptId, note },
    });
  },

  /** POST /cycles/:cycleId/approve?department_id= */
  async approve(cycleId, deptId, { note, force } = {}) {
    return api('POST', `/cycles/${cycleId}/approve`, {
      data: { department_id: deptId, note, force },
    });
  },

  /** POST /cycles/:cycleId/reopen */
  async reopen(cycleId, { department_id, note } = {}) {
    return api('POST', `/cycles/${cycleId}/reopen`, {
      data: { department_id, note },
    });
  },

  /** POST /cycles/:cycleId/notify */
  async notify(cycleId, { kind, department_ids } = {}) {
    return api('POST', `/cycles/${cycleId}/notify`, {
      data: { kind, department_ids },
    });
  },
};
