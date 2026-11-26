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
  constructor({ status, code, message, details, data, url, method } = {}) {
    super(message || 'Planning API error');
    this.name = 'PlanningApiError';
    this.status = status ?? 0;
    this.code = code ?? 'UNKNOWN';
    this.details = details ?? null;
    this.data = data ?? null;
    this.url = url ?? null;
    this.method = method ?? null;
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
// Plain axios instance for code that builds its own '/api/planning/...' URLs: same response shape as
// axios, but every request carries the device id the API's fingerprint check requires.
// ---------------------------------------------------------------------------
export const deviceAxios = axios.create({ withCredentials: true });
deviceAxios.interceptors.request.use(async (config) => {
  const deviceId = await getDeviceId();
  config.headers = config.headers || {};
  if (typeof config.headers.set === 'function') config.headers.set('x-device-id', deviceId);
  else config.headers['x-device-id'] = deviceId;
  return config;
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
    const serverBody = err.response?.data;
    const status = err.response?.status ?? 0;
    const hasCode = !!serverBody?.code;
    const code = hasCode
      ? serverBody.code
      : (status === 404 ? 'ROUTE_NOT_FOUND' : (status === 0 ? 'NETWORK' : 'UNKNOWN'));
    const message = (status === 404 && !hasCode)
      ? `The server has no endpoint ${method} ${url}. This is a bug — please report it.`
      : (serverBody?.message ?? serverBody?.error ?? err.message);

    throw new PlanningApiError({
      status,
      code,
      message,
      details: serverBody?.details ?? null,
      data: serverBody ?? null,
      url,
      method,
    });
  }
}

export async function downloadBinary(url, { params, signal, headers } = {}) {
  const deviceId = await getDeviceId();
  try {
    const res = await axiosInstance.get(url, {
      params,
      signal,
      responseType: 'blob',
      headers: {
        'x-device-id': deviceId,
        ...headers,
      },
    });

    if (res.data?.type?.includes('application/json')) {
      const body = JSON.parse(await res.data.text());
      throw new PlanningApiError({
        status: res.status,
        code: body.code || 'DOWNLOAD_ERROR',
        message: body.message || 'Download failed',
        data: body,
        url,
        method: 'GET',
      });
    }

    return res;
  } catch (err) {
    if (axios.isCancel(err)) throw err;
    if (err instanceof PlanningApiError) throw err;
    const blob = err.response?.data;
    let body;
    if (blob instanceof Blob) {
      const text = await blob.text();
      try {
        body = JSON.parse(text);
      } catch {
        body = { message: text || err.message };
      }
    }
    throw new PlanningApiError({
      status: err.response?.status ?? 0,
      code: body?.code || (err.response?.status === 401 ? 'UNAUTHORIZED' : 'DOWNLOAD_ERROR'),
      message: body?.message || err.message,
      data: body || null,
      url,
      method: 'GET',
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
    const serverBody = err.response?.data;
    const status = err.response?.status ?? 0;
    const hasCode = !!serverBody?.code;
    const code = hasCode
      ? serverBody.code
      : (status === 404 ? 'ROUTE_NOT_FOUND' : (status === 0 ? 'NETWORK' : 'UNKNOWN'));
    const message = (status === 404 && !hasCode)
      ? `The server has no endpoint POST ${url}. This is a bug — please report it.`
      : (serverBody?.message ?? serverBody?.error ?? err.message);

    throw new PlanningApiError({
      status,
      code,
      message,
      details: serverBody?.details ?? null,
      data: serverBody ?? null,
      url,
      method: 'POST',
    });
  }
}

export { isMockMode };
