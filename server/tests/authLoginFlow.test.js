// The real auth controller with the database, Redis and mail server replaced: checks the wiring of the
// cooldown, send-then-save, deactivated accounts, the second-factor gate and the admin authenticator fallback.
const test = require('node:test');
const assert = require('node:assert');
const bcrypt = require('bcrypt');
const speakeasy = require('speakeasy');

const stub = (id, exports) => { const file = require.resolve(id); require.cache[file] = { id: file, filename: file, loaded: true, exports }; };
const store = new Map();
const redis = {
  async set(k, v, o = {}) { if (o.NX && store.has(k)) return null; store.set(k, String(v)); return 'OK'; },
  async get(k) { return store.get(k) ?? null; },
  async exists(k) { return store.has(k) ? 1 : 0; },
  async del(k) { return store.delete(k) ? 1 : 0; },
  async ttl() { return 25; },
  async incr(k) { const v = Number(store.get(k) || 0) + 1; store.set(k, String(v)); return v; },
  async expire() { return 1; },
};
let user; let mailFails; const sent = [];
const secret = speakeasy.generateSecret({ length: 20 }).base32;
const makeUser = async (extra = {}) => ({
  id: 1, email: 'admin@example.test', username: 'Admin', role_id: 1, is_active: true, password: await bcrypt.hash('Passw0rd!', 4),
  two_fa_setup: true, two_fa_secret: secret, verification_token: null, token_expires: null,
  async update(v) { Object.assign(this, v); }, ...extra,
});
stub('../models', { User: { findByPk: async () => user, findOne: async () => user }, Role: { findByPk: async () => ({ name: 'admin' }) }, RoleSetting: { findOne: async () => null } });
stub('../utils/redisClient', redis);
stub('../security/tokenIssuer', { defaultIssuer: () => ({ issueLoginSession: async () => ({ encryptedToken: 't', exp: Math.floor(Date.now() / 1000) + 60, refreshToken: 'r' }) }) });
stub('../security/sessionRegistry', { defaultRegistry: () => ({}) });
require('nodemailer').createTransport = () => ({ async sendMail(m) { if (mailFails) throw { code: 'EENVELOPE', responseCode: 550, message: '550' }; sent.push(m); } });
const auth = require('../modules/people/controllers/authController');

const call = async (fn, body) => {
  const res = { code: 200, body: null, cookies: [], status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, cookie(n) { this.cookies.push(n); } };
  await auth[fn]({ body, cookies: {}, headers: {}, user: { userId: 1 } }, res);
  return res;
};
const fresh = async (extra) => { store.clear(); sent.length = 0; mailFails = false; user = await makeUser(extra); };
const login = () => call('login', { email: user.email, password: 'Passw0rd!' });

test('login sends one code, saves it and offers the admin fallback', async () => {
  await fresh();
  const r = await login();
  assert.deepStrictEqual([r.code, r.body.message, r.body.resendAfter, r.body.authenticatorAvailable], [200, 'verify', 30, true]);
  assert.strictEqual(sent.length, 1);
  assert.ok(user.verification_token);
});

test('signing in again within the cooldown sends nothing new and keeps the code', async () => {
  await fresh(); await login(); const first = user.verification_token;
  const r = await login();
  assert.deepStrictEqual([r.body.message, r.body.resendAfter], ['verify', 25]);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(user.verification_token, first);
});

test('resend inside the cooldown is refused with the wait time', async () => {
  await fresh(); await login();
  const r = await call('resendVerificationCode', { userId: 1 });
  assert.deepStrictEqual([r.code, r.body.retryAfter], [429, 25]);
});

test('a failed send keeps the earlier code, explains itself and still offers the authenticator', async () => {
  await fresh({ verification_token: 'earlier', token_expires: new Date(Date.now() + 60000) });
  mailFails = true;
  const r = await login();
  assert.strictEqual(r.code, 500);
  assert.match(r.body.message, /system is working/i);
  assert.ok(r.body.fallbackTicket);
  assert.strictEqual(user.verification_token, 'earlier');
});

test('a deactivated account gets no code', async () => {
  await fresh({ is_active: false });
  assert.strictEqual((await login()).code, 401);
  assert.strictEqual((await call('resendVerificationCode', { userId: 1 })).code, 403);
  assert.strictEqual(sent.length, 0);
});

test('verify-2fa cannot be used without the earlier steps', async () => {
  await fresh();
  const r = await call('verify2FA', { userId: 1, code: speakeasy.totp({ secret, encoding: 'base32' }) });
  assert.strictEqual(r.code, 401);
  assert.strictEqual(r.cookies.length, 0);
});

test('password plus authenticator signs an admin in when the email fails', async () => {
  await fresh(); mailFails = true;
  const { body } = await login();
  const r = await call('verifyAuthenticatorFallback', { ticket: body.fallbackTicket, code: speakeasy.totp({ secret, encoding: 'base32' }) });
  assert.deepStrictEqual([r.code, r.body.message], [200, 'success']);
  assert.deepStrictEqual(r.cookies, ['refreshToken', 'accessToken']);
});

test('enrolling an authenticator needs the password again', async () => {
  await fresh({ two_fa_setup: false, two_fa_secret: null });
  assert.strictEqual((await call('authenticatorSetup', { password: 'wrong' })).code, 401);
  const s = await call('authenticatorSetup', { password: 'Passw0rd!' });
  const done = await call('authenticatorConfirm', { code: speakeasy.totp({ secret: s.body.secret, encoding: 'base32' }) });
  assert.strictEqual(done.body.configured, true);
  assert.strictEqual(user.two_fa_setup, true);
});

// The fallback must stay usable when someone has just used up their resend allowance.
test('the authenticator routes have their own rate limit, not the resend one', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const routes = fs.readFileSync(path.join(__dirname, '..', 'modules/people/routes/authRoutes.js'), 'utf8');
  const lines = routes.split(/\r?\n/).filter((l) => /router\.post\('\/(verify-authenticator|authenticator\/setup)'/.test(l));
  assert.strictEqual(lines.length, 2);
  for (const line of lines) {
    assert.ok(line.includes('authenticatorLimiter'), line);
    assert.ok(!line.includes('strictLimiter'), line);
  }
});
