'use strict';

const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const CryptoJS = require('crypto-js');

// Set test environment variables before requiring modules
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-12345';
process.env.ELECTIVES_INTERNAL_KEY = 'test-internal-key-67890';
process.env.ELECTIVES_STAFF_ASSERTION_KEY = 'test-staff-assertion-key-32-chars-long!';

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
  },
};

const electivesPortalRoutes = require('../modules/curriculum/routes/electivesPortalRoutes');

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

describe('Electives Portal Node Proxy & Security Route Suite', () => {
  let app;
  let server;
  let serverPort;
  let mockRustApp;
  let mockRustServer;
  let mockRustPort;
  let lastRustRequest = null;

  before(async () => {
    // 1. Spin up mock Rust upstream service
    mockRustApp = express();
    mockRustApp.use(express.json());
    mockRustApp.all('*', (req, res) => {
      lastRustRequest = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: req.body,
      };
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ status: 'ok', echoedUrl: req.url });
    });

    await new Promise((resolve) => {
      mockRustServer = mockRustApp.listen(0, '127.0.0.1', () => {
        mockRustPort = mockRustServer.address().port;
        process.env.ELECTIVES_SERVICE_URL = `http://127.0.0.1:${mockRustPort}`;
        resolve();
      });
    });

    // 2. Spin up Express app with electivesPortalRoutes
    app = express();
    app.use(express.json());
    app.use('/api/electives-portal', electivesPortalRoutes);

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

  test('Public student options endpoint proxies to Rust without staff assertion', async () => {
    const res = await makeRequest(
      'GET',
      '/api/electives-portal/student/planning-cycles/42/terms/Sem-3/options'
    );
    assert.strictEqual(res.statusCode, 200);
    assert.ok(lastRustRequest);
    assert.strictEqual(
      lastRustRequest.url,
      '/internal/v1/student/planning-cycles/42/terms/Sem-3/options'
    );
    assert.strictEqual(lastRustRequest.headers['x-internal-key'], process.env.ELECTIVES_INTERNAL_KEY);
    assert.strictEqual(lastRustRequest.headers['x-staff-assertion'], undefined);
    assert.strictEqual(res.headers['cache-control'], 'no-store');
  });

  test('Admin endpoint rejects unauthenticated request with 401', async () => {
    const res = await makeRequest(
      'GET',
      '/api/electives-portal/admin/planning-cycles/42/elective-selection'
    );
    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(lastRustRequest, null);
  });

  test('Admin endpoint rejects non-admin staff token with 403', async () => {
    const facultyToken = makeStaffToken(99, 'faculty');
    const res = await makeRequest(
      'GET',
      '/api/electives-portal/admin/planning-cycles/42/elective-selection',
      { headers: { authorization: `Bearer ${facultyToken}` } }
    );
    assert.strictEqual(res.statusCode, 403);
    assert.strictEqual(lastRustRequest, null);
  });

  test('Admin endpoint signs staff assertion and forwards planning-cycle keyed path to Rust', async () => {
    const adminToken = makeStaffToken(1, 'admin');
    const res = await makeRequest(
      'GET',
      '/api/electives-portal/admin/planning-cycles/42/elective-selection',
      { headers: { authorization: `Bearer ${adminToken}` } }
    );
    assert.strictEqual(res.statusCode, 200);
    assert.ok(lastRustRequest);
    assert.strictEqual(
      lastRustRequest.url,
      '/internal/v1/admin/planning-cycles/42/elective-selection'
    );
    const assertionJwt = lastRustRequest.headers['x-staff-assertion'];
    assert.ok(assertionJwt, 'x-staff-assertion header must be present');

    const decoded = jwt.verify(assertionJwt, process.env.ELECTIVES_STAFF_ASSERTION_KEY, {
      audience: 'electives-service',
      algorithms: ['HS256'],
    });
    assert.strictEqual(decoded.sub, '1');
    assert.strictEqual(decoded.role, 'admin');
  });

  test('Resolution queue route forwards properly under admin scope', async () => {
    const adminToken = makeStaffToken(1, 'admin');
    const res = await makeRequest(
      'POST',
      '/api/electives-portal/admin/resolutions/a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11/resolve',
      {
        headers: { authorization: `Bearer ${adminToken}` },
        body: { note: 'Resolved after review in Course Review stage' },
      }
    );
    assert.strictEqual(res.statusCode, 200);
    assert.ok(lastRustRequest);
    assert.strictEqual(
      lastRustRequest.url,
      '/internal/v1/admin/resolutions/a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11/resolve'
    );
  });

  test('Payload exceeding 64KB is rejected with 413 REQUEST_TOO_LARGE', async () => {
    const hugeBody = { bigString: 'A'.repeat(70_000) };
    const res = await makeRequest('POST', '/api/electives-portal/auth/request-code', {
      body: hugeBody,
    });
    assert.strictEqual(res.statusCode, 413);
    assert.strictEqual(res.body?.error?.code, 'REQUEST_TOO_LARGE');
    assert.strictEqual(lastRustRequest, null);
  });
});
