// src/services/studentInfoService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/students';

class StudentInfoService {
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

  async getStudents(page = 1, filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/student-info`, {
        params: { page, ...filters },
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to fetch students');
    }
  }

  async getTotalCount(filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/total-count`, {
        params: filters,
        headers,
        withCredentials: true
      });
      return response.data.total;
    } catch (error) {
      this.handleError(error, 'Failed to fetch total student count');
    }
  }

  async getBatches() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/batches`, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to fetch batches');
    }
  }

  async getRCNames() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/rc-names`, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to fetch RC names');
    }
  }

  async createStudent(studentData) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(`${API_URL}`, studentData, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to create student');
    }
  }

  async updateStudent(id, updateData) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.patch(`${API_URL}/${id}`, updateData, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to update student');
    }
  }

  async getStudentPhoto(photoId) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/photos/${photoId}`, {
        responseType: 'blob',
        headers,
        withCredentials: true
      });
      return URL.createObjectURL(response.data);
    } catch (error) {
      this.handleError(error, 'Failed to fetch student photo');
    }
  }

  async uploadStudentPhoto(photoId, file) {
    const deviceId = await this.getDeviceId();
    const headers = {
      'x-device-id': deviceId,
      'Content-Type': 'multipart/form-data'
    };
    try {
      const formData = new FormData();
      formData.append('photo', file);
      const response = await axios.post(`${API_URL}/photos/${photoId}`, formData, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to upload photo');
    }
  }

  async getPhotoIdStats(filters = {}) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/photo-id-stats`, {
        params: filters,
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to fetch photo/ID card stats');
    }
  }

  handleError(error, defaultMessage) {
    const errorDetails = {
      message: error.message,
      status: error.response?.status,
      data: error.response?.data,
    };
    console.error('API Error:', errorDetails);
    throw new Error(error.response?.data?.message || defaultMessage);
  }
}

const studentInfoService = new StudentInfoService();
export default studentInfoService;
