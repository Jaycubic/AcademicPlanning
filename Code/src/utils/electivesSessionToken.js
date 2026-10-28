/**
 * localStorage fallback for the electives session token.
 *
 * Browsers that block third-party or same-site cookies (e.g. Safari ITP,
 * Brave, Firefox ETP strict) silently drop the HttpOnly session cookie.
 * This module stores the token returned by /auth/verify-code in
 * localStorage and attaches it as an Authorization: Bearer header on
 * every request when the cookie is unavailable.
 *
 * The HttpOnly cookie remains the primary session mechanism — this is
 * only a fallback.
 */

const STORAGE_KEY = 'electives_session_token'

/**
 * Persist the session token returned by verify-code.
 * @param {string} token
 */
export function saveSessionToken(token) {
  try {
    if (token) {
      localStorage.setItem(STORAGE_KEY, token)
    }
  } catch {
    // localStorage unavailable (private browsing, storage full, etc.)
  }
}

/**
 * Retrieve the saved session token, or null if none exists.
 * @returns {string | null}
 */
export function getSessionToken() {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

/**
 * Remove the stored session token (called on logout).
 */
export function clearSessionToken() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}

