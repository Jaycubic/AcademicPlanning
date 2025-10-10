import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = 'https://flamestudentcouncil.in:5050/api/users';
const EMPLOYEE_API_URL = 'https://flamestudentcouncil.in:5050/employee';

class UserService {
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

  getAuthHeaders() {
    const token = localStorage.getItem('token');
    console.log('Retrieved token from localStorage:', token);
    if (!token) {
      console.warn('No token found in localStorage');
    }
    return { Authorization: `Bearer ${token}` };
  }

  async getUsers() {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    console.log('Sending request with headers:', headers);
    try {
      const response = await axios.get(API_URL, { headers });
      return response.data;
    } catch (error) {
      console.error('Error fetching users:', error.response?.data || error.message);
      throw error;
    }
  }

  async getUserById(id) {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    console.log('Fetching user by ID with headers:', headers);
    try {
      const response = await axios.get(`${API_URL}/${id}`, { headers });
      return response.data;
    } catch (error) {
      console.error(`Error fetching user ${id}:`, error.response?.data || error.message);
      throw error;
    }
  }

  async createUser(userData) {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    console.log('Creating user with headers:', headers);
    try {
      const response = await axios.post(API_URL, userData, { headers });
      return response.data;
    } catch (error) {
      console.error('Error creating user:', error.response?.data || error.message);
      throw error;
    }
  }

  async updateUser(id, userData) {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    console.log('Updating user with headers:', headers);
    try {
      const response = await axios.put(`${API_URL}/${id}`, userData, { headers });
      return response.data;
    } catch (error) {
      console.error(`Error updating user ${id}:`, error.response?.data || error.message);
      throw error;
    }
  }

  async deleteUser(id) {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    console.log('Deleting user with headers:', headers);
    try {
      const response = await axios.delete(`${API_URL}/${id}`, { headers });
      return response.data;
    } catch (error) {
      console.error(`Error deleting user ${id}:`, error.response?.data || error.message);
      throw error;
    }
  }

  async getEmployeeByCode(code) {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    console.log('Fetching employee by code with headers:', headers);
    try {
      const response = await axios.get(`${EMPLOYEE_API_URL}?code=${encodeURIComponent(code)}`, { headers });
      return response.data;
    } catch (error) {
      console.error(`Error fetching employee with code ${code}:`, error.response?.data || error.message);
      throw error;
    }
  }

  async getRCUsernames() {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/rc-usernames`, { headers });
      return response.data;
    } catch (error) {
      console.error('Error fetching RC usernames:', error.response?.data || error.message);
      throw error;
    }
  }
}

export const userService = new UserService();