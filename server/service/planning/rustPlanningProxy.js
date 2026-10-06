// server/service/planning/rustPlanningProxy.js
'use strict';

/**
 * Axios wrapper forwarding requests from Node.js to the Rust planning microservice
 * running on 127.0.0.1:8078.
 *
 * Node.js remains the public-facing layer; the Rust service is internal-only
 * and authenticated via X-Internal-Key.
 */

const axios = require('axios');
require('dotenv').config();

if (!process.env.PLANNING_RUST_URL) {
  console.warn('[planning] PLANNING_RUST_URL not set, using http://127.0.0.1:8078');
}
const RUST_BASE = process.env.PLANNING_RUST_URL || 'http://127.0.0.1:8078';
const INTERNAL_KEY =
  process.env.PLANNING_RUST_INTERNAL_KEY ||
  process.env.INTERNAL_API_KEY ||
  process.env.RUST_PLANNING_INTERNAL_KEY ||
  '';

if (!INTERNAL_KEY) {
  console.warn(
    '[rustPlanningProxy] WARNING: PLANNING_RUST_INTERNAL_KEY / INTERNAL_API_KEY is not set — Rust calls may be rejected'
  );
}

const client = axios.create({
  baseURL: RUST_BASE,
  timeout: 120000,
  headers: {
    'Content-Type': 'application/json',
    'x-internal-key': INTERNAL_KEY,
  },
});

function handleError(err) {
  const msg = err.response?.data?.error || err.response?.data?.message || err.message;
  const status = err.response?.status || 502;
  const code = err.response?.data?.code || (err.response ? 'RUST_ERROR' : 'RUST_DOWN');
  const error = new Error(msg);
  error.status = status;
  error.code = code;
  error.rustError = err.response?.data || null;
  throw error;
}

/**
 * Pure sectioning calculation (no DB writes).
 * @param {Array<object>} items - [{ key, enrolled, cap, ratio_pct, strategy }]
 * @returns {Promise<{ items: Array<{ key: string, sizes: number[], count: number }> }>}
 */
async function plan(items) {
  try {
    const res = await client.post('/v1/sectioning/plan', { items });
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

/**
 * Transactional sectioning apply or preview.
 * @param {object} body - ApplyReq { cycle_id, mode, offering_ids?, batches?, dry_run?, user_id? }
 * @returns {Promise<object>} ApplyResp
 */
async function apply(body) {
  try {
    const res = await client.post('/v1/sectioning/apply', body);
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

/**
 * Cycle validation against rule catalogue (V001..V012).
 * @param {object} body - ValidateReq { cycle_id, department_id?, rules? }
 * @returns {Promise<object>} ValidateResp
 */
async function validate(body) {
  try {
    const res = await client.post('/v1/validate/cycle', body);
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

/**
 * Health check endpoint (public, unauthenticated).
 * @returns {Promise<{ status: string, db: boolean, service: string }>}
 */
async function health() {
  try {
    const res = await client.get('/health');
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

module.exports = {
  plan,
  apply,
  validate,
  health,
  handleError,
};
