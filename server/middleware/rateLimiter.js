// middleware/rateLimiter.js
//
// Rate limiting with Redis-backed store.
//
// Uses the SHARED Redis client from utils/redisClient.js.
// `sendCommand` awaits `redisClient.whenReady` so that the RedisStore
// constructor can load its Lua scripts even though Redis may still be
// connecting when this module is first required.

'use strict';

const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const redisClient = require('../utils/redisClient');
const logger = require('../utils/logger');

// ── sendCommand that waits for the connection to be ready ───────────────
// RedisStore calls sendCommand() synchronously during `new RedisStore()`
// to load its Lua scripts.  Because it treats the return value as a
// Promise, we can return a promise that awaits the connection first.
function safeSendCommand(...args) {
  return redisClient.whenReady.then(() => redisClient.sendCommand(args));
}

// ── Shared 429 handler ─────────────────────────────────────────────────
const handler = (req, res, _next, options) => {
  const retryAfter = Math.ceil(options.windowMs / 1000);
  logger.warn(
    { ip: req.ip, path: req.originalUrl },
    `Rate limit exceeded (${options.message})`
  );
  res.status(429).json({
    message: options.message,
    retryAfter,
  });
};

// ── Tier 1 – Global (every route) ─────────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 2000,
  standardHeaders: false,
  legacyHeaders: false,
  store: new RedisStore({
    sendCommand: safeSendCommand,
    prefix: 'rl:global:',
  }),
  message: 'Too many requests, please try again later.',
  handler,
});

// ── Tier 2 – Auth endpoints ────────────────────────────────────────────
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: false,
  legacyHeaders: false,
  store: new RedisStore({
    sendCommand: safeSendCommand,
    prefix: 'rl:auth:',
  }),
  message: 'Too many authentication attempts, please try again later.',
  handler,
});

// ── Tier 3 – Strict (forgot-password, resend-code) ────────────────────
const strictLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: false,
  legacyHeaders: false,
  store: new RedisStore({
    sendCommand: safeSendCommand,
    prefix: 'rl:strict:',
  }),
  message: 'Too many requests for this action, please try again later.',
  handler,
});

// ── Admin authenticator sign-in: its own budget, so used-up resends do not block the fallback ──
const authenticatorLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: false,
  legacyHeaders: false,
  store: new RedisStore({
    sendCommand: safeSendCommand,
    prefix: 'rl:totp:',
  }),
  message: 'Too many authenticator attempts, please try again later.',
  handler,
});

module.exports = { globalLimiter, authLimiter, strictLimiter, authenticatorLimiter };
