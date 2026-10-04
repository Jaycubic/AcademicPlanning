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

  /** GET /cycles/:cycleId/submissions/:deptId/findings */
  async findings(cycleId, deptId) {
    return api('GET', `/cycles/${cycleId}/submissions/${deptId}/findings`);
  },

  /** POST /cycles/:cycleId/submissions/:deptId/submit */
  async submit(cycleId, deptId, { note } = {}) {
    return api('POST', `/cycles/${cycleId}/submissions/${deptId}/submit`, {
      data: { note },
    });
  },

  /** POST /cycles/:cycleId/submissions/:deptId/return */
  async returnBack(cycleId, deptId, { note } = {}) {
    return api('POST', `/cycles/${cycleId}/submissions/${deptId}/return`, {
      data: { note },
    });
  },

  /** POST /cycles/:cycleId/submissions/:deptId/approve */
  async approve(cycleId, deptId, { note, force } = {}) {
    return api('POST', `/cycles/${cycleId}/submissions/${deptId}/approve`, {
      data: { note, force },
    });
  },

  /** POST /cycles/:cycleId/submissions/reopen */
  async reopen(cycleId, { department_id, note } = {}) {
    return api('POST', `/cycles/${cycleId}/submissions/reopen`, {
      data: { department_id, note },
    });
  },

  /** POST /cycles/:cycleId/submissions/notify */
  async notify(cycleId, { kind, department_ids } = {}) {
    return api('POST', `/cycles/${cycleId}/submissions/notify`, {
      data: { kind, department_ids },
    });
  },
};
