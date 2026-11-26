'use strict';
// AuditManager for processes that do NOT own the Yjs doc (ACP_ROLE=api / worker).
// Same four methods as utils/AuditManager. The realtime process applies them to the one shared doc,
// so the "one audit per type+batch" lock holds across every API instance.
//   acquireLock / isLocked : Promise<boolean>   (callers await)
//   updateProgress / releaseLock : fire-and-forget, never reject, delivered in order per audit key;
//     a burst of progress updates collapses to the newest; release is retried (a lost release = stale lock).
const logger = require('../utils/logger');

function createAuditManagerClient({ send, retryDelayMs = 500, releaseAttempts = 3, log } = {}) {
  const warn = log || ((obj, msg) => logger.warn(obj, msg));
  const chains = new Map();          // key -> tail promise
  const latestProgress = new Map();  // key -> sequence number of the newest queued progress
  let seq = 0;

  const keyOf = (type, batch) => `${type}:${batch}`;

  function enqueue(key, job) {
    const run = (chains.get(key) || Promise.resolve()).then(job);
    const tail = run.catch(() => {});
    chains.set(key, tail);
    tail.then(() => { if (chains.get(key) === tail) chains.delete(key); });
    return run;
  }

  const call = (op, args) => send({ op, args }).then((r) => (r ? r.result : undefined));

  return {
    acquireLock(type, batch) {
      return enqueue(keyOf(type, batch), () => call('acquireLock', [type, batch]));
    },
    isLocked(type, batch) {
      return enqueue(keyOf(type, batch), () => call('isLocked', [type, batch]));
    },
    updateProgress(type, batch, percent) {
      const key = keyOf(type, batch);
      const mine = ++seq;
      latestProgress.set(key, mine);
      enqueue(key, async () => {
        if (latestProgress.get(key) !== mine) return;      // a newer value is queued behind us
        try { await call('updateProgress', [type, batch, percent]); }
        catch (err) { warn({ key, err: err.message }, 'audit progress update not delivered'); }
      });
    },
    releaseLock(type, batch) {
      const key = keyOf(type, batch);
      latestProgress.delete(key);                          // queued progress must not land after release
      enqueue(key, async () => {
        for (let attempt = 1; attempt <= releaseAttempts; attempt += 1) {
          try { await call('releaseLock', [type, batch]); return; }
          catch (err) {
            if (attempt === releaseAttempts) warn({ key, err: err.message }, 'audit lock release failed - lock may be stale');
            else await new Promise((r) => setTimeout(r, retryDelayMs));
          }
        }
      });
    },
    async flush() {
      while (chains.size) await Promise.all([...chains.values()]);
    },
  };
}

// Transport: POST to the realtime process on loopback, authenticated with the internal key.
function httpSender({ baseUrl, key, timeoutMs = 10000, fetchImpl = fetch }) {
  return async (op) => {
    const res = await fetchImpl(`${baseUrl}/internal/audit-manager`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-key': key },
      body: JSON.stringify(op),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`realtime audit-manager HTTP ${res.status}`);
    return res.json();
  };
}

module.exports = { createAuditManagerClient, httpSender };
