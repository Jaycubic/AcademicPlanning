// Code\src\services\DashboardService.js
import axios from 'axios';

const API_URL = 'https://flameprogramoffice.in:5050/api'; // Adjust as needed

const DashboardService = {
  getTotalStudents: async () => {
    const response = await axios.get(`${API_URL}/total-students`);
    return response.data.total;
  },
  getGenderBatchCount: async () => {
    const response = await axios.get(`${API_URL}/gender-batch-count`);
    return response.data;
  },
  getRCFilledCount: async () => {
    const response = await axios.get(`${API_URL}/rc-filled-count`);
    return response.data.total;
  },
  getRCCount: async () => {
    const response = await axios.get(`${API_URL}/rc-count`);
    return response.data;
  },
  getCityWithHighest: async () => {
    const response = await axios.get(`${API_URL}/city-highest`);
    return response.data;
  },
  getCityCount: async () => {
    const response = await axios.get(`${API_URL}/city-count`);
    return response.data;
  },
  getInOutCount: async () => {
    const response = await axios.get(`${API_URL}/in-out-count`);
    return response.data;
  },
  getInOutBatchCount: async () => {
    const response = await axios.get(`${API_URL}/in-out-batch-count`);
    return response.data;
  },
  getMajorCount: async () => {
    const response = await axios.get(`${API_URL}/major-count`);
    return response.data.total;
  },
  getMinorCount: async () => {
    const response = await axios.get(`${API_URL}/minor-count`);
    return response.data.total;
  },
  getMajorDistribution: async () => {
    const response = await axios.get(`${API_URL}/major-distribution`);
    return response.data;
  },
  getMinorDistribution: async () => {
    const response = await axios.get(`${API_URL}/minor-distribution`);
    return response.data;
  },
  getTrendsData: async (type, batchPrefix) => {
    const response = await axios.get(`${API_URL}/trends`, {
      params: { type, batchPrefix }
    });
    return response.data;
  },
};

export default DashboardService;