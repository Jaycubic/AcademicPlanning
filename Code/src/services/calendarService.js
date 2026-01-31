// src/services/calendarService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = 'https://flameprogramoffice.in:5050/api/calendar';

class CalendarService {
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

  async getEvents() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(API_URL, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async createEvent(data) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.post(API_URL, data, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateEvent(id, data) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.put(`${API_URL}/${id}`, data, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async deleteEvent(id, type) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.delete(`${API_URL}/${id}?type=${type}`, { headers, withCredentials: true });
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

export const calendarService = new CalendarService();
