// src/services/visitingFacultyPaymentService.js
import axios from 'axios';

const API_URL = '/api/visiting-faculty-payment';

class VisitingFacultyPaymentService {
  _headers() {
    const headers = {};
    const token = localStorage.getItem('token');
    if (token && token !== 'undefined' && token !== 'null') {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  async getPayments(page = 1, limit = 100, filters = {}, sortField = '', sortDir = '') {
    const headers = this._headers();
    const params = { page, limit, ...filters };
    if (sortField) { params.sortField = sortField; params.sortDir = sortDir; }
    try {
      const response = await axios.get(API_URL, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getUnique(column, search = '') {
    const headers = this._headers();
    const searchParam = search ? `&search=${encodeURIComponent(search)}` : '';
    try {
      const response = await axios.get(`${API_URL}/unique?column=${column}${searchParam}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async importFromSheet() {
    const headers = this._headers();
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

export const visitingFacultyPaymentService = new VisitingFacultyPaymentService();
