#!/usr/bin/env node
// End-to-end check of the split topology (api cluster + realtime + worker) on the STRESS instance.
//   NODE_PATH=~/acp-stress/app/server/node_modules node cluster-e2e.cjs --base http://127.0.0.1:5070 \
//     --token <accessToken> --device <x-device-id> --realtime http://127.0.0.1:5071 --key-file ~/acp-stress/app/server/.env
// Checks: 1) authenticated WebSocket through the API port reaches realtime (gets "updateData")
//         2) io.emit from API instances (Redis emitter) reaches that socket, for every request
//         3) audit lock is shared: acquire -> true, again -> false, release
const fs = require('fs');
const { io } = require('socket.io-client');

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://127.0.0.1:5070');
const token = arg('token');
const device = arg('device', 'perf-device-0001');
const realtime = arg('realtime', 'http://127.0.0.1:5071');
const env = fs.readFileSync(arg('key-file'), 'utf8');
const key = (env.match(/^REALTIME_INTERNAL_KEY=(.*)$/m) || [])[1];
const headers = { cookie: `accessToken=${token}`, 'x-device-id': device, accept: 'application/json' };
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error(`timeout: ${what}`)), ms))]);

(async () => {
  const socket = io(base, { transports: ['websocket'], extraHeaders: headers, reconnection: false });
  try {
    const first = await withTimeout(new Promise((res, rej) => {
      socket.once('updateData', res);
      socket.once('connect_error', rej);
    }), 8000, 'updateData');
    check('websocket via API port reaches realtime (authenticated)', !!first, `keys: ${Object.keys(first).length}`);
  } catch (e) { check('websocket via API port reaches realtime (authenticated)', false, e.message); }

  let got = 0;
  socket.on('totalStudentCountUpdated', () => { got += 1; });
  const N = 9;
  const statuses = [];
  for (let i = 0; i < N; i += 1) {
    const r = await fetch(`${base}/api/students/total-count`, { headers });
    statuses.push(r.status);
  }
  await new Promise((r) => setTimeout(r, 1500));
  check(`emits from API instances reach the socket (${N} requests)`, got === N && statuses.every((s) => s === 200),
    `events ${got}/${N}, statuses ${[...new Set(statuses)].join(',')}`);
  socket.close();

  const call = (op, args) => fetch(`${realtime}/internal/audit-manager`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': key }, body: JSON.stringify({ op, args }),
  }).then((r) => r.json());
  const a = await call('acquireLock', ['E2E', 'probe']);
  const b = await call('acquireLock', ['E2E', 'probe']);
  await call('releaseLock', ['E2E', 'probe']);
  const c = await call('isLocked', ['E2E', 'probe']);
  check('audit lock is one lock for the whole cluster', a.result === true && b.result === false && c.result === false,
    `acquire ${a.result}, again ${b.result}, after release locked=${c.result}`);
  const bad = await fetch(`${realtime}/internal/audit-manager`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  check('internal endpoint refuses requests without the key', bad.status === 401, `HTTP ${bad.status}`);

  process.exit(results.every(Boolean) ? 0 : 1);
})();
