'use strict';
// Graceful shutdown for SIGTERM/SIGINT (PM2 stop/reload): stop accepting connections, let in-flight
// requests finish, close queues and database pools, then exit. A hard timeout guarantees exit so
// PM2's kill_timeout is never the thing that cuts requests off.

function createShutdown({ getServer, resources = [], exit = (c) => process.exit(c), timeoutMs = 8000, log = console }) {
  let started = false;

  async function run(signal) {
    if (started) return;
    started = true;
    log.info({ signal }, 'shutdown: draining');
    const timer = setTimeout(() => { log.error({ timeoutMs }, 'shutdown: timed out, forcing exit'); exit(1); }, timeoutMs);
    if (timer.unref) timer.unref();

    const server = getServer && getServer();
    if (server && typeof server.close === 'function') {
      await new Promise((resolve) => server.close(() => resolve()));
    }
    for (const r of resources) {
      try { await r.close(); } catch (err) { log.error({ resource: r.name, err: err && err.message }, 'shutdown: close failed'); }
    }
    clearTimeout(timer);
    log.info('shutdown: done');
    exit(0);
  }

  function install(proc = process) {
    proc.on('SIGTERM', () => run('SIGTERM'));
    proc.on('SIGINT', () => run('SIGINT'));
  }

  return { run, install };
}

module.exports = { createShutdown };
