'use strict';

const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const CryptoJS = require('crypto-js');

// Set test environment variables before requiring modules
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-12345';
process.env.PROGRAM_CHANGE_INTERNAL_KEY = 'test-pc-internal-key-at-least-32-chars!';
process.env.PROGRAM_CHANGE_STAFF_ASSERTION_KEY = 'test-pc-staff-assertion-key-32-chars-long!';

// Mock redis client to avoid ECONNREFUSED in tests
const mockRedisClient = {
  exists: async () => 0,
  isOpen: true,
  on: () => {},
  connect: async () => {},
};
require.cache[require.resolve('../utils/redisClient')] = {
  id: require.resolve('../utils/redisClient'),
  filename: require.resolve('../utils/redisClient'),
  loaded: true,
  exports: mockRedisClient,
};

// Mock rateLimiter to avoid Redis connection in tests
require.cache[require.resolve('../middleware/rateLimiter')] = {
  id: require.resolve('../middleware/rateLimiter'),
  filename: require.resolve('../middleware/rateLimiter'),
  loaded: true,
  exports: {
    authLimiter: (req, res, next) => next(),
    globalLimiter: (req, res, next) => next(),
    strictLimiter: (req, res, next) => next(),
  },
};

const programChangeRoutes = require('../modules/curriculum/routes/programChangeRoutes');

function getFingerprintHash(deviceId, userAgent, salt) {
  const raw = `${deviceId}|${userAgent}|${salt}`;
  return CryptoJS.SHA256(raw).toString();
}

function makeStaffToken(userId, role) {
  const fpHash = getFingerprintHash('unknown', '', String(userId));
  return jwt.sign(
    { userId, role, fpHash, email: `${role}@flame.edu.in` },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

describe('Program Change Portal Node Proxy Suite', () => {
  let app;
  let server;
  let serverPort;
  let mockRustApp;
  let mockRustServer;
  let mockRustPort;
  let lastRustRequest = null;
  let shouldFailUpstream = false;

  before(async () => {
    // 1. Spin up mock Rust upstream service
    mockRustApp = express();
    mockRustApp.use(express.json());
    mockRustApp.all('*', (req, res) => {
      if (shouldFailUpstream) {
        return res.destroy(); // simulate upstream connection failure/hangup
      }
      lastRustRequest = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: req.body,
      };
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ data: { status: 'ok', echoedUrl: req.url } });
    });

    await new Promise((resolve) => {
      mockRustServer = mockRustApp.listen(0, '127.0.0.1', () => {
        mockRustPort = mockRustServer.address().port;
        process.env.PROGRAM_CHANGE_SERVICE_URL = `http://127.0.0.1:${mockRustPort}`;
        resolve();
      });
    });

    // 2. Spin up Express app with programChangeRoutes
    app = express();
    app.use(express.json());
    app.use('/api/program-change/v1', programChangeRoutes);

    await new Promise((resolve) => {
      server = http.createServer(app).listen(0, '127.0.0.1', () => {
        serverPort = server.address().port;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (mockRustServer) await new Promise((resolve) => mockRustServer.close(resolve));
  });

  beforeEach(() => {
    lastRustRequest = null;
    shouldFailUpstream = false;
  });

  function makeRequest(method, path, { headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : null;
      const reqHeaders = { ...headers };
      if (payload) {
        reqHeaders['content-type'] = 'application/json';
        reqHeaders['content-length'] = Buffer.byteLength(payload);
      }

      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: serverPort,
          path,
          method,
          headers: reqHeaders,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            let json = null;
            try {
              json = JSON.parse(data);
            } catch (_) {}
            resolve({
              statusCode: res.statusCode,
              headers: res.headers,
              body: json,
              rawText: data,
            });
          });
        }
      );
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  test('(1) 503 NOT_CONFIGURED when PROGRAM_CHANGE_INTERNAL_KEY is unset', async () => {
    const savedKey = process.env.PROGRAM_CHANGE_INTERNAL_KEY;
    try {
      delete process.env.PROGRAM_CHANGE_INTERNAL_KEY;
      const res = await makeRequest('GET', '/api/program-change/v1/student/me');
      assert.strictEqual(res.statusCode, 503);
      assert.strictEqual(res.body?.error?.code, 'NOT_CONFIGURED');
      assert.strictEqual(lastRustRequest, null);
    } finally {
      process.env.PROGRAM_CHANGE_INTERNAL_KEY = savedKey;
    }
  });

  test('(2) Student route forwards authorization and x-internal-key and does NOT send x-staff-assertion', async () => {
    const res = await makeRequest('GET', '/api/program-change/v1/student/me', {
      headers: { authorization: 'Bearer test-student-token-abc' },
    });
    assert.strictEqual(res.statusCode, 200);
    assert.ok(lastRustRequest);
    assert.strictEqual(lastRustRequest.url, '/internal/v1/student/me');
    assert.strictEqual(
      lastRustRequest.headers['x-internal-key'],
      process.env.PROGRAM_CHANGE_INTERNAL_KEY
    );
    assert.strictEqual(
      lastRustRequest.headers['authorization'],
      'Bearer test-student-token-abc'
    );
    assert.strictEqual(lastRustRequest.headers['x-staff-assertion'], undefined);
  });

  test('(3) /staff without a valid staff token -> 401', async () => {
    const res = await makeRequest('GET', '/api/program-change/v1/staff/inbox');
    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(lastRustRequest, null);
  });

  test('(4) /admin as non-admin -> 403', async () => {
    const facultyToken = makeStaffToken(42, 'faculty');
    const res = await makeRequest('GET', '/api/program-change/v1/admin/policies', {
      headers: { authorization: `Bearer ${facultyToken}` },
    });
    assert.strictEqual(res.statusCode, 403);
    assert.strictEqual(lastRustRequest, null);
  });

  test('(5) Assertion JWT has audience program-change-service, sub equal to user id, expiry <= 60s', async () => {
    const adminToken = makeStaffToken(105, 'admin');
    const res = await makeRequest('GET', '/api/program-change/v1/admin/policies', {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(res.statusCode, 200);
    assert.ok(lastRustRequest);
    assert.strictEqual(lastRustRequest.url, '/internal/v1/admin/policies');

    const assertionJwt = lastRustRequest.headers['x-staff-assertion'];
    assert.ok(assertionJwt, 'x-staff-assertion header must be present');

    const decoded = jwt.verify(
      assertionJwt,
      process.env.PROGRAM_CHANGE_STAFF_ASSERTION_KEY,
      {
        audience: 'program-change-service',
        algorithms: ['HS256'],
      }
    );
    assert.strictEqual(decoded.sub, '105');
    assert.strictEqual(decoded.role, 'admin');
    const now = Math.floor(Date.now() / 1000);
    assert.ok(decoded.exp - now <= 60, 'expiry must be <= 60s');
    assert.ok(decoded.exp - now > 0, 'token must not be expired');
  });

  test('(6) Upstream failure -> 503', async () => {
    shouldFailUpstream = true;
    const res = await makeRequest('GET', '/api/program-change/v1/student/options');
    assert.strictEqual(res.statusCode, 503);
    assert.strictEqual(res.body?.error?.code, 'PORTAL_TEMPORARILY_UNAVAILABLE');
  });
});
