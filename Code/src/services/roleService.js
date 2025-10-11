import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';
import { userService } from './userService';

const API_URL = 'https://flamestudentcouncil.in:5050/api/roles';

class RoleService {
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
    if (!token) {
      console.warn('No token found in localStorage. Authentication may fail.');
    }
    return { Authorization: `Bearer ${token || ''}` };
  }

  async getRoles() {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    try {
      const response = await axios.get(API_URL, { headers });
      // Fetch users to calculate userCount
      const users = await userService.getUsers();
      const rolesWithCounts = response.data.map((role) => ({
        ...role,
        permissions: Array.isArray(role.permissions) ? role.permissions : [], // Ensure permissions is an array
        userCount: users.filter((user) => user.roleId === role.id).length,
      }));
      return rolesWithCounts;
    } catch (error) {
      this.handleError(error);
    }
  }

  async getRoleById(id) {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    try {
      const response = await axios.get(`${API_URL}/${id}`, { headers });
      const role = response.data;
      role.permissions = Array.isArray(role.permissions) ? role.permissions : []; // Ensure permissions is an array
      return role;
    } catch (error) {
      this.handleError(error);
    }
  }

  async createRole(roleData) {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    try {
      const response = await axios.post(API_URL, roleData, { headers });
      const role = response.data;
      role.permissions = Array.isArray(role.permissions) ? role.permissions : []; // Ensure permissions is an array
      return role;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateRole(id, roleData) {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    try {
      const response = await axios.put(`${API_URL}/${id}`, roleData, { headers });
      const role = response.data;
      role.permissions = Array.isArray(role.permissions) ? role.permissions : []; // Ensure permissions is an array
      return role;
    } catch (error) {
      this.handleError(error);
    }
  }

  async deleteRole(id) {
    const deviceId = await this.getDeviceId();
    const headers = { ...this.getAuthHeaders(), 'x-device-id': deviceId };
    try {
      const response = await axios.delete(`${API_URL}/${id}`, { headers });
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

export const roleService = new RoleService();