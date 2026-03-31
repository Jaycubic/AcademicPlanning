// src/services/visitingFacultyMidTermFeedbackService.js
// Service for the Visiting Faculty "My Course Feedback" page.
// Mirrors the auth pattern used by facultyProfileService.js
// (device fingerprint + Authorization header).

import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/visiting-faculty-feedback';

class VisitingFacultyMidTermFeedbackService {
  // ── Device fingerprint helper ──────────────────────────────────────────────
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

  // ── Build request headers ──────────────────────────────────────────────────
  async _headers() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    const token = localStorage.getItem('token');
    if (token && token !== 'undefined' && token !== 'null') {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  // ── Visiting Faculty: fetch their own feedback ─────────────────────────────
  // filters: { course_offering, department_account_name }
  async getMyFeedback(page = 1, limit = 100, filters = {}) {
    const headers = await this._headers();
    const params = { page, limit, ...filters };
    try {
      const response = await axios.get(API_URL, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ── Admin: fetch feedback for all visiting faculty (or a specific one) ─────
  // facultyName: string (empty = all visiting faculty rows)
  // filters: { course_offering, department_account_name }
  async getAdminFeedback(facultyName = '', page = 1, limit = 100, filters = {}) {
    const headers = await this._headers();
    const params = { page, limit, ...filters };
    if (facultyName && facultyName.trim() !== '') {
      params.faculty_name = facultyName.trim();
    }
    try {
      const response = await axios.get(`${API_URL}/admin`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ── Get distinct filter-dropdown values ────────────────────────────────────
  // For admin, pass facultyName to scope the values; leave empty for all.
  async getFilterValues(facultyName = '') {
    const headers = await this._headers();
    const params = {};
    if (facultyName && facultyName.trim() !== '') {
      params.faculty_name = facultyName.trim();
    }
    try {
      const response = await axios.get(`${API_URL}/filter-values`, {
        params,
        headers,
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ── Error handler ──────────────────────────────────────────────────────────
  handleError(error) {
    const errorDetails = {
      message: error.message,
      status: error.response?.status,
      data: error.response?.data,
    };
    console.error('VisitingFacultyMidTermFeedbackService Error:', errorDetails);
    throw error;
  }
}

export const visitingFacultyMidTermFeedbackService = new VisitingFacultyMidTermFeedbackService();
