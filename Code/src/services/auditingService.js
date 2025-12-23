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
}

export const auditingService = new AuditingService();
