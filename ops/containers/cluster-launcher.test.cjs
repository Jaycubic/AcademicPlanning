// node --test ops/containers/cluster-launcher.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { start } = require('./cluster-launcher.cjs');

// A stand-in for app.js: listens on DUMMY_PORT (shared through the cluster primary) and answers with its pid.
const dummy = path.join(os.tmpdir(), `acp-dummy-worker-${process.pid}.js`);
fs.writeFileSync(dummy, `
const http = require('http');
const s = http.createServer((q, r) => r.end(String(process.pid))).listen(Number(process.env.DUMMY_PORT));
process.on('SIGINT', () => s.close(() => process.exit(0)));
`);
test.after(() => fs.rmSync(dummy, { force: true }));

const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
const get = (port) => new Promise((res, rej) => http.get({ port, host: '127.0.0.1', agent: false }, (r) => {
  let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => res(Number(b)));
}).on('error', rej));
const quiet = { info() {}, warn() {}, error() {} };

test('starts N workers that all serve on the shared port', async () => {
  const port = await freePort();
  const l = await start({ script: dummy, instances: 3, env: { DUMMY_PORT: String(port) }, log: quiet });
  try {
    assert.strictEqual(l.pids().length, 3);
    assert.strictEqual(new Set(l.pids()).size, 3);
    assert.ok(l.pids().includes(await get(port)));
  } finally { await l.stop(); }
});

test('a worker that dies is replaced', async () => {
  const port = await freePort();
  const l = await start({ script: dummy, instances: 2, env: { DUMMY_PORT: String(port) }, restartDelayMs: 50, log: quiet });
  try {
    const [victim] = l.pids();
    process.kill(victim, 'SIGKILL');
    for (let i = 0; i < 100 && (l.pids().length < 2 || l.pids().includes(victim)); i++) await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(l.pids().length, 2);
    assert.ok(!l.pids().includes(victim));
  } finally { await l.stop(); }
});

test('rolling reload replaces every worker and drops no request', async () => {
  const port = await freePort();
  const l = await start({ script: dummy, instances: 3, env: { DUMMY_PORT: String(port) }, log: quiet });
  try {
    const before = l.pids();
    let failed = 0, ok = 0, stop = false;
    const probe = (async () => { while (!stop) { try { await get(port); ok++; } catch { failed++; } await new Promise((r) => setTimeout(r, 10)); } })();
    await l.reload();
    stop = true; await probe;
    const after = l.pids();
    assert.strictEqual(after.length, 3);
    assert.strictEqual(after.filter((p) => before.includes(p)).length, 0, 'all workers new');
    assert.strictEqual(failed, 0);
    assert.ok(ok > 10);
  } finally { await l.stop(); }
});

test('a worker over the memory cap is replaced, others untouched', async () => {
  const port = await freePort();
  let fat;
  const l = await start({
    script: dummy, instances: 2, env: { DUMMY_PORT: String(port) }, log: quiet,
    maxRssMb: 100, rssCheckMs: 50,
    readRssMb: (pid) => (pid === fat ? 500 : 20),
  });
  try {
    const [a, b] = l.pids(); fat = a;
    for (let i = 0; i < 100 && l.pids().includes(a); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(!l.pids().includes(a), 'fat worker retired');
    assert.ok(l.pids().includes(b), 'healthy worker kept');
    assert.strictEqual(l.pids().length, 2);
  } finally { await l.stop(); }
});

test('stop() ends every worker', async () => {
  const port = await freePort();
  const l = await start({ script: dummy, instances: 2, env: { DUMMY_PORT: String(port) }, log: quiet });
  const pids = l.pids();
  await l.stop();
  assert.strictEqual(l.pids().length, 0);
  for (const p of pids) assert.throws(() => process.kill(p, 0));
});
