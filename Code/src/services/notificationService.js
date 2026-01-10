import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = 'https://flameprogramoffice.in:5050/api/activity-tracker';

class NotificationService {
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

  async getNotifications() {
    const headers = await this.getHeaders();
    try {
      const response = await axios.get(API_URL, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to fetch notifications');
    }
  }

  async markNotificationAsRead(activityId) {
    const headers = await this.getHeaders();
    try {
      await axios.put(`${API_URL}/mark-read/${activityId}`, {}, {
        headers,
        withCredentials: true
      });
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to mark notification as read');
    }
  }

  async clearNotification(activityId) {
    const headers = await this.getHeaders();
    try {
      await axios.put(`${API_URL}/clear/${activityId}`, {}, {
        headers,
        withCredentials: true
      });
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to clear notification');
    }
  }

  async markAllAsRead(activityIds) {
    const headers = await this.getHeaders();
    try {
      await axios.put(`${API_URL}/mark-read`, { activityIds }, {
        headers,
        withCredentials: true
      });
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to mark all as read');
    }
  }

  async clearAll(activityIds) {
    const headers = await this.getHeaders();
    try {
      await axios.put(`${API_URL}/clear`, { activityIds }, {
        headers,
        withCredentials: true
      });
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to clear all notifications');
    }
  }
}

const notificationService = new NotificationService();
export default notificationService;
