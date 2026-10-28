// middleware/rateLimiter.js
//
// Rate limiting with graceful Redis fallback.
//
// Uses the SHARED Redis client from utils/redisClient.js instead of
// creating a duplicate connection.  If Redis is momentarily unavailable
// during startup, the rate limiter falls back to the in-memory store
// until the Redis connection is established.

'use strict';

const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const redisClient = require('../utils/redisClient');
const logger = require('../utils/logger');

// ── Build a RedisStore that tolerates a not-yet-connected client ────────
// `sendCommand` will throw if the client is not open yet.  We wrap it so
// that express-rate-limit falls back to the in-memory store until Redis
// is actually ready, instead of crashing the request pipeline.
function safeSendCommand(...args) {
  if (!redisClient.isOpen) {
    // Client not connected yet — throw so express-rate-limit uses its
    // built-in in-memory fallback for this request.
    throw new Error('Redis not connected yet');
  }
  return redisClient.sendCommand(args);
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
  standardHeaders: false, // hide RateLimit-* headers from clients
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

module.exports = { globalLimiter, authLimiter, strictLimiter };
