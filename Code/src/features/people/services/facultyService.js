// src/services/facultyService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/faculty';

class FacultyService {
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

  async getFaculty(page = 1, limit = 100, filters = {}, sortField = '', sortDir = '') {
    const headers = await this._headers();
    const params = { page, limit, ...filters };
    if (sortField) {
      params.sortField = sortField;
      params.sortDir = sortDir;
    }
    try {
      const response = await axios.get(API_URL, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getUnique(column, search = '') {
    const headers = await this._headers();
    const searchParam = search ? `&search=${encodeURIComponent(search)}` : '';
    try {
      const response = await axios.get(`${API_URL}/unique?column=${column}${searchParam}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getAllSchools() {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${API_URL}/schools`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getAllDepartments() {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${API_URL}/departments`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getAllAreas() {
    const headers = await this._headers();
    try {
      const response = await axios.get(`${API_URL}/areas`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async createFaculty(facultyData) {
    const headers = await this._headers();
    try {
      const response = await axios.post(API_URL, facultyData, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateFaculty(id, facultyData) {
    const headers = await this._headers();
    try {
      const response = await axios.put(`${API_URL}/${id}`, facultyData, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async deleteFaculty(id) {
    const headers = await this._headers();
    try {
      const response = await axios.delete(`${API_URL}/${id}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async importFacultySheet() {
    const headers = await this._headers();
    try {
      const response = await axios.post(`${API_URL}/import`, {}, { headers, withCredentials: true });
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

export const facultyService = new FacultyService();
