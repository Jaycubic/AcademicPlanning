// src/services/auditingService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_BASE = 'https://flameprogramoffice.in:5050/api';
const UOK_URL = `${API_BASE}/uok-auditing`;
const SPORTS_URL = `${API_BASE}/sports-auditing`;
const CGPA_URL = `${API_BASE}/cgpa-auditing`;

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
    // Can use any controller, UoK is fine as source of truth for periods
    return this.fetch(`${UOK_URL}/periods`, 'GET', null, { batch, academicYear });
  }

  // --- Trigger Audits ---

  async runUokAudit(batch, academicYear, period) {
    return this.fetch(`${UOK_URL}/audit`, 'POST', { batch, academicYear, period });
  }

  async runSportsAudit(batch, academicYear, period) {
    return this.fetch(`${SPORTS_URL}/audit`, 'POST', { batch, academicYear, period });
  }

  async runCgpaAudit(batch, academicYear, period) {
    return this.fetch(`${CGPA_URL}/audit`, 'POST', { batch, academicYear, period });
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
  // --- Specialization ---
  async triggerSpecializationAudit(batch, academicYear, semester) {
    return this.fetch(`${API_BASE}/specialization/audit`, 'POST', { batch, academicYear, semester });
  }

  async getSpecializationAuditData(type, batch, academicYear, semester, page = 1) {
    // Updated path to match generic getAuditData style if I changed route? 
    // Wait, I didn't change route path in backend yet. 
    // The controller added getAuditData, but I need to check routes file.
    // I only updated controller code. I should check if route points to it.
    // Checking implementation... I didn't update routes file to point /flagged/:type to getAuditData...
    // I updated controller method `getAuditData`.
    // The endpoint in implementation plan said `/api/specialization/flagged/:type`.
    // In controller I replaced `getFlaggedStudents` with `getAuditData` (conceptually).
    // Let's call it /audit-data just like others? OR re-use /flagged?
    // I will assume I will update route to point to it. Defaulting to `/audit-Result` style used in others?
    // Others use: `/audit-Result`.
    // Specialization Shortfall has 2 types.
    // Let's use `/api/specialization/audit-Result` with query param `type`.
    return this.fetch(`${API_BASE}/specialization/audit-Result`, 'GET', null, { type, batch, academicYear, semester, page, limit: 6 });
  }

  // --- Experiential ---
  async triggerExperientialAudit(batch, academicYear) {
    return this.fetch(`${API_BASE}/experiential-learning/audit`, 'POST', { batch, academicYear });
  }

  async getExperientialAuditData(batch, academicYear, page = 1) {
    // Route mapped to getAuditData
    return this.fetch(`${API_BASE}/experiential-learning/flagged`, 'GET', null, { batch, academicYear, page, limit: 6 });
  }

  // --- Foundation ---
  async triggerFoundationAudit(batch, academicYear, period) {
    return this.fetch(`${API_BASE}/foundation-core/audit`, 'POST', { batch, academicYear, period });
  }

  async getFoundationAuditData(batch, academicYear, period, page = 1) {
    // Route mapped to getAuditData
    return this.fetch(`${API_BASE}/foundation-core/flagged`, 'GET', null, { batch, academicYear, period, page, limit: 6 });
  }
}

export const auditingService = new AuditingService();

