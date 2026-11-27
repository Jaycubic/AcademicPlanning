'use strict';
// Add/Drop (and other registration writes) must rebuild attendance within seconds, not wait for the cron.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createSyncCoalescer, publishSyncRequest, subscribeSyncRequests, CHANNEL,
} = require('../../service/attendanceSyncTrigger');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = { warn() {}, error() {}, info() {} };

test('a burst of requests runs the sync once', async () => {
  let runs = 0;
  const c = createSyncCoalescer({ run: async () => { runs++; }, debounceMs: 30, log: quiet });
  for (let i = 0; i < 5; i++) c.request();
  await c.idle();
  assert.equal(runs, 1);
});

test('a request that arrives during a run triggers exactly one follow-up run', async () => {
  let runs = 0, release;
  const gate = new Promise((r) => { release = r; });
  const c = createSyncCoalescer({
    run: async () => { runs++; if (runs === 1) await gate; }, debounceMs: 10, log: quiet,
  });
  c.request();
  await sleep(40);                       // first run started and is blocked
  c.request(); c.request();              // two more while it runs
  release();
  await c.idle();
  assert.equal(runs, 2);
});

test('waits while the cron run is busy, then runs', async () => {
  let busy = true, ran = false;
  const c = createSyncCoalescer({ run: async () => { ran = true; }, isBusy: () => busy, debounceMs: 5, pollMs: 10, log: quiet });
  c.request();
  await sleep(60);
  assert.equal(ran, false, 'must not overlap a running rebuild');
  busy = false;
  await c.idle();
  assert.equal(ran, true);
});

test('a failing run does not stop later runs', async () => {
  let runs = 0;
  const c = createSyncCoalescer({ run: async () => { runs++; if (runs === 1) throw new Error('boom'); }, debounceMs: 5, log: quiet });
  c.request(); await c.idle();
  c.request(); await c.idle();
  assert.equal(runs, 2);
});

test('publishSyncRequest publishes on the channel and never throws', async () => {
  const sent = [];
  await publishSyncRequest({ publish: async (ch, msg) => sent.push([ch, msg]) });
  assert.equal(sent[0][0], CHANNEL);
  await publishSyncRequest({ publish: async () => { throw new Error('redis down'); } }, quiet);   // must not reject
});

test('subscribeSyncRequests duplicates the connection, subscribes, and calls back per message', async () => {
  let handler, connected = false, subscribed;
  const dup = {
    on() {}, connect: async () => { connected = true; },
    subscribe: async (ch, fn) => { subscribed = ch; handler = fn; }, quit: async () => {},
  };
  let n = 0;
  const stop = await subscribeSyncRequests({ duplicate: () => dup }, () => { n++; }, quiet);
  assert.ok(connected);
  assert.equal(subscribed, CHANNEL);
  handler('x'); handler('y');
  assert.equal(n, 2);
  await stop();
});
