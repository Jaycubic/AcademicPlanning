// src/services/communicationService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API = '/api/communication';

class CommunicationService {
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

  async fetch(url, method = 'GET', data = null, params = {}) {
    const deviceId = await this.getDeviceId();
    const config = {
      method, url, params, data,
      headers: { 'x-device-id': deviceId },
      withCredentials: true,
    };
    const response = await axios(config);
    return response.data;
  }

  // ── Snapshots ──────────────────────────────────────────────────────────────
  getAllSnapshots()    { return this.fetch(`/api/save-audit/snapshots`); }
  getCommSnapshots()  { return this.fetch(`${API}/snapshots`); }

  // ── Table data ─────────────────────────────────────────────────────────────
  getTableData(snapshotIds) {
    return this.fetch(`${API}/table-data`, 'GET', null, {
      snapshotIds: Array.isArray(snapshotIds) ? snapshotIds.join(',') : snapshotIds,
    });
  }

  // ── Student history ────────────────────────────────────────────────────────
  getStudentHistory(studentId) { return this.fetch(`${API}/history/${studentId}`); }

  // ── Message types (includes default_subject + default_body templates) ──────
  getMessageTypes() { return this.fetch(`${API}/message-types`); }

  // ── Send email ─────────────────────────────────────────────────────────────
  sendEmail(payload) { return this.fetch(`${API}/send`, 'POST', payload); }

  // ── Email Configuration CRUD ───────────────────────────────────────────────
  getEmailConfigs()           { return this.fetch(`${API}/email-configs`); }
  createEmailConfig(data)     { return this.fetch(`${API}/email-configs`, 'POST', data); }
  updateEmailConfig(id, data) { return this.fetch(`${API}/email-configs/${id}`, 'PUT', data); }
  setDefaultConfig(id)        { return this.fetch(`${API}/email-configs/${id}/set-default`, 'PUT'); }
  deleteEmailConfig(id)       { return this.fetch(`${API}/email-configs/${id}`, 'DELETE'); }
  testEmailConfig(id)         { return this.fetch(`${API}/email-configs/${id}/test`, 'POST'); }

  // ── Student photo URL (served directly from API server static route) ────────
  // Returns a URL — the browser loads it directly. Falls back to null if 404.
  getStudentPhotoUrl(studentId) {
    if (!studentId) return null;
    return `/api/student-photos/${studentId}`;
  }

  // ── Full XLSX export — opens browser download ──────────────────────────────
  exportGrid(snapshotIds) {
    const ids = Array.isArray(snapshotIds) ? snapshotIds.join(',') : snapshotIds;
    window.open(`${API}/export?snapshotIds=${encodeURIComponent(ids)}`, '_blank');
  }
}

export const communicationService = new CommunicationService();
