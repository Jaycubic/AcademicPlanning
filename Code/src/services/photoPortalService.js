// Code/src/services/photoPortalService.js
// API service for the Photo Upload Portal — public endpoints (no admin auth)

import axios from 'axios';

const API_URL = '/api/photo-portal';

class PhotoPortalService {
  /**
   * Validate a student ID and receive a portal token + prefilled data.
   * @param {number} studentId
   * @returns {{ token: string, student: object, expires_in: number }}
   */
  async validateStudent(studentId) {
    try {
      const response = await axios.post(`${API_URL}/validate`, {
        studentId: Number(studentId),
      });
      return response.data;
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      throw new Error(msg);
    }
  }

  /**
   * Upload a photo + update DOB/BloodGroup.
   * @param {File} photoFile
   * @param {string} dob — 'YYYY-MM-DD'
   * @param {string} bloodGroup — e.g. 'A+', 'B-'
   * @param {string} portalToken — JWT from validateStudent
   */
  async uploadPhoto(photoFile, dob, bloodGroup, portalToken) {
    try {
      const formData = new FormData();
      formData.append('photo', photoFile);
      if (dob) formData.append('dob', dob);
      if (bloodGroup) formData.append('bloodGroup', bloodGroup);

      const response = await axios.post(`${API_URL}/upload`, formData, {
        headers: {
          // Do NOT set Content-Type manually — the browser must auto-generate it
          // with the multipart boundary (e.g. "multipart/form-data; boundary=----WebKit...")
          // Setting it explicitly strips the boundary → busboy "Unexpected end of form"
          'Authorization': `Bearer ${portalToken}`,
        },
        timeout: 120000, // 120s for large uploads
      });
      return response.data;
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      const code = error.response?.data?.code || null;
      const err = new Error(msg);
      err.code = code;
      throw err;
    }
  }

  /**
   * Terminate the student session immediately (revoking in Redis).
   * @param {string} portalToken
   */
  async logout(portalToken) {
    try {
      const response = await axios.post(`${API_URL}/logout`, {}, {
        headers: {
          'Authorization': `Bearer ${portalToken}`,
        },
      });
      return response.data;
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      throw new Error(msg);
    }
  }

  /**
   * Securely retrieve the student's existing photo file as a Blob.
   * @param {string} portalToken
   * @returns {Promise<Blob>}
   */
  async fetchExistingPhoto(portalToken) {
    try {
      const response = await axios.get(`${API_URL}/photo?t=${Date.now()}`, {
        headers: {
          'Authorization': `Bearer ${portalToken}`,
        },
        responseType: 'blob',
      });
      return response.data;
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      const code = error.response?.data?.code || null;
      const err = new Error(msg);
      err.code = code;
      throw err;
    }
  }
}

const photoPortalService = new PhotoPortalService();
export default photoPortalService;
