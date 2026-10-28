'use strict';

const express = require('express');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');
const { validateToken, requireAdmin } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimiter');
const logger = require('../utils/logger');
const studentElectiveController = require('../controllers/planning/studentElectiveController');

const router = express.Router();
const timeoutMs = 10_000;
const bodyLimitBytes = 65_536;

router.use('/auth/request-code', authLimiter);
router.use('/auth/verify-code', authLimiter);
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
  const baseUrl = process.env.ELECTIVES_SERVICE_URL || 'http://127.0.0.1:8051';
  const internalKey = process.env.ELECTIVES_INTERNAL_KEY;
  if (!internalKey) {
    logger.warn({ requestId }, 'Electives service proxy internal key not configured');
    throw { code: 'ECONNREFUSED', status: 503 };
  }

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

  if (req.path.startsWith('/admin')) {
    const assertionKey = process.env.ELECTIVES_STAFF_ASSERTION_KEY;
    if (!assertionKey || Buffer.byteLength(assertionKey) < 32) {
      logger.error({ requestId }, 'Electives service proxy is missing the staff assertion key');
      return res.status(503).json({
        error: { code: 'PORTAL_TEMPORARILY_UNAVAILABLE', message: 'Service temporarily unavailable', requestId },
      });
    }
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
    const upstreamPath = req.originalUrl.slice(req.baseUrl.length) || '/';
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
    if (error.code === 'ECONNREFUSED') {
      throw error;
    }
    logger.error(
      { requestId, code: error.code || 'UPSTREAM_ERROR', path: req.path },
      'Electives service request failed'
    );
    return res.status(503).json({
      error: { code: 'PORTAL_TEMPORARILY_UNAVAILABLE', message: 'Service temporarily unavailable', requestId },
    });
  }
}

module.exports = router;
