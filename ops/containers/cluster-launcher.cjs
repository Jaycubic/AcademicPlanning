'use strict';
// PM2 cluster mode cannot supervise a container, so the API container runs its own small Node cluster:
//   node ops/containers/cluster-launcher.cjs app.js        (N = ACP_API_INSTANCES, default 3)
// Same behaviour as `pm2 start app.js -i 3` for ACPserver: workers share the port, a dead worker is respawned,
// a worker over MAX_WORKER_RSS_MB is replaced (PM2's max_memory_restart), and SIGUSR2 is a rolling reload:
//   podman kill -s USR2 acp-ACPserver      (new worker listening first, then the old one drains; no dropped requests)
// SIGINT/SIGTERM (what `pm2 stop` sends through podman) drain every worker and exit.
const cluster = require('node:cluster');
const fs = require('node:fs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const procRssMb = (pid) => {                      // Linux only; unreadable -> 0 (cap not enforced)
  try { return Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024; } catch { return 0; }
};

async function start({
  script, instances = 3, args = [], env = {}, log = console,
  restartDelayMs = 2000, killTimeoutMs = 3000, listenTimeoutMs = 60000,
  maxRssMb = 0, rssCheckMs = 10000, readRssMb = procRssMb,
}) {
  cluster.setupPrimary({ exec: script, args });
  const live = new Set();          // workers that count
  const retired = new WeakSet();   // workers we ended on purpose: do not respawn
  let stopping = false;

  const spawn = () => new Promise((resolve, reject) => {
    const w = cluster.fork(env);
    const timer = setTimeout(() => { retired.add(w); w.process.kill('SIGKILL'); reject(new Error('worker did not listen in time')); }, listenTimeoutMs);
    w.once('listening', () => { clearTimeout(timer); live.add(w); resolve(w); });
    w.once('exit', () => { clearTimeout(timer); reject(new Error('worker exited before listening')); });
    w.on('exit', (code, sig) => {
      live.delete(w);
      if (stopping || retired.has(w)) return;
      log.warn(`worker ${w.process.pid} exited (${sig || code}); respawning`);
      setTimeout(() => { if (!stopping) spawn().catch((e) => log.error(`respawn failed: ${e.message}`)); }, restartDelayMs);
    });
  });

  const drain = (w) => new Promise((resolve) => {
    retired.add(w); live.delete(w);
    if (!w.process.pid || w.isDead()) return resolve();
    const kill = setTimeout(() => w.process.kill('SIGKILL'), killTimeoutMs);
    w.once('exit', () => { clearTimeout(kill); resolve(); });
    w.process.kill('SIGINT');                     // same signal PM2 uses: graceful shutdown in the app
  });

  const replace = async (old) => { await spawn(); await drain(old); };

  let reloading = Promise.resolve();
  const reload = () => (reloading = reloading.then(async () => { for (const w of [...live]) await replace(w); }));

  await Promise.all(Array.from({ length: instances }, spawn));

  const watcher = maxRssMb > 0 ? setInterval(() => {
    for (const w of [...live]) {
      if (readRssMb(w.process.pid) > maxRssMb) {
        log.warn(`worker ${w.process.pid} over ${maxRssMb} MB; replacing`);
        reloading = reloading.then(() => (live.has(w) ? replace(w) : null)).catch((e) => log.error(e.message));
      }
    }
  }, rssCheckMs) : null;
  if (watcher) watcher.unref();

  const stop = async () => {
    stopping = true; if (watcher) clearInterval(watcher);
    await Promise.all([...live].map(drain));
  };
  return { reload, stop, pids: () => [...live].map((w) => w.process.pid) };
}

module.exports = { start };

if (require.main === module) {
  const script = process.argv[2];
  if (!script) { console.error('usage: cluster-launcher.cjs <script> [args...]'); process.exit(2); }
  const n = Number(process.env.ACP_API_INSTANCES || 3);
  const maxRssMb = Number(process.env.MAX_WORKER_RSS_MB || 0);
  start({ script, args: process.argv.slice(3), instances: n, maxRssMb })
    .then((l) => {
      console.log(`[launcher] ${n} workers: ${l.pids().join(' ')}`);
      process.on('SIGUSR2', () => { console.log('[launcher] rolling reload'); l.reload().then(() => console.log(`[launcher] reloaded: ${l.pids().join(' ')}`), (e) => console.error(`[launcher] reload failed: ${e.message}`)); });
      const quit = () => l.stop().then(() => process.exit(0));
      process.on('SIGINT', quit); process.on('SIGTERM', quit);
    })
    .catch((e) => { console.error(`[launcher] ${e.message}`); process.exit(1); });
}
