// OTP rules: one code per 30 s, a code is only saved once the email actually left, second-factor steps need
// the step before them, and the admin-only authenticator fallback needs proof that the password was accepted.
const test = require('node:test');
const assert = require('node:assert');
const speakeasy = require('speakeasy');
const { createOtpPolicy, sendThenSave, RESEND_COOLDOWN_SECONDS, HOURLY_SEND_CAP } = require('../service/auth/otpPolicy');
const { createAuthenticatorFallback } = require('../service/auth/authenticatorFallback');
const { deliver } = require('../service/mail/secureMailer');

function fakeRedis() {
  const store = new Map();
  let now = 0;
  const live = (k) => { const e = store.get(k); if (e && e.exp !== null && e.exp <= now) store.delete(k); return store.get(k); };
  return {
    tick(s) { now += s; },
    async set(k, v, o = {}) { if (o.NX && live(k)) return null; store.set(k, { v: String(v), exp: o.EX ? now + o.EX : null }); return 'OK'; },
    async get(k) { return live(k)?.v ?? null; },
    async exists(k) { return live(k) ? 1 : 0; },
    async del(k) { return store.delete(k) ? 1 : 0; },
    async ttl(k) { const e = live(k); return e ? (e.exp === null ? -1 : e.exp - now) : -2; },
    async incr(k) { const e = live(k); const v = Number(e?.v || 0) + 1; store.set(k, { v: String(v), exp: e?.exp ?? null }); return v; },
    async expire(k, s) { const e = live(k); if (e) e.exp = now + s; return 1; },
  };
}

test('a second code within 30 seconds is refused with the seconds left', async () => {
  const r = fakeRedis(); const p = createOtpPolicy(r);
  assert.strictEqual(RESEND_COOLDOWN_SECONDS, 30);
  assert.deepStrictEqual(await p.reserve(7), { ok: true });
  r.tick(12);
  assert.deepStrictEqual(await p.reserve(7), { ok: false, retryAfter: 18 });
  r.tick(18);
  assert.deepStrictEqual(await p.reserve(7), { ok: true });
});

test('releasing a slot (failed send or successful sign-in) allows an immediate new code', async () => {
  const p = createOtpPolicy(fakeRedis());
  await p.reserve(7); await p.release(7);
  assert.deepStrictEqual(await p.reserve(7), { ok: true });
});

test('no more than the hourly cap of codes per account', async () => {
  const r = fakeRedis(); const p = createOtpPolicy(r);
  for (let i = 0; i < HOURLY_SEND_CAP; i++) { assert.strictEqual((await p.reserve(7)).ok, true); r.tick(31); }
  const blocked = await p.reserve(7);
  assert.strictEqual(blocked.ok, false);
  assert.ok(blocked.retryAfter > 30);
});

test('the new code replaces the old one only after the email was sent', async () => {
  const saved = [];
  const failed = await sendThenSave({ send: async () => ({ ok: false, problem: { code: 'MAIL_BUSY' } }), save: async () => saved.push(1) });
  assert.strictEqual(failed.ok, false);
  assert.strictEqual(saved.length, 0);
  const sent = await sendThenSave({ send: async () => ({ ok: true }), save: async () => saved.push(1) });
  assert.strictEqual(sent.ok, true);
  assert.strictEqual(saved.length, 1);
});

const transport = (results) => { const calls = []; return { calls, async sendMail(m) { calls.push(m); const r = results.shift(); if (r) throw r; return {}; } }; };
const busy = { responseCode: 454, message: '454 busy' };
const badLogin = { code: 'EAUTH', responseCode: 535, message: '535' };
const badAddress = { code: 'EENVELOPE', responseCode: 550, message: '550' };
const noWait = async () => {};

test('a passing fault is retried once', async () => {
  const primary = transport([busy]);
  await deliver({ to: 'a@x.test' }, { primary, wait: noWait });
  assert.strictEqual(primary.calls.length, 2);
});

test('a refused sending account falls over to the backup sender', async () => {
  const primary = transport([badLogin]); const backup = transport([]);
  await deliver({ to: 'a@x.test', from: '"FLAME AMS" <main@x.test>' }, { primary, backup, backupUser: 'spare@x.test', wait: noWait });
  assert.strictEqual(primary.calls.length, 1);
  assert.strictEqual(backup.calls[0].from, '"FLAME AMS" <spare@x.test>');
});

test('a rejected recipient is neither retried nor sent through the backup', async () => {
  const primary = transport([badAddress]); const backup = transport([]);
  await assert.rejects(deliver({ to: 'a@x.test' }, { primary, backup, backupUser: 's@x.test', wait: noWait }));
  assert.strictEqual(primary.calls.length, 1);
  assert.strictEqual(backup.calls.length, 0);
});

const secret = speakeasy.generateSecret({ length: 20 }).base32;
const codeFor = (s) => speakeasy.totp({ secret: s, encoding: 'base32' });
const admin = { id: 1, is_active: true, two_fa_setup: true, two_fa_secret: secret };
const setup = (user = admin, roleName = 'admin') => {
  const redis = fakeRedis();
  return { redis, f: createAuthenticatorFallback({ redis, findUser: async () => user, findRoleName: async () => roleName }) };
};

test('only an active admin with an authenticator is offered the fallback', async () => {
  assert.ok((await setup().f.offer(admin, 'admin')).fallbackTicket);
  assert.deepStrictEqual(await setup().f.offer(admin, 'SportsFaculty'), {});
  assert.deepStrictEqual(await setup().f.offer({ ...admin, two_fa_setup: false }, 'admin'), {});
  assert.deepStrictEqual(await setup().f.offer({ ...admin, is_active: false }, 'admin'), {});
});

test('a valid ticket plus app code signs the admin in, once', async () => {
  const { f } = setup();
  const { fallbackTicket } = await f.offer(admin, 'admin');
  const ok = await f.verify(fallbackTicket, codeFor(secret));
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.user.id, 1);
  assert.strictEqual((await f.verify(fallbackTicket, codeFor(secret))).ok, false);
});

test('no ticket, no entry - even with a correct app code', async () => {
  const r = await setup().f.verify('made-up', codeFor(secret));
  assert.deepStrictEqual([r.ok, r.status], [false, 401]);
});

test('five wrong codes lock the fallback', async () => {
  const { f } = setup();
  const { fallbackTicket } = await f.offer(admin, 'admin');
  for (let i = 0; i < 5; i++) assert.strictEqual((await f.verify(fallbackTicket, '000000x')).status, 401);
  assert.strictEqual((await f.verify(fallbackTicket, codeFor(secret))).status, 403);
});

test('a role or account change after the password step is honoured', async () => {
  const redis = fakeRedis(); let role = 'admin';
  const f = createAuthenticatorFallback({ redis, findUser: async () => admin, findRoleName: async () => role });
  const { fallbackTicket } = await f.offer(admin, 'admin');
  role = 'Faculty';
  assert.strictEqual((await f.verify(fallbackTicket, codeFor(secret))).ok, false);
});

test('a second-factor step is only open after the step before it', async () => {
  const p = createOtpPolicy(fakeRedis());
  assert.strictEqual(await p.stepIsOpen('2fa', 7), false);
  await p.openStep('2fa', 7);
  assert.strictEqual(await p.stepIsOpen('2fa', 7), true);
  await p.closeStep('2fa', 7);
  assert.strictEqual(await p.stepIsOpen('2fa', 7), false);
});
