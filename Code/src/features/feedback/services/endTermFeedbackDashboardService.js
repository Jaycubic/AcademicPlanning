// src/services/endTermFeedbackDashboardService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/end-term-feedback-dashboard';

class EndTermFeedbackDashboardService {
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

  async _headers() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const token = localStorage.getItem('token');
    if (token && token !== 'undefined' && token !== 'null') {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  /**
   * Returns all distinct terms for the term selector dropdown.
   * @returns {Promise<string[]>}
   */
  async getTerms() {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${API_URL}/terms`, { headers, withCredentials: true });
      return response.data.terms || [];
    } catch (error) {
      this.handleError(error);
    }
  }

  /**
   * Returns distinct departments, optionally filtered by term.
   * @param {string} [term]
   * @returns {Promise<string[]>}
   */
  async getDepartments(term = '') {
    const headers = await this._headers();
    const params = {};
    if (term) params.term = term;
    try {
      const response = await axios.get(`${API_URL}/departments`, { params, headers, withCredentials: true });
      return response.data.departments || [];
    } catch (error) {
      this.handleError(error);
    }
  }

  /**
   * Returns top-level KPI summary stats.
   * @param {string} term
   * @param {string} [department]
   * @returns {Promise<{coursesOffered, avgInstructor, avgCourse, totalResponses, totalBooked}>}
   */
  async getKpis(term, department = 'All') {
    if (!term) throw new Error('term is required for getKpis');
    const headers = await this._headers();
    const params = { term, department };
    try {
      const response = await axios.get(`${API_URL}/kpis`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  /**
   * Returns per-course ratings for the bar chart and course detail table.
   * @param {string} term
   * @param {string} [department]
   * @returns {Promise<{courses: Array}>}
   */
  async getCourseRatings(term, department = 'All') {
    if (!term) throw new Error('term is required for getCourseRatings');
    const headers = await this._headers();
    const params = { term, department };
    try {
      const response = await axios.get(`${API_URL}/course-ratings`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  /**
   * Returns per-question averages for radar and learning outcome charts.
   * @param {string} term
   * @param {string} [department]
   * @returns {Promise<{radar: {labels, data}, learning: {labels, data}}>}
   */
  async getQuestionAverages(term, department = 'All') {
    if (!term) throw new Error('term is required for getQuestionAverages');
    const headers = await this._headers();
    const params = { term, department };
    try {
      const response = await axios.get(`${API_URL}/question-averages`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  /**
   * Returns booked vs responded counts per department.
   * @param {string} term
   * @returns {Promise<{departments: Array<{name, booked, responded}>}>}
   */
  async getDepartmentParticipation(term) {
    if (!term) throw new Error('term is required for getDepartmentParticipation');
    const headers = await this._headers();
    const params = { term };
    try {
      const response = await axios.get(`${API_URL}/department-participation`, { params, headers, withCredentials: true });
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
    console.error('Dashboard API Error:', errorDetails);
    throw error;
  }
}

export const endTermFeedbackDashboardService = new EndTermFeedbackDashboardService();
