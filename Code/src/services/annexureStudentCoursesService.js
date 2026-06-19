import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/annexurestudentcourses';

class AnnexureStudentCoursesService {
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

  async getAllAnnexureStudentCourses(page = 1, limit = 100, filters = {}, sortField = '', sortDir = '') {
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

  // One row per unique student, same filter/sort/search contract as
  // getAllAnnexureStudentCourses above — this is what the dashboard grid
  // calls now that records are grouped by student.
  async getStudentsSummary(page = 1, limit = 50, filters = {}, sortField = '', sortDir = '') {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const params = { page, limit, ...filters };
    if (sortField) {
      params.sortField = sortField;
      params.sortDir = sortDir;
    }
    try {
      const response = await axios.get(`${API_URL}/students`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Every course row for one student, unfiltered. The detail modal applies
  // semester / academic year / year filters locally against this payload.
  async getStudentCourses(studentId) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/students/${studentId}/courses`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Dashboard statistics strip — same filters object as the grid, so the
  // numbers always describe exactly what's currently visible.
  async getStats(filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/stats`, { params: filters, headers, withCredentials: true });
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

  async getUniqueAcademicYears() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/unique-academic-years`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getCriteria() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/criteria`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateCriteria(id, enabled) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.put(`${API_URL}/criteria/${id}`, { enabled }, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async createAnnexureStudentCourse(annexureStudentCourseData) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(API_URL, annexureStudentCourseData, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getAnnexureStudentCourseById(id) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/${id}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateAnnexureStudentCourse(id, annexureStudentCourseData) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.put(`${API_URL}/${id}`, annexureStudentCourseData, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async deleteAnnexureStudentCourse(id) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.delete(`${API_URL}/${id}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async populate() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(`${API_URL}/populate`, {}, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getJobStatus(jobId) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/populate/${jobId}`, { headers, withCredentials: true });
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

export const annexureStudentCoursesService = new AnnexureStudentCoursesService();
