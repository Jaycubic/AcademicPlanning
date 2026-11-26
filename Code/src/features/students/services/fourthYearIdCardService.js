// src/services/fourthYearIdCardService.js
// Mirrors studentInfoService.js but targets /api/fourth-year endpoints.
// No getBatches() method — 4th Year is always one batch.
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/fourth-year';

class FourthYearIdCardService {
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

  async getStudents(page = 1, filters = {}) {
    const deviceId = await this.getDeviceId();
    try {
      const response = await axios.get(`${API_URL}/students`, {
        params: { page, ...filters },
        headers: { 'x-device-id': deviceId },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to fetch 4th Year students');
    }
  }

  async getTotalCount(filters = {}) {
    const deviceId = await this.getDeviceId();
    try {
      const response = await axios.get(`${API_URL}/total-count`, {
        params: filters,
        headers: { 'x-device-id': deviceId },
        withCredentials: true,
      });
      return response.data.total;
    } catch (error) {
      this.handleError(error, 'Failed to fetch 4th Year student count');
    }
  }

  async importFromSheet() {
    const deviceId = await this.getDeviceId();
    try {
      const response = await axios.post(`${API_URL}/import`, {}, {
        headers: { 'x-device-id': deviceId },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to import 4th Year data from Google Sheet');
    }
  }

  handleError(error, defaultMessage) {
    const errorDetails = {
      message : error.message,
      status  : error.response?.status,
      data    : error.response?.data,
    };
    console.error('[FourthYearIdCardService] API Error:', errorDetails);
    throw new Error(error.response?.data?.message || defaultMessage);
  }
}

const fourthYearIdCardService = new FourthYearIdCardService();
export default fourthYearIdCardService;
