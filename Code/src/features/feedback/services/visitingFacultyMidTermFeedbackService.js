// src/services/visitingFacultyMidTermFeedbackService.js
// Service for the per-faculty mid-term feedback dashboard.
// Mirrors the auth pattern used by other services (device fingerprint + Authorization header).

import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/visiting-faculty-feedback';

class VisitingFacultyMidTermFeedbackService {

  // ── Device fingerprint ─────────────────────────────────────────────────────
  async getDeviceId() {
    let deviceId = localStorage.getItem('deviceId');
    if (!deviceId) {
      const fp     = await load();
      const result = await fp.get();
      deviceId     = result.visitorId;
      localStorage.setItem('deviceId', deviceId);
    }
    return deviceId;
  }

  // ── Request headers ────────────────────────────────────────────────────────
  async _headers() {
    const deviceId = await this.getDeviceId();
    const headers  = { 'x-device-id': deviceId };
    const token    = localStorage.getItem('token');
    if (token && token !== 'undefined' && token !== 'null') {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  // ── Visiting Faculty: all their feedback (sidebar + detail) ────────────────
  // filters: { course_offering?, department_account_name? }
  async getMyFeedback(page = 1, limit = 500, filters = {}) {
    const headers = await this._headers();
    const params  = { page, limit, ...filters };
    try {
      const response = await axios.get(API_URL, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ── Admin: feedback for one specific visiting faculty ──────────────────────
  // facultyName is required – throws if empty.
  async getAdminFeedback(facultyName, page = 1, limit = 500, filters = {}) {
    if (!facultyName?.trim()) throw new Error('faculty_name is required for admin feedback.');
    const headers = await this._headers();
    const params  = { page, limit, faculty_name: facultyName.trim(), ...filters };
    try {
      const response = await axios.get(`${API_URL}/admin`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ── Admin: list of all visiting faculty names (for the selector) ───────────
  async getVisitingFacultyList() {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${API_URL}/admin/faculty-list`, { headers, withCredentials: true });
      return response.data.visitingFaculties || [];
    } catch (error) {
      this.handleError(error);
    }
  }

  // ── Filter dropdown values ─────────────────────────────────────────────────
  // Pass facultyName for admin-scoped values; leave empty for self-scoped values.
  async getFilterValues(facultyName = '') {
    const headers = await this._headers();
    const params  = {};
    if (facultyName?.trim()) params.faculty_name = facultyName.trim();
    try {
      const response = await axios.get(`${API_URL}/filter-values`, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ── Error handler ──────────────────────────────────────────────────────────
  handleError(error) {
    console.error('VisitingFacultyMidTermFeedbackService Error:', {
      message: error.message,
      status:  error.response?.status,
      data:    error.response?.data,
    });
    throw error;
  }
}

export const visitingFacultyMidTermFeedbackService = new VisitingFacultyMidTermFeedbackService();