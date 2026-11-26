import axios from 'axios'
import { load } from '@fingerprintjs/fingerprintjs'

async function getDeviceId() {
  let deviceId = localStorage.getItem('deviceId')
  if (!deviceId) {
    try {
      const fp = await load()
      const result = await fp.get()
      deviceId = result.visitorId
      localStorage.setItem('deviceId', deviceId)
    } catch {
      deviceId = 'unknown'
    }
  }
  return deviceId
}

const axiosInstance = axios.create({
  baseURL: '/api/program-change/v1',
  withCredentials: true,
})

async function api(method, url, { params, data, signal, headers } = {}) {
  const deviceId = await getDeviceId()
  const token = localStorage.getItem('token')
  const authHeaders =
    token && token !== 'undefined' && token !== 'null'
      ? { Authorization: `Bearer ${token}` }
      : {}

  const res = await axiosInstance.request({
    method,
    url,
    params,
    data,
    signal,
    headers: {
      'x-device-id': deviceId,
      ...authHeaders,
      ...headers,
    },
  })
  return res.data?.data
}

export const staffApi = {
  inbox: (scope = 'mine') => api('GET', '/staff/inbox', { params: { scope } }),
  getRequest: (id) => api('GET', `/staff/requests/${id}`),
  vote: (id, { decision, comment }) =>
    api('POST', `/staff/requests/${id}/vote`, { data: { decision, comment } }),
}

export const adminApi = {
  searchUsers: (q) => api('GET', '/admin/users', { params: { search: q } }),
  listPools: () => api('GET', '/admin/pools'),
  createPool: (b) => api('POST', '/admin/pools', { data: b }),
  updatePool: (id, b) => api('PUT', `/admin/pools/${id}`, { data: b }),
  listPolicies: () => api('GET', '/admin/policies'),
  createPolicy: (b) => api('POST', '/admin/policies', { data: b }),
  updatePolicy: (id, b) => api('PUT', `/admin/policies/${id}`, { data: b }),
  listWindows: () => api('GET', '/admin/windows'),
  createWindow: (b) => api('POST', '/admin/windows', { data: b }),
  updateWindow: (id, b) => api('PUT', `/admin/windows/${id}`, { data: b }),
  listRequests: (params) => api('GET', '/admin/requests', { params }),
  getRequest: (id) => api('GET', `/admin/requests/${id}`),
  markApplied: (id, note) =>
    api('POST', `/admin/requests/${id}/mark-applied`, { data: { note } }),
}
