// src/services/sportsAttendanceService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/sports-attendance';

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

  async getAll(page = 1, limit = 50, filters = {}, sortField = '', sortDir = '') {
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

  async getUnique(column, search = '', sport_name = '', coach_name = '') {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const searchParam = search ? `&search=${encodeURIComponent(search)}` : '';
    const sportParam = sport_name ? `&sport_name=${encodeURIComponent(sport_name)}` : '';
    const coachParam = coach_name ? `&coach_name=${encodeURIComponent(coach_name)}` : '';
    try {
      const response = await axios.get(`${API_URL}/unique?column=${column}${searchParam}${sportParam}${coachParam}`, { headers, withCredentials: true });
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

  async exportData(filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const params = { ...filters };
    try {
      const response = await axios.get(`${API_URL}/export`, {
        params,
        headers,
        withCredentials: true,
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'Sports_Attendance_Raw.xlsx');
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      this.handleError(error);
    }
  }

  async exportConsolidatedData(filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const params = { ...filters };
    try {
      const response = await axios.get(`${API_URL}/export-consolidated`, {
        params,
        headers,
        withCredentials: true,
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'Sports_Consolidated_Report.xlsx');
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      this.handleError(error);
    }
  }

  async checkRebuildStatus() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/rebuild-status`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      // If the endpoint doesn't respond, assume not rebuilding
      console.error('Error checking rebuild status:', error);
      return { rebuilding: false };
    }
  }

  async overrideAttendance({ stu_num, sports_course, term, punchdate, reason, custom_reason, action }) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(`${API_URL}/override`, {
        stu_num, sports_course, term, punchdate, reason, custom_reason, action,
      }, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getOverrideLogs(page = 1, limit = 50, filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const params = { page, limit, ...filters };
    try {
      const response = await axios.get(`${API_URL}/override-logs`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async overrideGrade({ stu_num, sports_course, term, new_grade, reason, custom_reason, action }) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(`${API_URL}/grade-override`, {
        stu_num, sports_course, term, new_grade, reason, custom_reason, action,
      }, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getGradeOverrideLogs(page = 1, limit = 50, filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const params = { page, limit, ...filters };
    try {
      const response = await axios.get(`${API_URL}/grade-override-logs`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getUGradeStudents(pageOrParams = 1, limit = 50, filters = {}) {
    let params = {};
    if (typeof pageOrParams === 'object' && pageOrParams !== null) {
      params = { page: 1, limit: 50, ...pageOrParams };
    } else {
      params = { page: pageOrParams, limit, ...filters };
    }
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/u-grade-students`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async applySpecialExemption({ students, stu_num, sports_course, term, student_name, coach_name, exemption_percentage, comment }) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(`${API_URL}/special-exemption`, {
        students, stu_num, sports_course, term, student_name, coach_name, exemption_percentage, comment,
      }, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async importSpecialExemptionsFromGoogleSheet() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(
        `${API_URL}/special-exemption/import-google-sheet`,
        {},
        { headers, withCredentials: true }
      );
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async revertSpecialExemption({ id, stu_num, sports_course, term }) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(`${API_URL}/special-exemption/revert`, {
        id, stu_num, sports_course, term,
      }, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getSpecialExemptionLogs(page = 1, limit = 50, filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const params = { page, limit, ...filters };
    try {
      const response = await axios.get(`${API_URL}/special-exemption-logs`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ─── MasterClass Attendance Overrides ──────────────────────────────────────
  async getMasterClassAttendanceOverrides(page = 1, limit = 50, filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const params = { page, limit, ...filters };
    try {
      const response = await axios.get('/api/sports-masterclass-registrations/attendance-overrides', {
        params,
        headers,
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async revertMasterClassManualAttendance(registrationId, remarks = '') {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(`/api/sports-masterclass-registrations/${registrationId}/revert-manual-attendance`, {
        remarks,
      }, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ─── Load Sports Attendance (Google Sheet offline courses) ───────────────
  async syncLoadedAttendanceFromSheet() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(`${API_URL}/load-attendance/sync`, {}, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getLoadedAttendance(page = 1, limit = 25, filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const params = { page, limit, ...filters };
    try {
      const response = await axios.get(`${API_URL}/load-attendance`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getLoadedCourses() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/load-attendance/courses`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async deleteLoadedAttendance(id) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.delete(`${API_URL}/load-attendance/${id}`, { headers, withCredentials: true });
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

export const sportsAttendanceService = new SportsAttendanceService();
