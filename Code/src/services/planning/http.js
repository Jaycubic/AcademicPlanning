// src/services/planning/http.js
import axios from 'axios';
import { load } from '@fingerprintjs/fingerprintjs';

// ---------------------------------------------------------------------------
// Device ID (copied from foundationCorePlanningService — not imported from it)
// ---------------------------------------------------------------------------
async function getDeviceId() {
  let deviceId = localStorage.getItem('deviceId');
  if (!deviceId) {
    const fp = await load();
    const result = await fp.get();
    deviceId = result.visitorId;
    localStorage.setItem('deviceId', deviceId);
  }
  return deviceId;
}

// ---------------------------------------------------------------------------
// Error class
// ---------------------------------------------------------------------------
export class PlanningApiError extends Error {
  constructor({ status, code, message, details, data } = {}) {
    super(message || 'Planning API error');
    this.name = 'PlanningApiError';
    this.status = status ?? 0;
    this.code = code ?? 'UNKNOWN';
    this.details = details ?? null;
    this.data = data ?? null;
  }
}

// ---------------------------------------------------------------------------
// Mock switch
// ---------------------------------------------------------------------------
function isMockMode() {
  return (
    import.meta.env.VITE_PLANNING_MOCK === 'true' ||
    (typeof location !== 'undefined' && location.search.includes('mock=1'))
  );
}

// ---------------------------------------------------------------------------
// Axios instance
// ---------------------------------------------------------------------------
const axiosInstance = axios.create({
  baseURL: '/api/planning',
  withCredentials: true,
});

// ---------------------------------------------------------------------------
// Core request helper
// ---------------------------------------------------------------------------
export async function api(method, url, { params, data, signal, headers } = {}) {
  const deviceId = await getDeviceId();

  try {
    const res = await axiosInstance.request({
      method,
      url,
      params,
      data,
      signal,
      headers: {
        'x-device-id': deviceId,
        ...headers,
      },
    });
    // The API returns { data, meta } envelopes; return res.data directly
    return res.data;
  } catch (err) {
    if (axios.isCancel(err)) throw err; // let AbortController errors propagate
    const status = err.response?.status ?? 0;
    const code =
      err.response?.data?.code ?? (status === 0 ? 'NETWORK' : 'UNKNOWN');
    throw new PlanningApiError({
      status,
      code,
      message: err.response?.data?.message ?? err.message,
      details: err.response?.data?.details ?? null,
      data: err.response?.data ?? null,
    });
  }
}

// ---------------------------------------------------------------------------
// Multipart upload helper (no JSON content-type)
// ---------------------------------------------------------------------------
export async function upload(url, formData) {
  const deviceId = await getDeviceId();
  try {
    const res = await axiosInstance.post(url, formData, {
      headers: {
        'x-device-id': deviceId,
        // axios will set multipart/form-data with boundary automatically
      },
    });
    return res.data;
  } catch (err) {
    const status = err.response?.status ?? 0;
    const code =
      err.response?.data?.code ?? (status === 0 ? 'NETWORK' : 'UNKNOWN');
    throw new PlanningApiError({
      status,
      code,
      message: err.response?.data?.message ?? err.message,
      details: err.response?.data?.details ?? null,
      data: err.response?.data ?? null,
    });
  }
}

export { isMockMode };
