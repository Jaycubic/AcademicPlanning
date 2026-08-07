// server/service/rustPhotoProxy.js
// Thin axios wrapper that forwards requests from Node.js to the Rust
// photo microservice running on 127.0.0.1:8086.
//
// Node.js remains the public-facing layer — the Rust service is
// internal-only and authenticated via X-Internal-Key.

const axios = require('axios');
require('dotenv').config();

const RUST_BASE = process.env.RUST_PHOTO_URL || 'http://127.0.0.1:8086/api/photo';
const INTERNAL_KEY = process.env.RUST_INTERNAL_KEY || '';

if (!INTERNAL_KEY) {
  console.warn('[rustPhotoProxy] WARNING: RUST_INTERNAL_KEY is not set — Rust calls will be rejected');
}

// Base axios instance — shared connection pool
const client = axios.create({
  baseURL: RUST_BASE,
  timeout: 30_000,
  headers: {
    'Content-Type': 'application/json',
    'x-internal-key': INTERNAL_KEY,
  },
});

// Upload client — longer timeout, handles multipart
const uploadClient = axios.create({
  baseURL: RUST_BASE,
  timeout: 120_000,     // 120s for large uploads
  maxContentLength: 30 * 1024 * 1024,  // 30MB
  maxBodyLength: 30 * 1024 * 1024,
  headers: {
    'x-internal-key': INTERNAL_KEY,
  },
});

// ─── Helper: forward error clearly ───────────────────────────────────────────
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

// ─── Public proxy functions ───────────────────────────────────────────────────

/** POST /api/photo/validate — validate student ID and get portal token */
async function validateStudent(studentId, clientIp) {
  try {
    const res = await client.post('/validate', {
      student_id: Number(studentId),
    }, {
      headers: {
        'x-forwarded-for': clientIp, // Pass real IP to Rust for rate limiting
      },
    });
    return res.data;
  } catch (err) { handleError(err); }
}

/** POST /api/photo/upload — forward multipart form data to Rust */
async function uploadPhoto(formData, portalToken, clientIp) {
  try {
    const res = await uploadClient.post('/upload', formData, {
      headers: {
        ...formData.getHeaders(),
        'authorization': `Bearer ${portalToken}`,
        'x-forwarded-for': clientIp,
      },
    });
    return res.data;
  } catch (err) { handleError(err); }
}

/** POST /api/photo/logout — terminate session on Rust */
async function logoutStudent(portalToken, clientIp) {
  try {
    const res = await client.post('/logout', {}, {
      headers: {
        'authorization': `Bearer ${portalToken}`,
        'x-forwarded-for': clientIp,
      },
    });
    return res.data;
  } catch (err) { handleError(err); }
}

/** GET /api/photo/download — download existing photo securely */
async function downloadPhoto(portalToken, clientIp) {
  try {
    const res = await client.get('/download', {
      responseType: 'arraybuffer',
      headers: {
        'authorization': `Bearer ${portalToken}`,
        'x-forwarded-for': clientIp,
      },
    });
    return res;
  } catch (err) { handleError(err); }
}

/** GET /health — check Rust photo service is alive */
async function healthCheck() {
  try {
    const res = await axios.get(`${RUST_BASE.replace('/api/photo', '')}/health`, { timeout: 5000 });
    return res.data;
  } catch (err) {
    return { status: 'down', error: err.message };
  }
}

module.exports = {
  validateStudent,
  uploadPhoto,
  logoutStudent,
  downloadPhoto,
  healthCheck,
};
