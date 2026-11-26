// Code/src/services/masterClassPortalService.js
// API service for the Sports MasterClass Registration Portal — public endpoints (no admin auth)

import axios from 'axios';

const API_URL = '/api/masterclass-portal';

class MasterClassPortalService {
  /**
   * Check whether registration is open, along with current fee and window timestamps.
   * @returns {Promise<{ is_open: boolean, opens_at: string, closes_at: string, emergency_override_active: boolean, current_fee: string }>}
   */
  async getStatus() {
    try {
      const response = await axios.get(`${API_URL}/status?t=${Date.now()}`);
      return response.data;
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      const code = error.response?.data?.code || null;
      const err = new Error(msg);
      err.code = code;
      err.rustError = error.response?.data;
      throw err;
    }
  }

  /**
   * Look up a student by student ID (stu_num) to fetch profile, eligible courses, and active events.
   * @param {string} stuNum
   * @returns {Promise<{ stu_num: string, student_name: string, batch: string, eligible_courses: Array, open_events: Array, already_registered: Array, suggested_default_course: string|null }>}
   */
  async lookupStudent(stuNum) {
    try {
      const response = await axios.post(`${API_URL}/lookup`, {
        stu_num: String(stuNum).trim(),
      });
      return response.data;
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      const code = error.response?.data?.code || null;
      const err = new Error(msg);
      err.code = code;
      err.rustError = error.response?.data;
      throw err;
    }
  }

  /**
   * Retrieve a randomly rotated active payment QR code.
   * @returns {Promise<{ id: number, account_holder_name: string, upi_vpa: string, image_url: string }>}
   */
  async getActiveQr() {
    try {
      const response = await axios.get(`${API_URL}/active-qr?t=${Date.now()}`);
      return response.data;
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      const code = error.response?.data?.code || null;
      const err = new Error(msg);
      err.code = code;
      err.rustError = error.response?.data;
      throw err;
    }
  }

  /**
   * Submit registration for one event.
   * Called once per selected event sequentially.
   * @param {{ stu_num: string, event_uid: string, boosted_sport_course: string, transaction_id: string, qr_code_id: number }} payload
   * @returns {Promise<object>}
   */
  async registerForEvent(payload) {
    try {
      const response = await axios.post(`${API_URL}/register`, payload);
      return response.data;
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      const code = error.response?.data?.code || null;
      const err = new Error(msg);
      err.code = code;
      err.new_qr = error.response?.data?.new_qr || null;
      err.rustError = error.response?.data;
      throw err;
    }
  }

  /**
   * Upload a payment screenshot for quality-gate check.
   * @param {FormData} formData  — must contain a `screenshot` file field
   * @returns {Promise<{ screenshot_ref: string, width: number, height: number, file_size_bytes: number, brightness: number, contrast: number, sharpness: number }>}
   */
  async uploadScreenshot(formData) {
    try {
      const response = await axios.post(`${API_URL}/upload-screenshot`, formData, {
        // Do NOT manually set 'Content-Type': 'multipart/form-data' — doing so strips
        // the multipart boundary, causing multer/busboy on Node to crash with "Unexpected end of form".
        timeout: 60000,
      });
      return response.data;
    } catch (error) {
      const data = error.response?.data;
      const msg = data?.message || data?.error || error.message;
      const reasons = data?.reasons || [];
      const err = new Error(msg);
      err.code = data?.code || null;
      err.reasons = reasons;
      err.rustError = data;
      throw err;
    }
  }

  /**
   * Health check for Node and Rust service
   */
  async healthCheck() {
    try {
      const response = await axios.get(`${API_URL}/health`);
      return response.data;
    } catch (error) {
      return { node: 'ok', rust: { status: 'down', error: error.message } };
    }
  }
}

const masterClassPortalService = new MasterClassPortalService();
export default masterClassPortalService;
