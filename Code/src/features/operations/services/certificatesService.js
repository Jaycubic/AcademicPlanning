// src/services/certificatesService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/certificates';

class CertificatesService {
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

  async importFromSheet() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(`${API_URL}/import`, {}, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to import from Google Sheets');
    }
  }

  async generateCertificate(studentIds) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const parsedStudentIds = studentIds.map(id => parseInt(id, 10)).filter(id => !isNaN(id));
      if (parsedStudentIds.length === 0) {
        throw new Error('No valid student IDs provided');
      }
      const response = await axios.post(`${API_URL}/generate`, {
        studentIds: parsedStudentIds
      }, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to generate certificates');
    }
  }

  async getCertificates(page, filters) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}?page=${page}&search=${filters.search || ''}&degree=${filters.degree || ''}&date=${filters.date || ''}`, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to fetch certificates');
    }
  }

  async cancelJob(jobId) {
    const deviceId = await this.getDeviceId();
    try {
      const response = await axios.delete(`${API_URL}/job/${jobId}`, {
        headers: { 'x-device-id': deviceId },
        withCredentials: true
      });
      return response.data;
    } catch (_) {
      // Silently fail — this fires on page unload
    }
  }

  async getJobStatus(jobId) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/job/${jobId}/status`, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to fetch job status');
    }
  }

  async getTotalCount(filters) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/count?search=${filters.search || ''}&degree=${filters.degree || ''}&date=${filters.date || ''}`, {
        headers,
        withCredentials: true
      });
      return response.data.count;
    } catch (error) {
      this.handleError(error, 'Failed to fetch total count');
    }
  }

  handleError(error, defaultMessage) {
    const errorDetails = {
      message: error.message,
      status: error.response?.status,
      data: error.response?.data,
    };
    console.error('API Error:', errorDetails);
    throw new Error(error.response?.data?.message || defaultMessage);
  }
}

export default new CertificatesService();
