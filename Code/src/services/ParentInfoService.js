import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = 'https://flameprogramoffice.in:5050/students';

class ParentInfoService {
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

  async getParentDetails(page = 1, filters = {}) {
    const { search = '' } = filters;
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/parents-info`, {
        params: { page, search },
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error, 'Failed to fetch parent details');
    }
  }

  async getTotalCount(filters = {}) {
    const { search = '' } = filters;
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/total-count`, {
        params: { search },
        headers,
        withCredentials: true
      });
      return response.data.total;
    } catch (error) {
      this.handleError(error, 'Failed to fetch total student count');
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

  async deleteStudent(id) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      await axios.delete(`${API_URL}/${id}`, {
        headers,
        withCredentials: true
      });
    } catch (error) {
      this.handleError(error, 'Failed to delete student');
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

const parentInfoService = new ParentInfoService();
export default parentInfoService;
