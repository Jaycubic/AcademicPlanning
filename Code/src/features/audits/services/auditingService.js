// src/services/auditingService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_BASE = '/api';
const UOK_URL = `${API_BASE}/uok-auditing`;
const SPORTS_URL = `${API_BASE}/sports-auditing`;
const CGPA_URL = `${API_BASE}/cgpa-auditing`;

const SPECIALIZATION_URL = `${API_BASE}/specialization-auditing`;
const EXPERIENTIAL_URL = `${API_BASE}/experiential-learning-auditing`;
const FOUNDATION_URL = `${API_BASE}/foundation-core-auditing`;
const OTHERS_SHORTFALL_URL = `${API_BASE}/others-shortfall`;
const SAVE_AUDIT_URL = `${API_BASE}/save-audit`;

class AuditingService {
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
      console.error('Auditing API Error:', error.response?.data || error.message);
      throw error;
    }
  }

  // --- Common Filters ---

  async getUniqueBatches(search = '') {
    return this.fetch(`${UOK_URL}/batches/unique`, 'GET', null, { search });
  }

  async getValidAcademicYears(batch) {
    if (!batch) return [];
    return this.fetch(`${UOK_URL}/academic-years`, 'GET', null, { batch });
  }

  async getValidPeriods(batch, academicYear) {
    if (!batch || !academicYear) return [];
    return this.fetch(`${UOK_URL}/periods`, 'GET', null, { batch, academicYear });
  }

  // --- Trigger Audits ---

  async runUokAudit(batch, academicYear, period, fourthYearIds = null, cohortMode = 'include', auditMode = 'across') {
    const body = { batch, academicYear, period };
    if (fourthYearIds) { body.fourthYearIds = fourthYearIds; body.cohortMode = cohortMode; }
    if (auditMode) body.auditMode = auditMode;
    return this.fetch(`${UOK_URL}/audit`, 'POST', body);
  }

  async runSportsAudit(batch, academicYear, period, fourthYearIds = null, cohortMode = 'include', auditMode = 'across') {
    const body = { batch, academicYear, period };
    if (fourthYearIds) { body.fourthYearIds = fourthYearIds; body.cohortMode = cohortMode; }
    if (auditMode) body.auditMode = auditMode;
    return this.fetch(`${SPORTS_URL}/audit`, 'POST', body);
  }

  async runCgpaAudit(batch, academicYear, period, fourthYearIds = null, cohortMode = 'include', auditMode = 'across') {
    const body = { batch, academicYear, period };
    if (fourthYearIds) { body.fourthYearIds = fourthYearIds; body.cohortMode = cohortMode; }
    if (auditMode) body.auditMode = auditMode;
    return this.fetch(`${CGPA_URL}/audit`, 'POST', body);
  }

  async runSpecializationAudit(batch, academicYear, semester, fourthYearIds = null, cohortMode = 'include', auditMode = 'across') {
    const body = { batch, academicYear, semester };
    if (fourthYearIds) { body.fourthYearIds = fourthYearIds; body.cohortMode = cohortMode; }
    if (auditMode) body.auditMode = auditMode;
    return this.fetch(`${SPECIALIZATION_URL}/audit`, 'POST', body);
  }

  async runExperientialAudit(batch, academicYear, period, fourthYearIds = null, cohortMode = 'include', auditMode = 'across') {
    const body = { batch, academicYear, period };
    if (fourthYearIds) { body.fourthYearIds = fourthYearIds; body.cohortMode = cohortMode; }
    if (auditMode) body.auditMode = auditMode;
    return this.fetch(`${EXPERIENTIAL_URL}/audit`, 'POST', body);
  }

  async runFoundationAudit(batch, academicYear, period, fourthYearIds = null, cohortMode = 'include', auditMode = 'across') {
    const body = { batch, academicYear, period };
    if (fourthYearIds) { body.fourthYearIds = fourthYearIds; body.cohortMode = cohortMode; }
    if (auditMode) body.auditMode = auditMode;
    return this.fetch(`${FOUNDATION_URL}/audit`, 'POST', body);
  }

  async runOthersShortfallAudit(batch, academicYear, semester, fourthYearIds = null, cohortMode = 'include', auditMode = 'across') {
    const body = { batch, academicYear, semester };
    if (fourthYearIds) { body.fourthYearIds = fourthYearIds; body.cohortMode = cohortMode; }
    if (auditMode) body.auditMode = auditMode;
    return this.fetch(`${OTHERS_SHORTFALL_URL}/trigger-audit`, 'POST', body);
  }

  // --- Static Read Methods ---

  async fetchUokResults(batch, academicYear, page = 1, limit = 100, search = '') {
    return this.fetch(`${UOK_URL}/audit-Result`, 'GET', null, { batch, academicYear, page, limit, search });
  }

  async fetchSportsResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${SPORTS_URL}/audit-Result`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchCgpaResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${CGPA_URL}/audit-Result`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchSpecializationResults(batch, academicYear, semester, page = 1, limit = 100, search = '') {
    return this.fetch(`${SPECIALIZATION_URL}/audit-Result`, 'GET', null, { batch, academicYear, semester, page, limit, search });
  }

  async fetchExperientialResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${EXPERIENTIAL_URL}/audit-Result`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchFoundationResults(batch, academicYear, period, page = 1, limit = 100, search = '') {
    return this.fetch(`${FOUNDATION_URL}/audit-Result`, 'GET', null, { batch, academicYear, period, page, limit, search });
  }

  async fetchOthersShortfallResults(batch, academicYear, semester, page = 1, limit = 100, search = '') {
    return this.fetch(`${OTHERS_SHORTFALL_URL}/audit-data`, 'GET', null, { batch, academicYear, semester, page, limit, search });
  }

  async exportAuditData(filters, fourthYearIds = null, cohortMode = 'include', auditMode = 'across') {
    const { batch, academicYear, period } = filters;
    const deviceId = await this.getDeviceId();
    const url = `${API_BASE}/export/audit-excel`;

    try {
      const response = await axios({
        url,
        method: 'POST',
        headers: { 'x-device-id': deviceId, 'Content-Type': 'application/json' },
        withCredentials: true,
        responseType: 'blob',
        data: { batch, academicYear, period, fourthYearIds, cohortMode, auditMode },
      });

      // Create a link and trigger download
      const downloadUrl = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = downloadUrl;
      const modeLabel = auditMode === 'specific' ? `-${period}-Specific` : '';
      link.setAttribute('download', `${batch}-${academicYear}${modeLabel}-Audit.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error('Export Error:', error);
      let errorMsg = 'Failed to download Excel report';
      if (error.response?.data instanceof Blob) {
        const text = await error.response.data.text();
        try {
          const json = JSON.parse(text);
          errorMsg = json.message || errorMsg;
        } catch (e) { }
      } else if (error.response?.data?.message) {
        errorMsg = error.response.data.message;
      }
      throw new Error(errorMsg);
    }
  }

  async saveSnapshot(data) {
    return this.fetch(`${SAVE_AUDIT_URL}/save`, 'POST', data);
  }

  // --- Credits Audit (Year 4 / Year 3 exit) ---

  // Check if a batch has mixed students (some in FourthYearStudentData).
  // Returns { isMixed: bool, fourthYearCount: number }
  async checkCohort(batch) {
    if (!batch) return { isMixed: false, fourthYearCount: 0 };
    return this.fetch(`${API_BASE}/credits-auditing/check-cohort`, 'GET', null, { batch });
  }

  // Fetch the canonical student IDs for the Year-4 cohort of a batch.
  // Returns { ids: string[] }
  async getFourthYearIds(batch) {
    if (!batch) return [];
    const result = await this.fetch(`${API_BASE}/credits-auditing/fourth-year-ids`, 'GET', null, { batch });
    return result?.ids ?? [];
  }

  async runCreditsAudit(batch, academicYear, semester, cohort = null, auditMode = 'across') {
    const body = { batch, academicYear, semester };
    if (cohort) body.cohort = cohort;
    if (auditMode) body.auditMode = auditMode;
    return this.fetch(`${API_BASE}/credits-auditing/trigger`, 'POST', body);
  }

  async fetchCreditsResults(batch, academicYear, semester) {
    return this.fetch(`${API_BASE}/credits-auditing/data`, 'GET', null, { batch, academicYear, semester });
  }

  async importExcel(file, onProgress) {
    const deviceId = await this.getDeviceId();
    const formData = new FormData();
    formData.append('file', file);

    const config = {
      method: 'POST',
      url: `${API_BASE}/import/audit-excel`,
      data: formData,
      headers: {
        'x-device-id': deviceId,
        'Content-Type': 'multipart/form-data'
      },
      withCredentials: true,
      onUploadProgress: (progressEvent) => {
        if (onProgress) {
          const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percentCompleted);
        }
      }
    };

    const response = await axios(config);
    return response.data;
  }
}

export const auditingService = new AuditingService();
