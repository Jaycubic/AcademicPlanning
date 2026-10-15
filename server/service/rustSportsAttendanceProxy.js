// server/service/rustSportsAttendanceProxy.js
// Thin axios wrapper that forwards requests from Node.js to the Rust
// sports attendance microservice running on 127.0.0.1:8088.
//
// Driver Control:
// Controlled STRICTLY by the environment variable:
//   DISABLE_NODE_SPORTS_ATTENDANCE_CRON
//
// When DISABLE_NODE_SPORTS_ATTENDANCE_CRON=true:
//   - Driver: RUST microservice
//   - Node cron is dormant
//   - Proxy is ACTIVE and forwards rebuilds to the Rust microservice
//
// When DISABLE_NODE_SPORTS_ATTENDANCE_CRON=false (or unset):
//   - Driver: NODE attendance builder
//   - Node cron is ACTIVE
//   - Proxy is SHUT DOWN / DORMANT: no HTTP connections or overhead, saving server resources

const axios = require('axios');
require('dotenv').config();

/**
 * Checks whether the Rust sports attendance engine is currently the driver.
 * Returns true ONLY if DISABLE_NODE_SPORTS_ATTENDANCE_CRON is explicitly 'true'.
 */
function isRustAttendanceEnabled() {
  return String(process.env.DISABLE_NODE_SPORTS_ATTENDANCE_CRON).trim().toLowerCase() === 'true';
}

/**
 * Returns the currently active attendance engine driver name ('rust' or 'node').
 */
function getActiveDriver() {
  return isRustAttendanceEnabled() ? 'rust' : 'node';
}

let clientInstance = null;

function getClient() {
  if (!isRustAttendanceEnabled()) {
    return null;
  }

  if (clientInstance) {
    return clientInstance;
  }

  const RUST_BASE = process.env.RUST_SPORTS_ATTENDANCE_URL || 'http://127.0.0.1:8088/api/sports';
  const INTERNAL_KEY = process.env.RUST_SPORTS_INTERNAL_KEY || process.env.RUST_INTERNAL_KEY || '';

  if (!INTERNAL_KEY) {
    console.warn('[rustSportsAttendanceProxy] WARNING: RUST_SPORTS_INTERNAL_KEY / RUST_INTERNAL_KEY is not set — Rust calls may be rejected');
  }

  clientInstance = axios.create({
    baseURL: RUST_BASE,
    timeout: 60000,
    headers: {
      'Content-Type': 'application/json',
      'x-internal-key': INTERNAL_KEY,
    },
  });

  return clientInstance;
}

function handleError(err) {
  const msg = err.response?.data?.error || err.response?.data?.message || err.message;
  const status = err.response?.status || 502;
  const error = new Error(msg);
  error.status = status;
  error.rustError = err.response?.data;
  throw error;
}

/**
 * Returns status of the Rust microservice if enabled.
 * If shut down (DISABLE_NODE_SPORTS_ATTENDANCE_CRON is false), returns dormant info without network calls.
 */
async function getStatus() {
  if (!isRustAttendanceEnabled()) {
    return {
      enabled: false,
      driver: 'node',
      message: 'Rust sports attendance proxy is SHUT DOWN to save resources (DISABLE_NODE_SPORTS_ATTENDANCE_CRON is false). Node attendance builder is active.',
    };
  }

  const client = getClient();
  try {
    const res = await client.get('/status');
    return {
      enabled: true,
      driver: 'rust',
      ...res.data,
    };
  } catch (err) {
    handleError(err);
  }
}

/**
 * Triggers attendance rebuild in the Rust microservice (for single student or entire cycle).
 * If shut down (DISABLE_NODE_SPORTS_ATTENDANCE_CRON is false), returns dormant status immediately without network calls.
 */
async function triggerRebuild(stuNum = null) {
  if (!isRustAttendanceEnabled()) {
    return {
      success: false,
      enabled: false,
      driver: 'node',
      message: 'Rust sports attendance proxy is SHUT DOWN to save resources (DISABLE_NODE_SPORTS_ATTENDANCE_CRON is false). Rebuild handled by Node builder.',
    };
  }

  const client = getClient();
  try {
    const payload = stuNum ? { stu_num: String(stuNum).trim() } : {};
    const res = await client.post('/trigger', payload);
    return {
      enabled: true,
      driver: 'rust',
      ...res.data,
    };
  } catch (err) {
    handleError(err);
  }
}

module.exports = {
  isRustAttendanceEnabled,
  getActiveDriver,
  getStatus,
  triggerRebuild,
};
