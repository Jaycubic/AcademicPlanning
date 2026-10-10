// server/service/planning/rustPlanningProxy.js
'use strict';

/**
 * Axios wrapper forwarding requests from Node.js to the Rust planning microservice
 * running on 127.0.0.1:8078.
 *
 * Architecture Rule (§2 Rule 7, §16):
 * - Rust is a stateless compute engine. It receives inputs explicitly and returns a calculation result.
 * - Rust does NOT query or mutate the AcademicPlanning database.
 * - Node owns the database transaction.
 * - No DB mutation `apply` endpoint is exposed.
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

client.interceptors.request.use(
  (req) => {
    req._startTime = Date.now();
    console.log(`[rustPlanningProxy] -> ${req.method?.toUpperCase()} ${RUST_BASE}${req.url} (internal-key: ${INTERNAL_KEY ? 'SET' : 'MISSING'})`);
    return req;
  },
  (err) => {
    console.error('[rustPlanningProxy] Request setup error:', err.message);
    return Promise.reject(err);
  }
);

client.interceptors.response.use(
  (res) => {
    const duration = res.config?._startTime ? Date.now() - res.config._startTime : 0;
    console.log(`[rustPlanningProxy] <- ${res.config?.method?.toUpperCase()} ${res.config?.url} ${res.status} OK (${duration}ms)`);
    return res;
  },
  (err) => {
    const duration = err.config?._startTime ? Date.now() - err.config._startTime : 0;
    const status = err.response ? err.response.status : 'NO_RESPONSE (CONN_REFUSED/TIMEOUT)';
    console.error(
      `[rustPlanningProxy] <- FAILED ${err.config?.method?.toUpperCase()} ${err.config?.url} Status=${status} (${duration}ms):`,
      err.response?.data || err.message
    );
    return Promise.reject(err);
  }
);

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
 * Stateless sectioning calculation via Rust (no DB reads or writes).
 * Uses the new stateless contract DTOs from Phase 3.
 * @param {object} payload - SectioningPlanRequest with version, defaults, letter_sets, offerings
 * @param {object} [options={}] - Axios request options override
 * @returns {Promise<object>} SectioningPlanResponse
 */
async function computeSectionPlanStateless(payload, options = {}) {
  const { timeoutMs = 30000 } = options;
  const offeringCount = payload?.offerings?.length || 0;
  console.log(`[rustPlanningProxy.computeSectionPlanStateless] Sending ${offeringCount} offerings to Rust (timeout: ${timeoutMs}ms)...`);
  try {
    const res = await client.post('/v1/sectioning/plan', payload, {
      ...options,
      timeout: timeoutMs,
    });
    
    // Validate response shape
    assertSectioningPlanResponse(res.data);
    
    const resultCount = res.data?.offerings?.length || 0;
    console.log(`[rustPlanningProxy.computeSectionPlanStateless] Received ${resultCount} offerings back from Rust successfully.`);
    return res.data;
  } catch (err) {
    console.error(`[rustPlanningProxy.computeSectionPlanStateless] Call failed:`, err.code || err.name, err.message);
    if (err.response?.status === 400) {
      const error = new Error(err.response?.data?.error || 'Rust returned invalid request');
      error.status = 422;
      error.code = 'PLANNING_ENGINE_INVALID_RESPONSE';
      error.rustError = err.response?.data || null;
      throw error;
    }
    if (!err.response) {
      // Network failure
      const error = new Error(`Rust planning service unavailable at ${RUST_BASE}: ${err.message}`);
      error.status = 503;
      error.code = 'PLANNING_ENGINE_UNAVAILABLE';
      throw error;
    }
    handleError(err);
  }
}

/**
 * Asserts that the Rust response matches the expected SectioningPlanResponse shape.
 * @param {object} value - Response data to validate
 * @throws {Error} If validation fails
 */
function assertSectioningPlanResponse(value) {
  if (!value || typeof value !== 'object') {
    throw new Error('Invalid response: not an object');
  }
  
  if (value.version !== '1') {
    throw new Error(`Invalid response version: ${value.version}`);
  }
  
  if (!Array.isArray(value.offerings)) {
    throw new Error('Invalid response: offerings array required');
  }
  
  // Check for duplicate output keys
  const keys = new Set();
  for (const offering of value.offerings) {
    if (!offering.key) {
      throw new Error('Invalid response: offering missing key');
    }
    if (keys.has(offering.key)) {
      throw new Error(`Invalid response: duplicate offering key ${offering.key}`);
    }
    keys.add(offering.key);
    
    if (!Array.isArray(offering.sections)) {
      throw new Error(`Invalid response: offering ${offering.key} missing sections array`);
    }
    
    // Check sections
    for (const section of offering.sections) {
      if (section.capacity < 0) {
        throw new Error(`Invalid response: negative capacity in ${offering.key}`);
      }
      if (section.enrolled < 0) {
        throw new Error(`Invalid response: negative enrolled in ${offering.key}`);
      }
    }
  }
}

/**
 * Stateless sectioning calculation via Rust (no DB reads or writes).
 * Uses legacy DTOs for backward compatibility.
 * @param {object|Array} payload - { items: [...] } or Array of items
 * @param {object} [options={}] - Axios request options override
 * @returns {Promise<{ items: Array<{ key: string, sizes: number[], count: number }> }>}
 */
async function computeSectionPlan(payload, options = {}) {
  const rawItems = Array.isArray(payload) ? payload : (payload?.items || [payload]);

  // If payload already has version and offerings, forward directly
  if (payload && payload.version && payload.offerings) {
    try {
      const res = await client.post('/v1/sectioning/plan', payload, options);
      return res.data;
    } catch (err) {
      handleError(err);
    }
  }

  try {
    const requestPayload = {
      version: '1.0',
      defaults: {
        strategy: rawItems[0]?.strategy || 'FILL_THEN_REBALANCE',
        min_tail_ratio: (rawItems[0]?.ratio_pct || 75) / 100,
      },
      letter_sets: [],
      offerings: rawItems.map((item, idx) => ({
        offering_id: Number(item.key) || (idx + 1),
        course_code: item.course_code || `OFF_${item.key || idx}`,
        batch: item.batch || 'DEFAULT',
        semester: item.semester || 'DEFAULT',
        credits: item.credits || 3,
        demand: item.enrolled ?? item.demand ?? 40,
        target_capacity: item.cap ?? 40,
        override_strategy: item.strategy || null,
        min_tail_ratio: item.ratio_pct ? item.ratio_pct / 100 : null,
        preserve_sections: [],
        custom_rule: null,
      })),
    };

    const res = await client.post('/v1/sectioning/plan', requestPayload, options);

    if (res.data?.offerings) {
      const items = res.data.offerings.map(o => ({
        key: String(o.offering_id),
        sizes: (o.sections || []).map(s => s.capacity),
        count: o.section_count || o.sections?.length || 0,
      }));
      return { items };
    }
    return res.data;
  } catch (err) {
    // If Rust fails, calculate sizes locally as fallback
    const items = rawItems.map(item => {
      const demand = item.enrolled ?? item.demand ?? 0;
      const cap = item.cap ?? 40;
      const count = cap > 0 && demand > 0 ? Math.ceil(demand / cap) : 0;
      const sizes = [];
      if (count > 0) {
        const base = Math.floor(demand / count);
        const rem = demand % count;
        for (let i = 0; i < count; i++) {
          sizes.push(base + (i < rem ? 1 : 0));
        }
      }
      return {
        key: String(item.key),
        sizes,
        count,
      };
    });
    console.warn('[rustPlanningProxy.plan] Rust preview unavailable, used local fallback:', err.message);
    return { items };
  }
}

/**
 * Stateless cycle/plan validation via Rust (no DB reads or writes).
 * @param {object} payload - Validation input payload
 * @param {object} [options={}] - Axios request options override
 * @returns {Promise<object>} ValidateResp
 */
async function validateSectionPlan(payload, options = {}) {
  try {
    const res = await client.post('/v1/validate/cycle', payload, options);
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

/**
 * Health check endpoint (public, unauthenticated).
 * @param {object} [options={}] - Axios request options override
 * @returns {Promise<{ status: string, db: boolean, service: string }>}
 */
async function health(options = {}) {
  try {
    const res = await client.get('/health', options);
    return res.data;
  } catch (err) {
    handleError(err);
  }
}

module.exports = {
  computeSectionPlan,
  computeSectionPlanStateless,
  validateSectionPlan,
  health,
  // Backward-compatible alias for existing callers:
  plan: computeSectionPlan,
  validate: validateSectionPlan,
  handleError,
};
