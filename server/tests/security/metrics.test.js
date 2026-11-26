'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMetrics } = require('../../utils/metrics');

function call(handler, req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, headers: {}, body: '',
      status(c) { this.statusCode = c; return this; },
      set(k, v) { this.headers[k] = v; return this; },
      send(b) { this.body = b; resolve(this); },
      json(b) { this.body = JSON.stringify(b); resolve(this); },
      end() { resolve(this); },
    };
    handler({ headers: {}, ...req }, res);
  });
}

test('/metrics fails closed when METRICS_TOKEN is not configured', async () => {
  const m = createMetrics({ env: {} });
  const r = await call(m.handler, { headers: { authorization: 'Bearer anything' } });
  assert.equal(r.statusCode, 404);
});

test('/metrics rejects a missing or wrong bearer token', async () => {
  const m = createMetrics({ env: { METRICS_TOKEN: 'scrape-secret-123' } });
  assert.equal((await call(m.handler, {})).statusCode, 401);
  assert.equal((await call(m.handler, { headers: { authorization: 'Bearer nope' } })).statusCode, 401);
});

test('/metrics serves Prometheus text with the right token', async () => {
  const m = createMetrics({ env: { METRICS_TOKEN: 'scrape-secret-123' } });
  const r = await call(m.handler, { headers: { authorization: 'Bearer scrape-secret-123' } });
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['Content-Type'], /text\/plain/);
  assert.match(r.body, /acp_http_request_duration_seconds/);
  assert.match(r.body, /nodejs_eventloop_lag_seconds|process_cpu_user_seconds_total/);
});

test('request middleware records method, normalised route and status code, never raw ids', async () => {
  const m = createMetrics({ env: { METRICS_TOKEN: 't' } });
  await new Promise((resolve) => {
    const listeners = {};
    const res = { statusCode: 201, on(ev, fn) { listeners[ev] = fn; } };
    m.middleware({ method: 'GET', baseUrl: '/api/students', route: { path: '/:id' }, originalUrl: '/api/students/260123?x=1' }, res, () => {
      listeners.finish(); resolve();
    });
  });
  const text = await m.registry.metrics();
  assert.match(text, /route="\/api\/students\/:id"/);
  assert.match(text, /status_code="201"/);
  assert.ok(!text.includes('260123'));
});

test('requests without a matched route are bucketed as "unmatched" (cardinality guard)', async () => {
  const m = createMetrics({ env: { METRICS_TOKEN: 't' } });
  await new Promise((resolve) => {
    const listeners = {};
    const res = { statusCode: 404, on(ev, fn) { listeners[ev] = fn; } };
    m.middleware({ method: 'GET', baseUrl: '', originalUrl: '/wp-login.php' }, res, () => { listeners.finish(); resolve(); });
  });
  const text = await m.registry.metrics();
  assert.match(text, /route="unmatched"/);
  assert.ok(!text.includes('wp-login'));
});
