import axios from 'axios'
import { getSessionToken } from './electivesSessionToken'

export const PC_API = '/api/program-change/v1'
export const ELECTIVES_AUTH_API = '/api/electives-portal/v1'

export function studentConfig(extra = {}) {
  const token = getSessionToken()
  return {
    ...extra,
    headers: { ...(extra.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  }
}

export function messageFromError(error) {
  return error?.response?.data?.error?.message || error?.message || 'The request could not be completed. Please try again.'
}

export const studentApi = {
  me: () => axios.get(`${PC_API}/student/me`, studentConfig()).then((r) => r.data.data),
  options: () => axios.get(`${PC_API}/student/options`, studentConfig()).then((r) => r.data.data),
  preview: (body) => axios.post(`${PC_API}/student/preview`, body, studentConfig()).then((r) => r.data.data),
  create: (body) => axios.post(`${PC_API}/student/requests`, body, studentConfig()).then((r) => r.data.data),
  list: () => axios.get(`${PC_API}/student/requests`, studentConfig()).then((r) => r.data.data),
  get: (id) => axios.get(`${PC_API}/student/requests/${id}`, studentConfig()).then((r) => r.data.data),
  withdraw: (id) => axios.post(`${PC_API}/student/requests/${id}/withdraw`, {}, studentConfig()).then((r) => r.data.data),
}
