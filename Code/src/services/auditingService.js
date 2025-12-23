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

  // --- Fetch Flagged Data ---

  async getUokFlagged(uokName, batch, academicYear) {
    return this.fetch(`${UOK_URL}/flagged/${encodeURIComponent(uokName)}`, 'GET', null, { batch, academicYear });
  }
  
  // Wrapper to get ALL UoK flagged categories
  async getAllUokFlagged(batch, academicYear) {
    const uoks = [
      'UoK - Fine & Performing Arts', 
      'UoK - Humanities', 
      'UoK - Physical & Natural Sciences', 
      'UoK - Global Studies', 
      'UoK - Social Sciences'
    ];
    
    const results = {};
    await Promise.all(uoks.map(async (uok) => {
      const students = await this.getUokFlagged(uok, batch, academicYear);
      if (students && students.length > 0) {
        results[uok] = students;
      }
    }));
    return results;
  }

  async getSportsFlagged(batch, academicYear, period) {
    return this.fetch(`${SPORTS_URL}/flagged`, 'GET', null, { batch, academicYear, period });
  }

  async getCgpaFlagged(batch, academicYear, period) {
    return this.fetch(`${CGPA_URL}/flagged`, 'GET', null, { batch, academicYear, period });
  }

  // --- Full Workflow ---
  
  async runFullAuditAndFetch(batch, academicYear, period) {
    // 1. Trigger all audits in parallel
    const [uokRes, sportsRes, cgpaRes] = await Promise.all([
      this.runUokAudit(batch, academicYear, period),
      this.runSportsAudit(batch, academicYear, period),
      this.runCgpaAudit(batch, academicYear, period)
    ]);

    // 2. Fetch specific details for flagged items
    // (Note: The trigger response includes summary counts, but we want full lists for the table)
    
    const [uokDetails, sportsDetails, cgpaDetails] = await Promise.all([
      this.getAllUokFlagged(batch, academicYear),
      this.getSportsFlagged(batch, academicYear, period),
      this.getCgpaFlagged(batch, academicYear, period)
    ]);

    return {
      summary: {
        uok: uokRes.uokCounts,
        sports: sportsRes.flaggedCount,
        cgpa: cgpaRes.flaggedCount
      },
      details: {
        uok: uokDetails,
        sports: sportsDetails,
        cgpa: cgpaDetails
      }
    };
  }
}

export const auditingService = new AuditingService();
