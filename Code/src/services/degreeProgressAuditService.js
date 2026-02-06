// src/services/degreeProgressAuditService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';
const API_URL = 'https://flameprogramoffice.in:5050/api/degreeprogressaudit';
class DegreeProgressAuditService {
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
  async getDegreeProgressAudit(page = 1, limit = 100, filters = {}, sortField = '', sortDir = '') {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const params = { page, limit, ...filters };
    if (sortField) {
      params.sortField = sortField;
      params.sortDir = sortDir;
    }
    try {
      const response = await axios.get(API_URL, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }
  async getUnique(column, search = '') {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const searchParam = search ? `&search=${encodeURIComponent(search)}` : '';
    try {
      const response = await axios.get(`${API_URL}/unique?column=${column}${searchParam}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }
  async importFromSheet() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(`${API_URL}/import`, {}, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }
  async getImportStatus(jobId) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/import-status/${jobId}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }
  async exportRepairReport() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get('https://flameprogramoffice.in:5050/api/specialization-repair/report', {
        headers,
        withCredentials: true,
        responseType: 'blob'
      });
      return response; // Return full response to check status code
    } catch (error) {
      if (error.response?.status === 202) return error.response;
      this.handleError(error);
    }
  }
  async getReportStatus() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get('https://flameprogramoffice.in:5050/api/specialization-repair/report-status', {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }
  async triggerRepair() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post('https://flameprogramoffice.in:5050/api/specialization-repair/trigger', {}, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }
  handleError(error) {
    const errorDetails = {
      message: error.message,
      status: error.response?.status,
      data: error.response?.data,
    };
    console.error('API Error:', errorDetails);
    throw error;
  }
}
export const degreeProgressAuditService = new DegreeProgressAuditService();