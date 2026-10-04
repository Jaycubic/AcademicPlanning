// server/service/rustMasterClassProxy.js
// Thin axios wrapper that forwards requests from Node.js to the Rust
// masterclass microservice running on 127.0.0.1:8087.
//
// Node.js remains the public-facing layer — the Rust service is
// internal-only and authenticated via X-Internal-Key.

const axios = require('axios');
require('dotenv').config();

const RUST_BASE = process.env.RUST_MASTERCLASS_URL || 'http://127.0.0.1:8087/api/masterclass';
const INTERNAL_KEY = process.env.RUST_MASTERCLASS_INTERNAL_KEY || process.env.RUST_INTERNAL_KEY || '';

if (!INTERNAL_KEY) {
  console.warn('[rustMasterClassProxy] WARNING: RUST_MASTERCLASS_INTERNAL_KEY / RUST_INTERNAL_KEY is not set — Rust calls may be rejected');
}

// Base axios instance — shared connection pool
const client = axios.create({
  baseURL: RUST_BASE,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
    'x-internal-key': INTERNAL_KEY,
  },
});

// Helper: forward error clearly
function handleError(err) {
  const msg = err.response?.data?.error || err.response?.data?.message || err.message;
  const status = err.response?.status || 502;
  const code = err.response?.data?.code || null;
  const error = new Error(msg);
  error.status = status;
  error.code = code;
  error.rustError = err.response?.data;
  throw error;
}

/** GET /api/masterclass/status — check registration window, emergency override, and current fee */
async function getStatus() {
  try {
    const res = await client.get('/status');
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

/** POST /api/masterclass/lookup — student ID lookup, eligible courses, open events */
async function lookupStudent(stuNum, clientIp) {
  try {
    const res = await client.post('/lookup', {
      stu_num: String(stuNum).trim(),
    }, {
      headers: {
        'x-forwarded-for': clientIp,
      },
    });
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

/** GET /api/masterclass/active-qr — randomly selected active QR code */
async function getActiveQr() {
  try {
    const res = await client.get('/active-qr');
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

/** POST /api/masterclass/register — register student for one event */
async function registerStudent(registrationData, clientIp) {
  try {
    const res = await client.post('/register', registrationData, {
      headers: {
        'x-forwarded-for': clientIp,
      },
    });
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

/** POST /api/masterclass/upload-screenshot — forward multipart to Rust */
async function uploadScreenshot(formData, clientIp) {
  try {
    const res = await client.post('/upload-screenshot', formData, {
      headers: {
        ...formData.getHeaders(),
        'x-forwarded-for': clientIp,
      },
      maxBodyLength: 25 * 1024 * 1024,
      maxContentLength: 25 * 1024 * 1024,
    });
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

/** GET /health — check Rust masterclass service is alive */
async function healthCheck() {
  try {
    const rootUrl = RUST_BASE.replace('/api/masterclass', '');
    const res = await axios.get(`${rootUrl}/health`, { timeout: 5000 });
    return res.data;
  } catch (err) {
    return { status: 'down', error: err.message };
  }
}

module.exports = {
  getStatus,
  lookupStudent,
  getActiveQr,
  registerStudent,
  uploadScreenshot,
  healthCheck,
};
