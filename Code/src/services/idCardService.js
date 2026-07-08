import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

const API_URL = '/api/pdf';

class IdCardService {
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

  async generatePDF(studentIds) {
    const deviceId = await this.getDeviceId();
    const headers = { 'x-device-id': deviceId };

    // Ensure IDs are integers
    const parsedStudentIds = studentIds.map(id => parseInt(id, 10)).filter(id => !isNaN(id));
    if (parsedStudentIds.length === 0) {
      throw new Error('No valid student IDs provided');
    }

    try {
      const response = await axios.post(`${API_URL}/generate`, { studentIds: parsedStudentIds }, {
        headers,
        withCredentials: true
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async generateFourthYearPDF(studentIds) {
    const deviceId = await this.getDeviceId();
    const parsedStudentIds = studentIds.map(id => parseInt(id, 10)).filter(id => !isNaN(id));
    if (parsedStudentIds.length === 0) {
      throw new Error('No valid 4th Year student IDs provided');
    }
    try {
      const response = await axios.post(`${API_URL}/generate-fourth-year`, { studentIds: parsedStudentIds }, {
        headers: { 'x-device-id': deviceId },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  // ── Validity Date Update Methods ───────────────────────────────────────────
  async updateValidityByBatch(batch, validityDate) {
    const deviceId = await this.getDeviceId();
    try {
      const response = await axios.put(`${API_URL}/validity/batch`, { batch, validityDate }, {
        headers: { 'x-device-id': deviceId },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateValidityByStudent(studentId, validityDate) {
    const deviceId = await this.getDeviceId();
    try {
      const response = await axios.put(`${API_URL}/validity/student`, { studentId: Number(studentId), validityDate }, {
        headers: { 'x-device-id': deviceId },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateFourthYearValidityByBatch(batch, validityDate) {
    const deviceId = await this.getDeviceId();
    try {
      const response = await axios.put(`${API_URL}/validity/fourth-year/batch`, { batch, validityDate }, {
        headers: { 'x-device-id': deviceId },
        withCredentials: true,
      });
      return response.data;
    } catch (error) {
      this.handleError(error);
    }
  }

  async updateFourthYearValidityByStudent(studentId, validityDate) {
    const deviceId = await this.getDeviceId();
    try {
      const response = await axios.put(`${API_URL}/validity/fourth-year/student`, { studentId: Number(studentId), validityDate }, {
        headers: { 'x-device-id': deviceId },
        withCredentials: true,
      });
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
    throw new Error(error.response?.data?.message || 'Failed to generate PDF');
  }
}

const idCardService = new IdCardService();
export default idCardService;
