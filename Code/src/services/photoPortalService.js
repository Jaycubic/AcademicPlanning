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
          'Content-Type': 'multipart/form-data',
          'Authorization': `Bearer ${portalToken}`,
        },
        timeout: 60000, // 60s for large uploads
      });
      return response.data;
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      throw new Error(msg);
    }
  }
}

const photoPortalService = new PhotoPortalService();
export default photoPortalService;
