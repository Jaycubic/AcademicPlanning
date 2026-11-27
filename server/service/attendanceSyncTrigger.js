'use strict';
// Event-driven trigger for the sports attendance rebuild.
//
// The rebuild lives in the worker process (cron). Add/Drop and other registration writes happen in API processes,
// so they PUBLISH a request on Redis; the worker SUBSCRIBES and runs the same incremental rebuild within ~1 s
// instead of waiting for the next cron tick. The cron stays as the safety net (writes from the Google-sheet
// imports, Rust services, SQL by hand) and now ticks every minute, so nothing waits longer than that.
const CHANNEL = 'attendance:sync-request';
const noop = { warn() {}, error() {}, info() {} };

// Debounce bursts (an import touching 200 rows asks 200 times), never overlap a running rebuild, and if requests
// arrive while one runs, run once more afterwards (those writes may have missed that run's change query).
function createSyncCoalescer({ run, isBusy = () => false, debounceMs = 1000, pollMs = 250, log = noop }) {
  let timer = null, running = null, again = false, stopped = false;

  const cycle = async () => {
    timer = null;
    while (isBusy() && !stopped) await new Promise((r) => setTimeout(r, pollMs));
    if (stopped) return;
    do {
      again = false;
      try { await run(); } catch (e) { log.error({ err: e && e.message }, 'attendance sync run failed'); }
    } while (again && !stopped);
  };

  return {
    request() {
      if (stopped) return;
      if (running) { again = true; return; }
      clearTimeout(timer);
      timer = setTimeout(() => {
        running = cycle().finally(() => { running = null; });
      }, debounceMs);
    },
    async idle() {                       // resolves once nothing is pending or running
      while (timer || running) {
        if (running) await running; else await new Promise((r) => setTimeout(r, 5));
      }
    },
    stop() { stopped = true; clearTimeout(timer); },
  };
}

async function publishSyncRequest(client, log = noop) {
  try { await client.publish(CHANNEL, String(Date.now())); }
  catch (e) { log.warn({ err: e && e.message }, 'attendance sync request not published (cron will pick it up)'); }
}

// node-redis v4: a subscriber needs its own connection.
async function subscribeSyncRequests(client, onRequest, log = noop) {
  const sub = client.duplicate();
  sub.on('error', (e) => log.warn({ err: e && e.message }, 'attendance sync subscriber error'));
  await sub.connect();
  await sub.subscribe(CHANNEL, () => onRequest());
  return async () => { try { await sub.quit(); } catch { /* closing */ } };
}

// For API controllers: call right after a registration write. Fire-and-forget.
function requestAttendanceSync() {
  const logger = require('../utils/logger');
  return publishSyncRequest(require('../utils/redisClient'), logger);
}

module.exports = { CHANNEL, createSyncCoalescer, publishSyncRequest, subscribeSyncRequests, requestAttendanceSync };
