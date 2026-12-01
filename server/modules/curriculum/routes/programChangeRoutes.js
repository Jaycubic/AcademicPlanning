'use strict';

const express = require('express');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const { strictLimiter } = require('../../../middleware/rateLimiter');
const logger = require('../../../utils/logger');

const router = express.Router();
const BODY_LIMIT_BYTES = 65_536;
const UPSTREAM_TIMEOUT_MS = 15_000;
const ASSERTION_AUDIENCE = 'program-change-service';

function getConfig() {
  const internalKey = process.env.PROGRAM_CHANGE_INTERNAL_KEY;
  const assertionKey = process.env.PROGRAM_CHANGE_STAFF_ASSERTION_KEY;
  const baseUrl = (process.env.PROGRAM_CHANGE_SERVICE_URL || 'http://127.0.0.1:8052').replace(/\/+$/, '');
  return { internalKey, assertionKey, baseUrl };
}

function buildProxy({ signStaff }) {
  return async function proxy(req, res) {
    const requestId = randomUUID();
    const { internalKey, assertionKey, baseUrl } = getConfig();
    if (!internalKey || (signStaff && !assertionKey)) {
      logger.error({ requestId }, 'Program change proxy is not configured');
      return res.status(503).json({ error: { code: 'NOT_CONFIGURED', message: 'Service not configured', requestId } });
    }
    if (req.body !== undefined && Buffer.byteLength(JSON.stringify(req.body)) > BODY_LIMIT_BYTES) {
      return res.status(413).json({ error: { code: 'REQUEST_TOO_LARGE', message: 'Request body is too large', requestId } });
    }

    const upstreamPath = req.originalUrl.replace(/^\/api\/program-change(?:\/v1)?/, '') || '/';
    const headers = {
      'x-internal-key': internalKey,
      'x-request-id': requestId,
      'content-type': 'application/json',
      'x-forwarded-for': req.ip,
    };

    if (signStaff) {
      const staffId = req.user && req.user.userId;
      if (staffId === undefined || staffId === null) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Staff access required', requestId } });
      }
      headers['x-staff-assertion'] = jwt.sign(
        { sub: String(staffId), role: req.user.role, request_id: requestId },
        assertionKey,
        { algorithm: 'HS256', audience: ASSERTION_AUDIENCE, expiresIn: '60s' }
      );
      // The staff bearer token is NOT forwarded to Rust.
    } else {
      // Student: forward the electives session bearer token only.
      const auth = req.get('authorization');
      if (auth) headers.authorization = auth;
    }

    try {
      const response = await axios.request({
        method: req.method,
        url: `${baseUrl}/internal/v1${upstreamPath}`,
        headers,
        data: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body,
        timeout: UPSTREAM_TIMEOUT_MS,
        maxBodyLength: BODY_LIMIT_BYTES,
        maxContentLength: BODY_LIMIT_BYTES * 16,
        validateStatus: () => true,
      });
      res.set('Cache-Control', 'no-store');
      if (response.status === 204) return res.status(204).end();
      return res.status(response.status).json(response.data);
    } catch (err) {
      logger.error({ requestId, error: err.message }, 'Program change upstream unreachable');
      return res.status(503).json({ error: { code: 'PORTAL_TEMPORARILY_UNAVAILABLE', message: 'Service temporarily unavailable', requestId } });
    }
  };
}

const studentProxy = buildProxy({ signStaff: false });
const staffProxy = buildProxy({ signStaff: true });

// Approver-pool picker: every active user straight from app.users (the Rust endpoint caps at 25 and needs a search term).
router.get('/admin/users', validateToken, requireAdmin, async (req, res) => {
  try {
    const sequelize = require('../../../config/connection');
    const { listActiveUsers } = require('../../../service/programChange/userDirectory');
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const data = await listActiveUsers(sequelize, { search: req.query.search, limit });
    res.set('Cache-Control', 'no-store');
    return res.json({ data });
  } catch (err) {
    logger.error({ error: err.message }, 'Program change user directory failed');
    return res.status(500).json({ error: { code: 'INTERNAL', message: 'Could not load users' } });
  }
});

router.post('/student/requests', strictLimiter);
router.use('/student', studentProxy);
router.use('/staff', validateToken, staffProxy);
router.use('/admin', validateToken, requireAdmin, staffProxy);

module.exports = router;
