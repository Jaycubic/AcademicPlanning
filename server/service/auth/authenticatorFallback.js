// Admin-only second way in when the emailed code cannot be used: password first, then an authenticator-app code.
// The ticket handed out after a correct password is the proof of that first step.
const crypto = require('crypto');
const speakeasy = require('speakeasy');

const TICKET_SECONDS = 600;
const MAX_ATTEMPTS = 5;
const LOCK_SECONDS = 7200;

const eligible = (user, roleName) =>
  Boolean(user && roleName === 'admin' && user.is_active !== false && user.two_fa_setup && user.two_fa_secret);

const checkTotp = (secret, code) =>
  speakeasy.totp.verify({ secret, encoding: 'base32', token: String(code || ''), window: 1 });

function createAuthenticatorFallback({ redis, findUser, findRoleName }) {
  const ticketKey = (t) => `otp:ticket:${t}`;
  const refused = (status, message) => ({ ok: false, status, message });

  return {
    /** Call only after the password has been accepted. Returns {} for anyone who may not use the fallback. */
    async offer(user, roleName) {
      if (!eligible(user, roleName)) return {};
      const fallbackTicket = crypto.randomBytes(32).toString('hex');
      await redis.set(ticketKey(fallbackTicket), String(user.id), { EX: TICKET_SECONDS });
      return { authenticatorAvailable: true, fallbackTicket };
    },

    async verify(ticket, code) {
      const userId = ticket ? await redis.get(ticketKey(ticket)) : null;
      if (!userId) return refused(401, 'This sign-in attempt has expired. Please enter your password again.');
      const lockKey = `lock:2fa:${userId}`;
      if (await redis.exists(lockKey)) return refused(403, 'Too many failed attempts. Please try again in 2 hours.');
      const user = await findUser(userId);
      const roleName = user ? await findRoleName(user) : null;
      if (!eligible(user, roleName)) return refused(403, 'The authenticator sign-in is not available for this account.');
      const attemptKey = `attempt:2fa:${userId}`;
      if (!checkTotp(user.two_fa_secret, code)) {
        const attempts = await redis.incr(attemptKey);
        if (attempts === 1) await redis.expire(attemptKey, 3600);
        if (attempts >= MAX_ATTEMPTS) {
          await redis.set(lockKey, 'locked', { EX: LOCK_SECONDS });
          await redis.del(attemptKey);
        }
        return refused(401, 'Invalid authenticator code');
      }
      // An app code is good for one sign-in only.
      const fresh = await redis.set(`otp:totp-used:${userId}:${code}`, '1', { NX: true, EX: 90 });
      if (!fresh) return refused(401, 'That code was already used. Wait for the next one.');
      await redis.del(ticketKey(ticket));
      await redis.del(attemptKey);
      return { ok: true, user, roleName };
    },
  };
}

module.exports = { createAuthenticatorFallback, checkTotp };
