// Code\src\services\DashboardService.js
import axios from 'axios';

const API_URL = '/api'; // Adjust as needed

const DashboardService = {
  getTotalStudents: async () => {
    const response = await axios.get(`${API_URL}/total-students`);
    return response.data.total;
  },
  getGenderBatchCount: async () => {
    const response = await axios.get(`${API_URL}/gender-batch-count`);
    return response.data;
  },
  getInOutCount: async () => {
    const response = await axios.get(`${API_URL}/in-out-count`);
    return response.data;
  },
  getInOutBatchCount: async () => {
    const response = await axios.get(`${API_URL}/dashboard/in-out-batch-count`);
    return response.data;
  },
  getMajorCount: async () => {
    const response = await axios.get(`${API_URL}/dashboard/major-count`);
    return response.data.total;
  },
  getMinorCount: async () => {
    const response = await axios.get(`${API_URL}/dashboard/minor-count`);
    return response.data.total;
  },
  getMajorDistribution: async () => {
    const response = await axios.get(`${API_URL}/dashboard/major-distribution`);
    return response.data;
  },
  getMinorDistribution: async () => {
    const response = await axios.get(`${API_URL}/dashboard/minor-distribution`);
    return response.data;
  },
  getTrendsData: async (type, batchPrefix) => {
    const response = await axios.get(`${API_URL}/dashboard/trends`, {
      params: { type, batchPrefix }
    });
    return response.data;
  },
  getTotalCreditedToBank: async () => {
    const response = await axios.get(`${API_URL}/visiting-faculty-payment/total-credited`, { withCredentials: true });
    return response.data.total_credited || 0;
  },
};

export default DashboardService;
