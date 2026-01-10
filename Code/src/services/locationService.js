import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = 'https://flameprogramoffice.in:5050/api/locations';

class LocationService {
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

  async getLocations() {
    const headers = await this.getHeaders();
    try {
      const response = await axios.get(API_URL, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getLocationById(id) {
    const headers = await this.getHeaders();
    try {
      const response = await axios.get(`${API_URL}/${id}`, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async createLocation(locationData) {
    const headers = await this.getHeaders();
    try {
      const response = await axios.post(API_URL, locationData, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateLocation(id, locationData) {
    const headers = await this.getHeaders();
    try {
      const response = await axios.put(`${API_URL}/${id}`, locationData, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async deleteLocation(id) {
    const headers = await this.getHeaders();
    try {
      const response = await axios.delete(`${API_URL}/${id}`, {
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

export const locationService = new LocationService();
