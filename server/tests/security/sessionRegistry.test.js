'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSessionRegistry } = require('../../security/sessionRegistry');

function fakeRedis() {
  const kv = new Map(); const lists = new Map();
  return {
    kv, lists,
    async get(k) { return kv.has(k) ? kv.get(k) : null; },
    async set(k, v) { kv.set(k, v); return 'OK'; },
    async del(k) { return kv.delete(k) ? 1 : 0; },
    async expire() { return 1; },
    async lPush(k, v) { const l = lists.get(k) || []; l.unshift(v); lists.set(k, l); return l.length; },
    async lTrim(k, a, b) { lists.set(k, (lists.get(k) || []).slice(a, b + 1)); },
    async lRange(k, a, b) { return (lists.get(k) || []).slice(a, b + 1); },
  };
}
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';
const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15';
const laptop = { deviceId: 'laptop-device-0001', userAgent: CHROME, ip: '203.0.113.10' };
const desktop = { deviceId: 'desktop-device-0002', userAgent: SAFARI, ip: '198.51.100.20' };
const mk = (env = {}) => { const redis = fakeRedis(); let t = 1_000_000; const reg = createSessionRegistry({ redis, env, now: () => t, logger: { info() {}, warn() {}, debug() {} } }); return { reg, redis, tick: (ms) => { t += ms; } }; };

test('first login creates an active session with a random sid', async () => {
  const { reg } = mk();
  const { sid, replaced } = await reg.beginSession(7, 'staff', laptop);
  assert.match(sid, /^[0-9a-f]{32}$/);
  assert.equal(replaced, null);
  assert.equal((await reg.check(7, sid, 'staff')).active, true);
});

test('second login on another computer terminates the first session', async () => {
  const { reg } = mk();
  const a = await reg.beginSession(7, 'staff', laptop);
  const b = await reg.beginSession(7, 'staff', desktop);
  assert.notEqual(a.sid, b.sid);
  assert.equal(b.replaced.sid, a.sid);
  const oldCheck = await reg.check(7, a.sid, 'staff');
  assert.equal(oldCheck.active, false);
  assert.equal(oldCheck.code, 'SESSION_REPLACED');
  assert.equal((await reg.check(7, b.sid, 'staff')).active, true);
});

test('different users do not affect each other', async () => {
  const { reg } = mk();
  const a = await reg.beginSession(1, 'staff', laptop);
  await reg.beginSession(2, 'staff', desktop);
  assert.equal((await reg.check(1, a.sid, 'staff')).active, true);
});

test('legacy tokens without a sid are accepted (graceful rollout)', async () => {
  const { reg } = mk();
  await reg.beginSession(7, 'staff', laptop);
  assert.equal((await reg.check(7, undefined, 'staff')).active, true);
});

test('logout (endSession) of the current session invalidates it; stale sid cannot end the new one', async () => {
  const { reg } = mk();
  const a = await reg.beginSession(7, 'staff', laptop);
  const b = await reg.beginSession(7, 'staff', desktop);
  await reg.endSession(7, a.sid);               // stale device logging out must not kill b
  assert.equal((await reg.check(7, b.sid, 'staff')).active, true);
  await reg.endSession(7, b.sid);
  assert.equal((await reg.check(7, b.sid, 'staff')).active, false);
});

test('SINGLE_SESSION=off disables enforcement', async () => {
  const { reg } = mk({ SINGLE_SESSION: 'off' });
  const a = await reg.beginSession(7, 'staff', laptop);
  await reg.beginSession(7, 'staff', desktop);
  assert.equal((await reg.check(7, a.sid, 'staff')).active, true);
});

test('SINGLE_SESSION_EXEMPT_ROLES lets shared kiosk roles keep concurrent sessions', async () => {
  const { reg } = mk({ SINGLE_SESSION_EXEMPT_ROLES: 'QueueCounter, Kiosk' });
  const a = await reg.beginSession(9, 'QueueCounter', laptop);
  await reg.beginSession(9, 'QueueCounter', desktop);
  assert.equal((await reg.check(9, a.sid, 'QueueCounter')).active, true);
});

test('session events are tracked (login, replaced) newest first and capped', async () => {
  const { reg } = mk();
  await reg.beginSession(7, 'staff', laptop);
  await reg.beginSession(7, 'staff', desktop);
  const ev = await reg.recentEvents(7);
  assert.equal(ev[0].type, 'session.replaced_previous');
  assert.ok(ev.some((e) => e.type === 'session.started'));
  assert.ok(ev.every((e) => e.at));
});

test('current() exposes device summary but never the raw device id or full UA', async () => {
  const { reg } = mk();
  await reg.beginSession(7, 'staff', laptop);
  const cur = await reg.current(7);
  assert.equal(cur.browser, 'chrome'); assert.equal(cur.os, 'windows');
  assert.equal(cur.ipPrefix, '203.0.113.0/24');
  assert.ok(!JSON.stringify(cur).includes('laptop-device-0001'));
});

test('IP prefix change is flagged; blocked only when FINGERPRINT_BIND_IP=on', async () => {
  const soft = mk();
  const s = await soft.reg.beginSession(7, 'staff', laptop);
  const r1 = await soft.reg.check(7, s.sid, 'staff', { ip: '192.0.2.99' });
  assert.equal(r1.active, true); assert.equal(r1.ipChanged, true);
  const hard = mk({ FINGERPRINT_BIND_IP: 'on' });
  const h = await hard.reg.beginSession(7, 'staff', laptop);
  const r2 = await hard.reg.check(7, h.sid, 'staff', { ip: '192.0.2.99' });
  assert.equal(r2.active, false); assert.equal(r2.code, 'SESSION_IP_CHANGED');
});

test('lastSeen is touched at most once per minute', async () => {
  const { reg, redis, tick } = mk();
  const a = await reg.beginSession(7, 'staff', laptop);
  const first = JSON.parse(redis.kv.get('sess:user:7')).lastSeen;
  tick(10_000); await reg.check(7, a.sid, 'staff');
  assert.equal(JSON.parse(redis.kv.get('sess:user:7')).lastSeen, first);
  tick(61_000); await reg.check(7, a.sid, 'staff');
  assert.ok(JSON.parse(redis.kv.get('sess:user:7')).lastSeen > first);
});

test('Redis outage fails OPEN for legacy-safe behaviour but never throws', async () => {
  const redis = { get: async () => { throw new Error('down'); }, set: async () => { throw new Error('down'); }, lPush: async () => {}, lTrim: async () => {}, expire: async () => {} };
  const reg = createSessionRegistry({ redis, env: {}, logger: { info() {}, warn() {}, debug() {} } });
  const { sid } = await reg.beginSession(7, 'staff', laptop);   // does not throw
  assert.match(sid, /^[0-9a-f]{32}$/);
  assert.equal((await reg.check(7, sid, 'staff')).active, true);
});
