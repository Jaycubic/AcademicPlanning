// src/services/taskService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';
import { authService } from './authService'; // Import authService to ensure authentication
const API_URL = 'https://flameprogramoffice.in:5050/api/tasks';
class TaskService {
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
  // Helper to ensure authenticated before API calls
  async ensureAuthenticated() {
    if (!authService.isAuthenticated()) {
      throw new Error('User not authenticated. Please log in.');
    }
  }
  async searchAssignees(query) {
    await this.ensureAuthenticated();
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Searching assignees with headers:', headers);
    try {
      const response = await axios.get(`${API_URL}/search-assignees`, {
        params: { query },
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      console.error('Error searching assignees:', error.response?.data || error.message);
      this.handleError(error);
    }
  }
  async getAllTasks(page = 1, limit = 50, filters = {}, sortField = 'created_at', sortDir = 'DESC') {
    await this.ensureAuthenticated();
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Fetching tasks with headers:', headers);
    const params = { page, limit, ...filters };
    if (sortField) {
      params.sortField = sortField;
      params.sortDir = sortDir;
    }
    try {
      const response = await axios.get(API_URL, { params, headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error('Error fetching tasks:', error.response?.data || error.message);
      this.handleError(error);
    }
  }
  async createTask(taskData) {
    await this.ensureAuthenticated();
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Creating task with headers:', headers);
    try {
      const response = await axios.post(API_URL, taskData, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error('Error creating task:', error.response?.data || error.message);
      this.handleError(error);
    }
  }
  async getTaskById(id) {
    await this.ensureAuthenticated();
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Fetching task by ID with headers:', headers);
    try {
      const response = await axios.get(`${API_URL}/${id}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error(`Error fetching task ${id}:`, error.response?.data || error.message);
      this.handleError(error);
    }
  }
  async updateTask(id, updates) {
    await this.ensureAuthenticated();
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Updating task with headers:', headers);
    try {
      const response = await axios.put(`${API_URL}/${id}`, updates, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error(`Error updating task ${id}:`, error.response?.data || error.message);
      this.handleError(error);
    }
  }
  async updateTaskStatus(id, status) {
    await this.ensureAuthenticated();
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Updating task status with headers:', headers);
    try {
      const response = await axios.put(`${API_URL}/${id}/status`, { status }, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error(`Error updating task status ${id}:`, error.response?.data || error.message);
      this.handleError(error);
    }
  }
  async addComment(id, comment) {
    await this.ensureAuthenticated();
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Adding comment to task with headers:', headers);
    try {
      const response = await axios.post(`${API_URL}/${id}/comments`, { comment }, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error(`Error adding comment to task ${id}:`, error.response?.data || error.message);
      this.handleError(error);
    }
  }
  async deleteTask(id) {
    await this.ensureAuthenticated();
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Deleting task with headers:', headers);
    try {
      const response = await axios.delete(`${API_URL}/${id}`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error(`Error deleting task ${id}:`, error.response?.data || error.message);
      this.handleError(error);
    }
  }
  async getDashboard() {
    await this.ensureAuthenticated();
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Fetching dashboard with headers:', headers);
    try {
      const response = await axios.get(`${API_URL}/dashboard`, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error('Error fetching dashboard:', error.response?.data || error.message);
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
export const taskService = new TaskService();