// src/services/sportsAttendanceService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = 'https://flameprogramoffice.in:5050/api/sports-attendance';

class SportsAttendanceService {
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

  async getDashboard(filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/dashboard`, { params: filters, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getFilters(search = '') {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/filters?search=${encodeURIComponent(search)}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getStudentDetails(stu_num) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/student/${stu_num}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getOverallStats() {
    // Assume this is fetched from cache or separate endpoint; for now, mock or integrate
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      // If backend has /stats, use it; else derive from dashboard
      const response = await axios.get(`${API_URL}/stats`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
      return { totalStudents: 0, totalSessions: 0, totalPresent: 0, overallPercentage: 0 };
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

export const sportsAttendanceService = new SportsAttendanceService();