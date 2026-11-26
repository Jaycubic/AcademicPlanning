// utils/sessionGuard.js
//
// One place that reacts to two server signals, for BOTH fetch() and axios callers:
//   401 {code: SESSION_REPLACED | SESSION_ENDED | SESSION_IP_CHANGED}
//        -> the account signed in somewhere else (single active session) or the session ended:
//           clear local auth state, remember a notice, send the user to /login.
//   503 {code: 'MAINTENANCE'}
//        -> tell the app (window event) so it can show the maintenance landing page.
import axios from 'axios'

export const SESSION_CODES = ['SESSION_REPLACED', 'SESSION_ENDED', 'SESSION_IP_CHANGED']
export const NOTICE_KEY = 'acp:sessionNotice'
export const MAINTENANCE_EVENT = 'acp:maintenance'

const AUTH_KEYS = ['expiresAt', 'user', 'token']

export function handleSessionSignal(status, body) {
  if (!body || typeof body !== 'object') return
  if (status === 401 && SESSION_CODES.includes(body.code)) {
    try {
      AUTH_KEYS.forEach((k) => localStorage.removeItem(k))
      sessionStorage.setItem(NOTICE_KEY, body.message || 'You were signed out. Please sign in again.')
    } catch (_) { /* storage unavailable */ }
    if (window.location.pathname !== '/login') window.location.assign('/login')
    return
  }
  if (status === 503 && body.code === 'MAINTENANCE') {
    window.dispatchEvent(new CustomEvent(MAINTENANCE_EVENT, { detail: body }))
  }
}

let installed = false
export function installSessionGuard() {
  if (installed || typeof window === 'undefined') return
  installed = true

  const nativeFetch = window.fetch.bind(window)
  window.fetch = async (...args) => {
    const res = await nativeFetch(...args)
    if (res.status === 401 || res.status === 503) {
      res.clone().json().then((b) => handleSessionSignal(res.status, b)).catch(() => {})
    }
    return res
  }

  axios.interceptors.response.use(
    (r) => r,
    (error) => {
      const r = error && error.response
      if (r) handleSessionSignal(r.status, r.data)
      return Promise.reject(error)
    },
  )
}

export function takeSessionNotice() {
  try {
    const n = sessionStorage.getItem(NOTICE_KEY)
    if (n) sessionStorage.removeItem(NOTICE_KEY)
    return n
  } catch (_) { return null }
}
