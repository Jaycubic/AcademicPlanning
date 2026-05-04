// src/services/pgauditingService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_BASE = '/api';
const PG_CGPA_URL = `${API_BASE}/pg-cgpa-auditing`;
const PG_SPORTS_URL = `${API_BASE}/pg-sports-auditing`;
const PG_CORE_URL = `${API_BASE}/pg-core-course-auditing`;
const PG_LIBERAL_ED_URL = `${API_BASE}/pg-liberal-ed-auditing`;
const PG_CAPSTONE_URL = `${API_BASE}/pg-capstone-auditing`;
const PG_SPECIALIZATION_URL = `${API_BASE}/pg-specialization-auditing`;
const PG_EXPERIENTIAL_URL = `${API_BASE}/pg-experiential-learning-auditing`;
const PG_ELECTIVE_URL = `${API_BASE}/pg-elective-auditing`;
const PG_GRADUATION_PROJECT_URL = `${API_BASE}/pg-graduation-project-auditing`;
const PG_VALUE_ADDED_URL = `${API_BASE}/pg-value-added-auditing`;
const SAVE_AUDIT_URL = `${API_BASE}/save-audit`;
const PG_EXPORT_URL = `${API_BASE}/pg-export`;

class PgAuditingService {
  async getDeviceId() {
    let deviceId = localStorage.getItem('deviceId');
    if (!deviceId) {
      const fp = await load();
      const result = await fp.get();
      deviceId = result.visitorId;
      localStorage.setItem('deviceId', deviceId);
    }
    return deviceId;
  }

  async fetch(url, method = 'GET', data = null, params = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };

    try {
      const config = {
        method,
        url,
        headers,
        withCredentials: true,
        params,
        data,
      };

      const response = await axios(config);
      return response.data;
    } catch (error) {
      console.error('PG Auditing API Error:', error.response?.data || error.message);
      throw error;
    }
  }

  // --- Common Filters ---

  async getUniqueBatches(search = '') {
    return this.fetch(`${PG_CORE_URL}/unique-batches`, 'GET', null, { search });
  }

  async getValidAcademicYears(batch) {
    if (!batch) return [];
    return this.fetch(`${PG_CORE_URL}/valid-academic-years`, 'GET', null, { batch });
  }

  async getValidPeriods(batch, academicYear) {
    if (!batch || !academicYear) return [];
    return this.fetch(`${PG_CORE_URL}/valid-periods`, 'GET', null, { batch, academicYear });
  }

  // --- Trigger Audits ---

  async runCgpaAudit(batch, academicYear, period) {
    return this.fetch(`${PG_CGPA_URL}/audit`, 'POST', { batch, academicYear, period });
  }

  async runSportsAudit(batch, academicYear, period) {
    return this.fetch(`${PG_SPORTS_URL}/audit`, 'POST', { batch, academicYear, period });
  }

  async runCoreAudit(batch, academicYear, period) {
    return this.fetch(`${PG_CORE_URL}/trigger`, 'POST', { batch, academicYear, period });
  }

  // Future PG Audits placeholders
  async runLiberalEducationAudit(batch, academicYear, period) { 
    return this.fetch(`${PG_LIBERAL_ED_URL}/trigger`, 'POST', { batch, academicYear, period });
  }
  async runCapstoneAudit(batch, academicYear, period) { 
    return this.fetch(`${PG_CAPSTONE_URL}/trigger`, 'POST', { batch, academicYear, period });
  }
  async runSpecializationAudit(batch, academicYear, period) {
    return this.fetch(`${PG_SPECIALIZATION_URL}/trigger`, 'POST', { batch, academicYear, period });
  }
  async runExperientialAudit(batch, academicYear, period) {
    return this.fetch(`${PG_EXPERIENTIAL_URL}/trigger`, 'POST', { batch, academicYear, period });
  }
  async runElectiveAudit(batch, academicYear, period) {
    return this.fetch(`${PG_ELECTIVE_URL}/trigger`, 'POST', { batch, academicYear, period });
  }
  async runGraduationProjectAudit(batch, academicYear, period) {
    return this.fetch(`${PG_GRADUATION_PROJECT_URL}/trigger`, 'POST', { batch, academicYear, period });
  }
  async runValueAddedAudit(batch, academicYear, period) {
    return this.fetch(`${PG_VALUE_ADDED_URL}/trigger`, 'POST', { batch, academicYear, period });
  }

  // --- Results ---

  async fetchCgpaResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_CGPA_URL}/audit-Result`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchSportsResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_SPORTS_URL}/audit-Result`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchCoreResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_CORE_URL}/audit-data`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchLiberalEducationResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_LIBERAL_ED_URL}/results`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchCapstoneResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_CAPSTONE_URL}/results`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchSpecializationMajorResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_SPECIALIZATION_URL}/results/major`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchSpecializationMinorResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_SPECIALIZATION_URL}/results/minor`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchExperientialLearningResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_EXPERIENTIAL_URL}/results`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchElectiveCourseResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_ELECTIVE_URL}/results`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchGraduationProjectResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_GRADUATION_PROJECT_URL}/results`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchValueAddedResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${PG_VALUE_ADDED_URL}/results`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async saveSnapshot(data) {
    return this.fetch(`${SAVE_AUDIT_URL}/save`, 'POST', data);
  }

  async exportAuditToExcel(batch, academicYear, period) {
    const deviceId = await this.getDeviceId();
    const params = new URLSearchParams({ batch, academicYear });
    if (period) params.append('period', period);

    const response = await axios({
      method: 'GET',
      url: `${PG_EXPORT_URL}/audit-excel?${params.toString()}`,
      headers: { 'x-device-id': deviceId },
      withCredentials: true,
      responseType: 'blob',
    });

    const blob = new Blob([response.data], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${batch}-${academicYear}${period ? '-' + period : ''}-PG-Audit.xlsx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}

export const pgauditingService = new PgAuditingService();
