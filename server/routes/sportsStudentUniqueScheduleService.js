// src/services/sportsStudentUniqueScheduleService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = 'https://flameprogramoffice.in:5050/api/sports-student-unique-schedule';

class SportsStudentUniqueScheduleService {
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

  async getAll(page = 1, limit = 50, search = '', sportsCourseFilter = '', sortField = '', sortDir = '') {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const params = { page, limit, search, sports_course: sportsCourseFilter };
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

  async getUniqueSportsCourses(search = '') {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const searchParam = search ? `?search=${encodeURIComponent(search)}` : '';
    try {
      const response = await axios.get(`${API_URL}/unique${searchParam}`, { headers, withCredentials: true });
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

export const sportsStudentUniqueScheduleService = new SportsStudentUniqueScheduleService();