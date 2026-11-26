'use strict';

const express = require('express');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { randomUUID } = require('crypto');
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const { authLimiter } = require('../../../middleware/rateLimiter');
const logger = require('../../../utils/logger');
const studentElectiveController = require('../../planning/controllers/planning/studentElectiveController');
const { PlanAllocation } = require('../../../models/planning');

const router = express.Router();
const timeoutMs = 15_000;
const bodyLimitBytes = 65_536;

const SHARED_INTERNAL_KEY = '8f3a1d9e2b7c4f0a5e8d1b4c7f2e9a3d6b0c5e8f1a4d7b2c9e0f3a6d1b4e7c2a';

function getInternalKey() {
  return (
    process.env.ELECTIVES_INTERNAL_KEY ||
    process.env.RUST_ELECTIVES_INTERNAL_KEY ||
    process.env.RUST_INTERNAL_KEY ||
    process.env.PLANNING_RUST_INTERNAL_KEY ||
    SHARED_INTERNAL_KEY
  );
}

// ── Rate limits for auth ────────────────────────────────────────────────────
router.use('/auth/request-code', authLimiter);
router.use('/auth/verify-code', authLimiter);

/**
 * Middleware that authenticates a student from their electives_session cookie or Bearer token.
 */
async function authenticateStudentSession(req, res, next) {
  const token = req.cookies?.electives_session || req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) {
    return res.status(401).json({
      error: { code: 'SESSION_REQUIRED', message: 'Student session required' },
    });
  }

  try {
    const sequelize = PlanAllocation.sequelize;
    const hash = crypto.createHash('sha256').update(token).digest();

    const [rows] = await sequelize.query(
      `SELECT id, student_id
       FROM app.elective_portal_session
       WHERE token_hash = :hash
         AND revoked_at IS NULL
         AND expires_at > now()
       LIMIT 1`,
      { replacements: { hash } }
    );

    if (!rows || rows.length === 0) {
      return res.status(401).json({
        error: { code: 'SESSION_EXPIRED', message: 'Student session expired or invalid' },
      });
    }

    req.student = { studentId: rows[0].student_id, sessionId: rows[0].id };
    req.user = { ...(req.user || {}), studentId: rows[0].student_id, userId: rows[0].student_id };
    next();
  } catch (err) {
    logger.error({ error: err.message }, 'Failed to authenticate student session in Node');
    return res.status(500).json({ error: { message: 'Failed to verify session' } });
  }
}

/**
 * Tries proxying to Rust upstream first. If Rust responds successfully (< 400),
 * returns Rust's response. If Rust gives 404 (route missing in Rust) or is offline,
 * falls back to the native Node controller handler.
 */
function tryProxyThen(fallbackHandler) {
  return async (req, res, next) => {
    const baseUrl = process.env.ELECTIVES_SERVICE_URL || 'http://127.0.0.1:8051';
    const requestId = randomUUID();
    const internalKey = getInternalKey();
    const upstreamPath = req.originalUrl.replace(/^\/api\/electives-portal(?:\/v1)?/, '') || '/';

    const headers = {
      'x-internal-key': internalKey,
      'x-request-id': requestId,
      'content-type': 'application/json',
      'x-forwarded-for': req.ip,
    };
    const origin = req.get('origin');
    if (origin) headers.origin = origin;
    const authHeader = req.get('authorization');
    if (authHeader) headers.authorization = authHeader;
    if (req.cookies?.electives_session) {
      headers.cookie = `electives_session=${encodeURIComponent(req.cookies.electives_session)}`;
    }
    if (req.get('idempotency-key')) {
      headers['idempotency-key'] = req.get('idempotency-key');
    }

    try {
      const response = await axios.request({
        method: req.method,
        url: `${baseUrl.replace(/\/+$/, '')}/internal/v1${upstreamPath}`,
        headers,
        data: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body,
        timeout: 5000,
        maxBodyLength: bodyLimitBytes,
        maxContentLength: bodyLimitBytes,
        validateStatus: () => true,
      });

      if (response.status < 400) {
        res.set('Cache-Control', 'no-store');
        const setCookie = response.headers['set-cookie'];
        if (setCookie) res.setHeader('Set-Cookie', setCookie);
        if (response.status === 204) return res.status(204).end();
        return res.status(response.status).json(response.data);
      }

      logger.info({ path: upstreamPath, status: response.status }, 'Rust upstream non-success; running Node fallback handler');
      return fallbackHandler(req, res, next);
    } catch (err) {
      logger.info({ path: req.path, error: err.message }, 'Rust upstream connection failed; running Node fallback handler');
      return fallbackHandler(req, res, next);
    }
  };
}

// ── Student Direct & Proxied Routes ─────────────────────────────────────────
router.get('/student/cycles', authenticateStudentSession, tryProxyThen(studentElectiveController.getCycles));
router.get('/student/selection-windows', authenticateStudentSession, tryProxyThen(studentElectiveController.getCycles));

router.get('/student/cycles/:id/options', authenticateStudentSession, tryProxyThen(studentElectiveController.getOptions));
router.get('/student/cycles/:id/selection', authenticateStudentSession, tryProxyThen(studentElectiveController.getSelection));
router.put('/student/cycles/:id/draft', authenticateStudentSession, tryProxyThen(studentElectiveController.saveDraft));
router.post('/student/cycles/:id/submit', authenticateStudentSession, tryProxyThen(studentElectiveController.submitSelection));

router.get('/student/planning-cycles/:cycleId/terms/:term/options', authenticateStudentSession, tryProxyThen(studentElectiveController.getOptions));
router.get('/student/planning-cycles/:cycleId/terms/:term/selection', authenticateStudentSession, tryProxyThen(studentElectiveController.getSelection));
router.put('/student/planning-cycles/:cycleId/terms/:term/draft', authenticateStudentSession, tryProxyThen(studentElectiveController.saveDraft));
router.post('/student/planning-cycles/:cycleId/terms/:term/submit', authenticateStudentSession, tryProxyThen(studentElectiveController.submitSelection));

// General router fallback
router.use('/auth', proxyToRust);
router.use('/student', proxyToRust);
router.use('/admin', validateToken, requireAdmin, proxyToRust);

async function proxyToRust(req, res) {
  const requestId = randomUUID();
  if (req.body !== undefined && Buffer.byteLength(JSON.stringify(req.body)) > bodyLimitBytes) {
    return res.status(413).json({
      error: { code: 'REQUEST_TOO_LARGE', message: 'Request body is too large', requestId },
    });
  }

  // Quick session check shortcut: if no session cookie or Bearer token is provided,
  // return 401 immediately without waking up upstream.
  if (req.originalUrl.includes('/auth/session') && !req.cookies?.electives_session && !req.get('authorization')) {
    return res.status(401).json({
      error: { code: 'SESSION_REQUIRED', message: 'Student session required', requestId },
    });
  }

  const baseUrl = process.env.ELECTIVES_SERVICE_URL || 'http://127.0.0.1:8051';
  const internalKey = getInternalKey();
  const upstreamPath = req.originalUrl.replace(/^\/api\/electives-portal(?:\/v1)?/, '') || '/';

  const headers = {
    'x-internal-key': internalKey,
    'x-request-id': requestId,
    'content-type': 'application/json',
    'x-forwarded-for': req.ip,
  };

  const origin = req.get('origin');
  if (origin) headers.origin = origin;
  const authHeader = req.get('authorization');
  if (authHeader) headers.authorization = authHeader;
  if (req.cookies?.electives_session) {
    headers.cookie = `electives_session=${encodeURIComponent(req.cookies.electives_session)}`;
  }
  if (req.get('idempotency-key')) {
    headers['idempotency-key'] = req.get('idempotency-key');
  }

  if (upstreamPath.startsWith('/admin') || req.originalUrl.includes('/admin')) {
    const assertionKey = process.env.ELECTIVES_STAFF_ASSERTION_KEY
      || process.env.RUST_STAFF_ASSERTION_KEY
      || internalKey;
    const staffId = req.user?.userId;
    if (staffId === undefined || staffId === null) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Administrator access required', requestId } });
    }
    headers['x-staff-assertion'] = jwt.sign(
      { sub: String(staffId), role: req.user.role, request_id: requestId },
      assertionKey,
      { algorithm: 'HS256', audience: 'electives-service', expiresIn: '60s' }
    );
  }

  try {
    const response = await axios.request({
      method: req.method,
      url: `${baseUrl.replace(/\/+$/, '')}/internal/v1${upstreamPath}`,
      headers,
      data: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body,
      timeout: timeoutMs,
      maxBodyLength: bodyLimitBytes,
      maxContentLength: bodyLimitBytes,
      validateStatus: () => true,
    });

    res.set('Cache-Control', 'no-store');
    const setCookie = response.headers['set-cookie'];
    if (setCookie) res.setHeader('Set-Cookie', setCookie);
    if (response.status === 204) return res.status(204).end();
    return res.status(response.status).json(response.data);
  } catch (error) {
    logger.warn(
      { requestId, code: error.code || 'UPSTREAM_ERROR', path: req.path },
      'Electives service proxy communication error'
    );

    // If session check fails due to Rust startup, return 401 gracefully
    if (req.originalUrl.includes('/auth/session')) {
      return res.status(401).json({
        error: { code: 'SESSION_REQUIRED', message: 'Student session required', requestId },
      });
    }

    return res.status(503).json({
      error: { code: 'PORTAL_TEMPORARILY_UNAVAILABLE', message: 'Service temporarily unavailable. Please retry in a few moments.', requestId },
    });
  }
}

module.exports = router;
