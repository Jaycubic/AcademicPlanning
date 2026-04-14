// src/services/endTermSemFacultyFeedbackService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL          = '/api/end-term-sem-faculty-feedback';
const SENTIMENT_API    = '/api/comment-analysis';

class EndTermSemFacultyFeedbackService {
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

  async getEndTermSemFacultyFeedback(page = 1, limit = 100, filters = {}, sortField = '', sortDir = '') {
    const headers = await this._headers();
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
    const headers = await this._headers();
    const searchParam = search ? `&search=${encodeURIComponent(search)}` : '';
    try {
      const response = await axios.get(`${API_URL}/unique?column=${column}${searchParam}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateEndTermSemFacultyFeedback(id, feedbackData) {
    const headers = await this._headers();
    try {
      const response = await axios.put(`${API_URL}/${id}`, feedbackData, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async importFromSheet() {
    const headers = await this._headers();
    try {
      const response = await axios.post(`${API_URL}/import`, {}, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ── Per-faculty dashboard methods ──────────────────────────────────────────

  async getMyFeedback(filters = {}) {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${API_URL}/my-feedback`, { params: filters, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getAdminFeedback(facultyName, filters = {}) {
    if (!facultyName?.trim()) throw new Error('faculty_name is required for admin feedback.');
    const headers = await this._headers();
    const params = { faculty_name: facultyName.trim(), ...filters };
    try {
      const response = await axios.get(`${API_URL}/admin`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getFacultyList() {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${API_URL}/admin/faculty-list`, { headers, withCredentials: true });
      return response.data.faculties || [];
    } catch (error) {
      this.handleError(error);
    }
  }

  async getFilterValues(facultyName = '') {
    const headers = await this._headers();
    const params = {};
    if (facultyName?.trim()) params.faculty_name = facultyName.trim();
    try {
      const response = await axios.get(`${API_URL}/filter-values`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getDashboardAnalytics(facultyName = '', terms = []) {
    const headers = await this._headers();
    const params = {};
    if (facultyName?.trim()) params.faculty_name = facultyName.trim();
    if (terms.length > 0) params.terms = terms.join(',');
    try {
      const response = await axios.get(`${API_URL}/analytics`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ── Sentiment analysis methods ─────────────────────────────────────────────

  /**
   * Kick off analysis for all un-analysed comments (skips already done).
   * The server responds immediately; analysis runs in background.
   */
  async runSentimentAnalysis() {
    const headers = await this._headers();
    try {
      const response = await axios.post(`${SENTIMENT_API}/run`, {}, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  /**
   * Force re-run: clears all prior results and re-analyses every comment.
   */
  async rerunSentimentAnalysis() {
    const headers = await this._headers();
    try {
      const response = await axios.post(`${SENTIMENT_API}/rerun`, {}, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  /**
   * Returns { total_with_comments, analysed, pending, percent_complete }
   */
  async getSentimentStatus() {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${SENTIMENT_API}/status`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  /**
   * Returns { total, breakdown: { positive, neutral, negative }, percentages, filters_applied }
   * Optional filters: term, department_account_name, primary_faculty_full_name
   */
  async getSentimentStats(filters = {}) {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${SENTIMENT_API}/stats`, { params: filters, headers, withCredentials: true });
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

export const endTermSemFacultyFeedbackService = new EndTermSemFacultyFeedbackService();