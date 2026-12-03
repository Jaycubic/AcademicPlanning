// Rules for emailed sign-in codes: how often one may be sent, when it is saved, and which step may follow which.
const RESEND_COOLDOWN_SECONDS = 30;
const HOURLY_SEND_CAP = 10;
const STEP_SECONDS = 600; // same lifetime as an emailed code

function createOtpPolicy(redis) {
  const cooldownKey = (userId) => `otp:cooldown:${userId}`;
  const countKey = (userId) => `otp:sent:${userId}`;
  const stepKey = (step, userId) => `otp:step:${step}:${userId}`;

  return {
    /** Claim the right to send one code now. */
    async reserve(userId) {
      const claimed = await redis.set(cooldownKey(userId), '1', { NX: true, EX: RESEND_COOLDOWN_SECONDS });
      if (!claimed) {
        return { ok: false, retryAfter: Math.max(1, await redis.ttl(cooldownKey(userId))) };
      }
      const sent = await redis.incr(countKey(userId));
      if (sent === 1) await redis.expire(countKey(userId), 3600);
      if (sent > HOURLY_SEND_CAP) {
        return { ok: false, retryAfter: Math.max(1, await redis.ttl(countKey(userId))) };
      }
      return { ok: true };
    },
    /** Give the slot back: the send failed, or the code has been used. */
    async release(userId) {
      await redis.del(cooldownKey(userId));
    },
    async openStep(step, userId) {
      await redis.set(stepKey(step, userId), '1', { EX: STEP_SECONDS });
    },
    async stepIsOpen(step, userId) {
      return Boolean(await redis.exists(stepKey(step, userId)));
    },
    async closeStep(step, userId) {
      await redis.del(stepKey(step, userId));
    },
  };
}

/** Send first, save second: a failed send must not cancel a code the user already holds. */
async function sendThenSave({ send, save }) {
  const mail = await send();
  if (mail.ok) await save();
  return mail;
}

module.exports = { createOtpPolicy, sendThenSave, RESEND_COOLDOWN_SECONDS, HOURLY_SEND_CAP };
