import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';
import { locationService } from './locationService';

const API_URL = 'https://flameprogramoffice.in:5050/api/queue-count';

class QueueCountService {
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

  async getHeaders() {
    const deviceId = await this.getDeviceId();
    return { 'x-device-id': deviceId };
  }

  async getQueueCounts() {
    const headers = await this.getHeaders();
    try {
      const response = await axios.get(`${API_URL}/counts`, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getQueueList(locationName, DeviceId, department, page = 1, limit = 100, date) {
    const headers = await this.getHeaders();
    try {
      const response = await axios.get(`${API_URL}/list`, {
        params: { locationName, DeviceId, department, page, limit, date },
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getLocations() {
    try {
      return await locationService.getLocations();
    } catch (error) {
      this.handleError(error);
    }
  }

  async getSummaryTableData(date) {
    const headers = await this.getHeaders();
    try {
      const response = await axios.get(`${API_URL}/summary`, {
        params: { date },
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getReportedStudentsSummary() {
    const headers = await this.getHeaders();
    try {
      const response = await axios.get(`${API_URL}/reported-summary`, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getReportedStudentsList(page = 1, limit = 100, batch) {
    const headers = await this.getHeaders();
    try {
      const response = await axios.get(`${API_URL}/reported-list`, {
        params: { page, limit, batch },
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  handleError(error) {
    const errorDetails = {
      message: error.message,
      status: error.response?.status,
      data: error.response?.data,
    };
    console.error('API Error:', errorDetails);
    throw error;
  }
}

export const queueCountService = new QueueCountService();
