import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = 'https://flameprogramoffice.in:5050/api/users';
const EMPLOYEE_API_URL = 'https://flameprogramoffice.in:5050/employee';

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

  async getUsers() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Sending request with headers:', headers);
    try {
      const response = await axios.get(API_URL, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error('Error fetching users:', error.response?.data || error.message);
      throw error;
    }
  }

  async getUserById(id) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Fetching user by ID with headers:', headers);
    try {
      const response = await axios.get(`${API_URL}/${id}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error(`Error fetching user ${id}:`, error.response?.data || error.message);
      throw error;
    }
  }

  async createUser(userData) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Creating user with headers:', headers);
    try {
      const response = await axios.post(API_URL, userData, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error('Error creating user:', error.response?.data || error.message);
      throw error;
    }
  }

  async updateUser(id, userData) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Updating user with headers:', headers);
    try {
      const response = await axios.put(`${API_URL}/${id}`, userData, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error(`Error updating user ${id}:`, error.response?.data || error.message);
      throw error;
    }
  }

  async updateMyPassword(currentPassword, newPassword) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      // NOTE: Ensure the route in backend is '/update-password' relative to API_URL or user route base
      // API_URL is '.../api/users', so this becomes '.../api/users/update-password'
      const response = await axios.put(`${API_URL}/update-password`, { currentPassword, newPassword }, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error('Error updating password:', error.response?.data || error.message);
      throw error;
    }
  }

  async deleteUser(id) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Deleting user with headers:', headers);
    try {
      const response = await axios.delete(`${API_URL}/${id}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error(`Error deleting user ${id}:`, error.response?.data || error.message);
      throw error;
    }
  }

  async getEmployeeByCode(code) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Fetching employee by code with headers:', headers);
    try {
      const response = await axios.get(`${EMPLOYEE_API_URL}?code=${encodeURIComponent(code)}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error(`Error fetching employee with code ${code}:`, error.response?.data || error.message);
      throw error;
    }
  }

  async getRCUsernames() {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/rc-usernames`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error('Error fetching RC usernames:', error.response?.data || error.message);
      throw error;
    }
  }
}

export const userService = new UserService();