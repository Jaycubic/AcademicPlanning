// src/services/QueueDashboardService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = 'https://flameprogramoffice.in:5050/api/queue-dashboard';

class QueueDashboardService {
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

  async createQueue(queueData) {
    const headers = await this.getHeaders();
    const res = await axios.post(API_URL, queueData, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async getWaitingQueues() {
    const headers = await this.getHeaders();
    const res = await axios.get(`${API_URL}/waiting`, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async getActiveQueues() {
    const headers = await this.getHeaders();
    const res = await axios.get(`${API_URL}/active`, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async getActiveQueuesForDashboard() {
    const headers = await this.getHeaders();
    const res = await axios.get(`${API_URL}/active-dashboard`, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async getCompletedQueues() {
    const headers = await this.getHeaders();
    const res = await axios.get(`${API_URL}/completed`, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async setQueueOn(id) {
    const headers = await this.getHeaders();
    const res = await axios.put(`${API_URL}/${id}/on`, {}, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async setQueueOff(id) {
    const headers = await this.getHeaders();
    const res = await axios.put(`${API_URL}/${id}/off`, {}, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async deleteQueue(id) {
    const headers = await this.getHeaders();
    const res = await axios.delete(`${API_URL}/${id}`, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async getDepartmentCounters() {
    const headers = await this.getHeaders();
    const res = await axios.get(`${API_URL}/counters`, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async moveQueueToCounter(id, newCounterId) {
    const headers = await this.getHeaders();
    const res = await axios.put(`${API_URL}/${id}/move`, { newCounterId }, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async getWaitingQueuesSpecial() {
    const headers = await this.getHeaders();
    const res = await axios.get(`${API_URL}/waiting-special`, {
      headers,
      withCredentials: true
    });
    return res.data;
  }

  async getActiveQueuesSpecial() {
    const headers = await this.getHeaders();
    const res = await axios.get(`${API_URL}/active-special`, {
      headers,
      withCredentials: true
    });
    return res.data;
  }
}

export const queueDashboardService = new QueueDashboardService();
