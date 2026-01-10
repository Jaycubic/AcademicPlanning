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
    return [];
  }

  async markNotificationAsRead(activityId) {
    return { message: 'Feature disabled' };
  }

  async clearNotification(activityId) {
    return { message: 'Feature disabled' };
  }

  async markAllAsRead(activityIds) {
    return { message: 'Feature disabled' };
  }

  async clearAll(activityIds) {
    return { message: 'Feature disabled' };
  }
}

const notificationService = new NotificationService();
export default notificationService;
