// utils/metrics.js
//
// Prometheus metrics for Grafana (Node runtime + HTTP latency histogram).
//   GET /metrics   requires  Authorization: Bearer <METRICS_TOKEN>.
//   METRICS_TOKEN unset => the endpoint does not exist (404) - fail closed.
// Route labels use the Express route pattern (/api/students/:id), never the raw URL, so ids
// and scanner noise cannot explode label cardinality.
'use strict';
const client = require('prom-client');
const { safeEqual } = require('./safeEqual');

function createMetrics({ env = process.env } = {}) {
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry, prefix: '' });

  const httpDuration = new client.Histogram({
    name: 'acp_http_request_duration_seconds',
    help: 'HTTP request latency by method, route pattern and status code',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
    registers: [registry],
  });
  const inFlight = new client.Gauge({
    name: 'acp_http_requests_in_flight', help: 'Requests currently being served', registers: [registry],
  });

  function routeLabel(req) {
    if (req.route && req.route.path !== undefined) {
      const p = typeof req.route.path === 'string' ? req.route.path : '';
      const full = `${req.baseUrl || ''}${p === '/' ? '' : p}` || '/';
      return full;
    }
    return 'unmatched';
  }

  function middleware(req, res, next) {
    const end = httpDuration.startTimer();
    inFlight.inc();
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      inFlight.dec();
      end({ method: req.method, route: routeLabel(req), status_code: String(res.statusCode) });
    };
    res.on('finish', finish);
    res.on('close', finish);
    next();
  }

  async function handler(req, res) {
    const token = String(env.METRICS_TOKEN || '');
    if (!token) return res.status(404).json({ message: 'Not found' });
    const header = (req.headers && req.headers.authorization) || '';
    const presented = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!presented || !safeEqual(presented, token)) return res.status(401).json({ message: 'Unauthorized' });
    res.set('Content-Type', registry.contentType);
    res.set('Cache-Control', 'no-store');
    return res.send(await registry.metrics());
  }

  return { registry, middleware, handler };
}

const instance = createMetrics();
module.exports = { createMetrics, metricsMiddleware: instance.middleware, metricsHandler: instance.handler };
