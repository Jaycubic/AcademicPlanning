// server/service/rustCommProxy.js
// Thin axios wrapper that forwards requests from Node.js to the Rust
// microservice running on 127.0.0.1:8085.
//
// Node.js remains the public-facing layer — the Rust service is
// internal-only and authenticated via X-Internal-Key.

const axios = require('axios');
require('dotenv').config();

const RUST_BASE = process.env.RUST_COMM_URL || 'http://127.0.0.1:8085/api/comm';
const INTERNAL_KEY = process.env.RUST_INTERNAL_KEY || '';

if (!INTERNAL_KEY) {
  console.warn('[rustCommProxy] WARNING: RUST_INTERNAL_KEY is not set — Rust calls will be rejected');
}

// Base axios instance — shared connection pool
const client = axios.create({
  baseURL: RUST_BASE,
  timeout: 30_000,           // 30 s for SMTP operations
  headers: {
    'Content-Type':   'application/json',
    'x-internal-key': INTERNAL_KEY,
  },
});

// ─── Helper: forward error clearly ───────────────────────────────────────────
function handleError(err) {
  const msg = err.response?.data?.error || err.response?.data?.message || err.message;
  const status = err.response?.status || 502;
  const error = new Error(msg);
  error.status = status;
  error.rustError = err.response?.data;
  throw error;
}

// ─── Public proxy functions ───────────────────────────────────────────────────

/** GET /api/comm/message-types */
async function getMessageTypes() {
  try {
    const res = await client.get('/message-types');
    return res.data;
  } catch (err) { handleError(err); }
}

/** GET /api/comm/email-configs */
async function getEmailConfigs() {
  try {
    const res = await client.get('/email-configs');
    return res.data;
  } catch (err) { handleError(err); }
}

/** POST /api/comm/email-configs */
async function createEmailConfig(data) {
  try {
    const res = await client.post('/email-configs', data);
    return res.data;
  } catch (err) { handleError(err); }
}

/** PUT /api/comm/email-configs/:id */
async function updateEmailConfig(id, data) {
  try {
    const res = await client.put(`/email-configs/${id}`, data);
    return res.data;
  } catch (err) { handleError(err); }
}

/** PUT /api/comm/email-configs/:id/set-default */
async function setDefaultConfig(id) {
  try {
    const res = await client.put(`/email-configs/${id}/set-default`);
    return res.data;
  } catch (err) { handleError(err); }
}

/** DELETE /api/comm/email-configs/:id */
async function deleteEmailConfig(id) {
  try {
    const res = await client.delete(`/email-configs/${id}`);
    return res.data;
  } catch (err) { handleError(err); }
}

/** POST /api/comm/email-configs/:id/test */
async function testEmailConfig(id) {
  try {
    const res = await client.post(`/email-configs/${id}/test`);
    return res.data;
  } catch (err) { handleError(err); }
}

/** POST /api/comm/send */
async function sendEmail(payload) {
  try {
    const res = await client.post('/send', payload);
    return res.data;
  } catch (err) { handleError(err); }
}

/** GET /api/comm/history/:studentId */
async function getStudentHistory(studentId) {
  try {
    const res = await client.get(`/history/${studentId}`);
    return res.data;
  } catch (err) { handleError(err); }
}

/** GET /health — check Rust is alive */
async function healthCheck() {
  try {
    const res = await axios.get(`${RUST_BASE.replace('/api/comm', '')}/health`, { timeout: 5000 });
    return res.data;
  } catch (err) {
    return { status: 'down', error: err.message };
  }
}

module.exports = {
  getMessageTypes,
  getEmailConfigs,
  createEmailConfig,
  updateEmailConfig,
  setDefaultConfig,
  deleteEmailConfig,
  testEmailConfig,
  sendEmail,
  getStudentHistory,
  healthCheck,
};
