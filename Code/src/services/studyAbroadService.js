// src/services/studyAbroadService.js
import axios from "axios";

// Helper for local development
const API_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:3000/api";

const getAuthHeaders = () => {
  const token = localStorage.getItem("accessToken");
  return { Authorization: `Bearer ${token}` };
};

export const fetchStudyAbroadData = async (
  page = 1,
  limit = 10,
  filters = {},
  sortField = "id",
  sortDir = "DESC"
) => {
  try {
    const params = new URLSearchParams({
      page,
      limit,
      sortField,
      sortDir,
    });

    // Add filters
    Object.keys(filters).forEach((key) => {
      if (filters[key]) {
        params.append(key, Array.isArray(filters[key]) ? filters[key].join(",") : filters[key]);
      }
    });

    const response = await axios.get(`${API_URL}/study-abroad?${params.toString()}`, {
      headers: getAuthHeaders(),
    });

    return response.data;
  } catch (error) {
    console.error("Error fetching Study Abroad Data:", error);
    throw error;
  }
};

export const fetchUniqueStudyAbroadValues = async (column, search = "") => {
  try {
    const response = await axios.get(
      `${API_URL}/study-abroad/unique?column=${column}&search=${search}`,
      { headers: getAuthHeaders() }
    );
    return response.data;
  } catch (error) {
    console.error(`Error fetching unique values for ${column}:`, error);
    throw error;
  }
};

export const uploadStudyAbroadData = async (file) => {
  try {
    const formData = new FormData();
    formData.append("file", file);

    const response = await axios.post(`${API_URL}/study-abroad/upload`, formData, {
      headers: {
        ...getAuthHeaders(),
        "Content-Type": "multipart/form-data",
      },
    });
    return response.data;
  } catch (error) {
    console.error("Error uploading Study Abroad data:", error);
    throw error;
  }
};
