// k6 latency-budget gate (CLONE stack only). A short ramp over the hottest read endpoints with hard
// thresholds; k6 exits non-zero when a budget is blown, which fails the workflow.
//   k6 run -e BASE_URL=http://127.0.0.1:5050 -e ACCESS_TOKEN=... perf/k6/smoke.js
// Grafana: add  -o experimental-prometheus-rw  with K6_PROMETHEUS_RW_SERVER_URL=http://localhost:9090/api/v1/write
import http from 'k6/http';
import { check, group, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:5050';
const TOKEN = __ENV.ACCESS_TOKEN || '';
const DEVICE = __ENV.X_DEVICE_ID || 'perf-device-0001';
const UA = __ENV.USER_AGENT || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';
const CYCLE = __ENV.CYCLE_ID || '1';

export const options = {
  scenarios: {
    ramp: {
      executor: 'ramping-vus', startVUs: 1,
      stages: [{ duration: '30s', target: 20 }, { duration: '1m', target: 50 }, { duration: '30s', target: 0 }],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1200', 'p(99)<3000'],
    'http_req_duration{group:::dashboard}': ['p(95)<600'],
    'http_req_duration{group:::planning}': ['p(95)<1500'],
    checks: ['rate>0.99'],
  },
};

const params = { headers: { 'x-device-id': DEVICE, 'user-agent': UA }, cookies: { accessToken: TOKEN } };

export function setup() {
  if (!TOKEN) throw new Error('ACCESS_TOKEN is not set - run perf/tools/mint-session.mjs first');
  const r = http.get(`${BASE}/api/maintenance/status`);
  if (r.status !== 200) throw new Error(`stack not reachable at ${BASE} (status ${r.status})`);
}

export default function () {
  group('dashboard', () => {
    for (const p of ['/api/students/total-count', '/api/dashboard/major-count', '/api/students/batches']) {
      const r = http.get(`${BASE}${p}`, params);
      check(r, { [`${p} 200`]: (x) => x.status === 200 });
    }
  });
  group('planning', () => {
    for (const p of ['/api/planning/cycles', `/api/planning/cycles/${CYCLE}`, `/api/planning/cycles/${CYCLE}/capacity/summary`,
      `/api/planning/cycles/${CYCLE}/allocation/rows?limit=100`]) {
      const r = http.get(`${BASE}${p}`, params);
      check(r, { [`${p} 200`]: (x) => x.status === 200 });
    }
  });
  sleep(1 + Math.random() * 2);
}
