// src/services/taskService.js (UPDATED - Added error handling for socket)
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';
import { io } from "socket.io-client";

const API_URL = 'https://flameprogramoffice.in:5050/api/tasks';

class TaskService {
  constructor() {
    this.socket = null;
  }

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

  connectSocket(onActivityUpdated, onActivityCreated, onActivityDeleted) {
    if (this.socket) {
      this.socket.disconnect();
    }
    // Try wss first, fallback to ws if SSL issues (dev only; prod use wss)
    this.socket = io("wss://flameprogramoffice.in:5050", { 
      transports: ['websocket', 'polling'],
      secure: true 
    });
    this.socket.on("connect", () => {
      console.log("Connected to Socket.IO server:", this.socket.id);
      this.socket.emit("join_activities");
    });
    this.socket.on("connect_error", (error) => {
      console.error("Socket connection error:", error);
      // Fallback to polling-only
      this.socket = io("https://flameprogramoffice.in:5050", { transports: ['polling'] });
    });
    if (onActivityUpdated) {
      this.socket.on("activity_updated", onActivityUpdated);
    }
    if (onActivityCreated) {
      this.socket.on("activity_created", onActivityCreated);
    }
    if (onActivityDeleted) {
      this.socket.on("activity_deleted", onActivityDeleted);
    }
  }

  disconnectSocket() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }

  async searchAssignees(query) {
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

  // NEW: For updating assignees (multi)
  async updateAssignees(id, assigneeIds) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };
    console.log('Updating assignees with headers:', headers);
    try {
      const response = await axios.put(`${API_URL}/${id}/assignees`, { assignee_ids: assigneeIds }, { headers, withCredentials: true });
      return response.data;
    } catch (error) {
      console.error(`Error updating assignees for task ${id}:`, error.response?.data || error.message);
      this.handleError(error);
    }
  }

  async updateTaskStatus(id, status) {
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