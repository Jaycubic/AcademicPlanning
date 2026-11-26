// src/services/facultyProfileService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/faculty-profile';

class FacultyProfileService {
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

  // Get all profiles (admin view, paginated)
  async getAllProfiles(page = 1, limit = 50, search = '', visitingOnly = false) {
    const headers = await this._headers();
    try {
      const response = await axios.get(API_URL, {
        params: { page, limit, search, visiting_only: visitingOnly },
        headers,
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Get single profile by employee_id
  async getProfile(employee_id) {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${API_URL}/${employee_id}`, {
        headers,
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Update text fields
  async updateProfile(employee_id, data) {
    const headers = await this._headers();
    try {
      const response = await axios.put(`${API_URL}/${employee_id}`, data, {
        headers,
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Upload PAN card attachment (+ optional pan_card_number in FormData)
  async uploadPanCard(employee_id, file, panCardNumber = '') {
    const headers = await this._headers();
    const formData = new FormData();
    formData.append('pan_card_attachment', file);
    if (panCardNumber) formData.append('pan_card_number', panCardNumber);
    try {
      const response = await axios.post(`${API_URL}/${employee_id}/pan`, formData, {
        headers: { ...headers },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Upload Aadhar card attachment
  async uploadAadharCard(employee_id, file, aadharCardNumber = '') {
    const headers = await this._headers();
    const formData = new FormData();
    formData.append('aadhar_card_attachment', file);
    if (aadharCardNumber) formData.append('aadhar_card_number', aadharCardNumber);
    try {
      const response = await axios.post(`${API_URL}/${employee_id}/aadhar`, formData, {
        headers: { ...headers },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Upload self photo
  async uploadSelfPhoto(employee_id, file) {
    const headers = await this._headers();
    const formData = new FormData();
    formData.append('self_photo', file);
    try {
      const response = await axios.post(`${API_URL}/${employee_id}/photo`, formData, {
        headers: { ...headers },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Upload cancel cheque
  async uploadCancelCheque(employee_id, file) {
    const headers = await this._headers();
    const formData = new FormData();
    formData.append('cancel_cheque_copy', file);
    try {
      const response = await axios.post(`${API_URL}/${employee_id}/cheque`, formData, {
        headers: { ...headers },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Upload RCTC attachment
  async uploadRctc(employee_id, file) {
    const headers = await this._headers();
    const formData = new FormData();
    formData.append('rctc_attachment', file);
    try {
      const response = await axios.post(`${API_URL}/${employee_id}/rctc`, formData, {
        headers: { ...headers },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Upload Driving License attachment (+ optional driving_license_number)
  async uploadDrivingLicense(employee_id, file, drivingLicenseNumber = '') {
    const headers = await this._headers();
    const formData = new FormData();
    formData.append('driving_license_attachment', file);
    if (drivingLicenseNumber) formData.append('driving_license_number', drivingLicenseNumber);
    try {
      const response = await axios.post(`${API_URL}/${employee_id}/driving-license`, formData, {
        headers: { ...headers },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // Get attachment URL for preview/download
  getAttachmentUrl(employee_id, type) {
    return `${API_URL}/${employee_id}/attachment/${type}`;
  }

  // ── Own Profile Methods ────────────────────────────────────────────────────

  async getOwnProfile() {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${API_URL}/my/profile`, {
        headers,
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateOwnProfile(data) {
    const headers = await this._headers();
    try {
      const response = await axios.put(`${API_URL}/my/profile`, data, {
        headers,
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async uploadOwnAttachment(type, file, extraData = {}) {
    const headers = await this._headers();
    const formData = new FormData();
    const fieldMap = {
      pan: 'pan_card_attachment',
      aadhar: 'aadhar_card_attachment',
      photo: 'self_photo',
      cheque: 'cancel_cheque_copy',
      rctc: 'rctc_attachment',
      'driving-license': 'driving_license_attachment',
    };
    formData.append(fieldMap[type] || type, file);
    Object.keys(extraData).forEach(key => formData.append(key, extraData[key]));

    try {
      const response = await axios.post(`${API_URL}/my/upload/${type}`, formData, {
        headers: { ...headers },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  getOwnAttachmentUrl(type) {
    return `${API_URL}/my/attachment/${type}`;
  }

  async getFileBlobUrl(url) {
    const headers = await this._headers();
    try {
      const response = await axios.get(url, {
        headers,
        withCredentials: true,
        responseType: 'blob',
      });
      return URL.createObjectURL(response.data);
    } catch (error) {
      console.error('Error fetching file blob:', error);
      throw error;
    }
  }

  handleError(error) {
    const errorDetails = {
      message: error.message,
      status: error.response?.status,
      data: error.response?.data,
    };
    console.error('FacultyProfileService Error:', errorDetails);
    throw error;
  }
}

export const facultyProfileService = new FacultyProfileService();
