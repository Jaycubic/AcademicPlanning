// services/ChatbotService.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = 'https://studenttracking.in:5173/api/chatbot';

class ChatbotService {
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

  async sendMessage(message, userId) {
    const headers = await this.getHeaders();
    try {
      const response = await axios.post(`${API_URL}/message`, { message, userId }, {
        headers,
        timeout: 90000,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      console.error('Error sending message to chatbot:', error.response?.data || error.message);
      throw error;
    }
  }

  async newSession(sessionId) {
    const headers = await this.getHeaders();
    try {
      const response = await axios.post(`${API_URL}/chat/new`, { session_id: sessionId }, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      console.error('Error creating new session:', error.response?.data || error.message);
      throw error;
    }
  }
}

export const chatbotService = new ChatbotService();
