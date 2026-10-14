// src/services/sportsMasterClassService.js
// Admin API service for Sports MasterClass management (events, registrations, QR, settings)
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const EVENTS_URL = '/api/sports-masterclass-events';
const REGISTRATIONS_URL = '/api/sports-masterclass-registrations';
const QR_URL = '/api/sports-masterclass-qr';
const SETTINGS_URL = '/api/sports-masterclass-settings';

class SportsMasterClassService {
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
    return { 'x-device-id': deviceId };
  }

  // ─── Events ──────────────────────────────────────────────────────────────────

  async getEvents(params = {}) {
    const headers = await this._headers();
    const response = await axios.get(EVENTS_URL, { params, headers, withCredentials: true });
    return response.data;
  }

  async getEventByUid(eventUid) {
    const headers = await this._headers();
    const response = await axios.get(`${EVENTS_URL}/${eventUid}`, { headers, withCredentials: true });
    return response.data;
  }

  async createEvent(payload) {
    const headers = await this._headers();
    const response = await axios.post(EVENTS_URL, payload, { headers, withCredentials: true });
    return response.data;
  }

  async updateEvent(eventUid, payload) {
    const headers = await this._headers();
    const response = await axios.put(`${EVENTS_URL}/${eventUid}`, payload, { headers, withCredentials: true });
    return response.data;
  }

  async updateEventStatus(eventUid, status) {
    const headers = await this._headers();
    const response = await axios.patch(`${EVENTS_URL}/${eventUid}/status`, { status }, { headers, withCredentials: true });
    return response.data;
  }

  async recalculateEventBoosts(eventUid) {
    const headers = await this._headers();
    const response = await axios.post(`${EVENTS_URL}/${eventUid}/recalculate-boosts`, {}, { headers, withCredentials: true });
    return response.data;
  }

  // ─── Registrations ───────────────────────────────────────────────────────────

  async getRegistrations(params = {}) {
    const headers = await this._headers();
    const response = await axios.get(REGISTRATIONS_URL, { params, headers, withCredentials: true });
    return response.data;
  }

  async getRegistrationSummary() {
    const headers = await this._headers();
    const response = await axios.get(`${REGISTRATIONS_URL}/summary`, { headers, withCredentials: true });
    return response.data;
  }

  async recalculateAllBoosts() {
    const headers = await this._headers();
    const response = await axios.post(`${REGISTRATIONS_URL}/recalculate-all`, {}, { headers, withCredentials: true });
    return response.data;
  }

  async recalculateSingleBoost(registrationId) {
    const headers = await this._headers();
    const response = await axios.post(`${REGISTRATIONS_URL}/${registrationId}/recalculate-boost`, {}, { headers, withCredentials: true });
    return response.data;
  }

  async getPaymentProcessing(registrationId) {
    const headers = await this._headers();
    const response = await axios.get(`${REGISTRATIONS_URL}/${registrationId}/processing`, { headers, withCredentials: true });
    return response.data;
  }

  async retryOcr(registrationId) {
    const headers = await this._headers();
    const response = await axios.post(`${REGISTRATIONS_URL}/${registrationId}/retry-ocr`, {}, { headers, withCredentials: true });
    return response.data;
  }

  async retryDriveUpload(registrationId) {
    const headers = await this._headers();
    const response = await axios.post(`${REGISTRATIONS_URL}/${registrationId}/retry-drive-upload`, {}, { headers, withCredentials: true });
    return response.data;
  }

  async replaceScreenshot(registrationId, formData) {
    const headers = await this._headers();
    const response = await axios.post(
      `${REGISTRATIONS_URL}/${registrationId}/replace-screenshot`,
      formData,
      { headers, withCredentials: true }
    );
    return response.data;
  }

  async flagSafe(registrationId, payload = {}) {
    const headers = await this._headers();
    const response = await axios.post(
      `${REGISTRATIONS_URL}/${registrationId}/flag-safe`,
      payload,
      { headers, withCredentials: true }
    );
    return response.data;
  }

  async markManualAttendance(registrationId, payload) {
    const headers = await this._headers();
    const response = await axios.post(
      `${REGISTRATIONS_URL}/${registrationId}/manual-attendance`,
      payload,
      { headers, withCredentials: true }
    );
    return response.data;
  }

  async revertManualAttendance(registrationId, payload = {}) {
    const headers = await this._headers();
    const response = await axios.post(
      `${REGISTRATIONS_URL}/${registrationId}/revert-manual-attendance`,
      payload,
      { headers, withCredentials: true }
    );
    return response.data;
  }

  async getMasterClassAttendanceOverrides(page = 1, limit = 50, filters = {}) {
    const headers = await this._headers();
    const params = { page, limit, ...filters };
    const response = await axios.get(`${REGISTRATIONS_URL}/attendance-overrides`, {
      params,
      headers,
      withCredentials: true,
    });
    return response.data;
  }

  // ─── QR Codes ────────────────────────────────────────────────────────────────

  async getQrCodes() {
    const headers = await this._headers();
    const response = await axios.get(QR_URL, { headers, withCredentials: true });
    return response.data;
  }

  async uploadQrCode(formData) {
    const headers = await this._headers();
    const response = await axios.post(QR_URL, formData, {
      headers: { ...headers },
      withCredentials: true,
    });
    return response.data;
  }

  async toggleQrActive(id, isActive) {
    const headers = await this._headers();
    const response = await axios.patch(`${QR_URL}/${id}/toggle-active`, { is_active: isActive }, { headers, withCredentials: true });
    return response.data;
  }

  async deleteQrCode(id) {
    const headers = await this._headers();
    const response = await axios.delete(`${QR_URL}/${id}`, { headers, withCredentials: true });
    return response.data;
  }

  // ─── Settings ────────────────────────────────────────────────────────────────

  async getSettings() {
    const headers = await this._headers();
    const response = await axios.get(SETTINGS_URL, { headers, withCredentials: true });
    return response.data;
  }

  async updateSettings(payload) {
    const headers = await this._headers();
    const response = await axios.put(SETTINGS_URL, payload, { headers, withCredentials: true });
    return response.data;
  }

  async toggleEmergencyOverride(active, note = '') {
    const headers = await this._headers();
    const response = await axios.patch(`${SETTINGS_URL}/emergency`, { active, note }, { headers, withCredentials: true });
    return response.data;
  }
}

export const sportsMasterClassService = new SportsMasterClassService();
