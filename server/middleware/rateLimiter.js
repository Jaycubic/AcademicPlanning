// middleware/rateLimiter.js
const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const { createClient } = require('redis');
const logger = require('../utils/logger');

// ── Redis client for rate-limit store ──────────────────────────────
const redisClient = createClient({
  url: `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || '6379'}`,
  password: process.env.REDIS_PASSWORD || undefined,
  socket: {
    // Never permanently close — return an Error would kill the client forever.
    reconnectStrategy: (retries) => {
      const delay = Math.min(retries * 200, 5000);
      if (retries % 5 === 0) {
        logger.warn({ retries, delay }, 'Rate-limit Redis reconnecting...');
      }
      return delay;
    },
  },
});

redisClient.on('error', (err) => logger.error(err, 'Rate-limit Redis error'));
redisClient.connect().catch((err) =>
  logger.error(err, 'Failed to connect rate-limit Redis client')
);

// ── Shared 429 handler ─────────────────────────────────────────────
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

// ── Tier 1 – Global (every route) ─────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 2000,
  standardHeaders: false, // hide RateLimit-* headers from clients
  legacyHeaders: false,
  store: new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:global:',
  }),
  message: 'Too many requests, please try again later.',
  handler,
});

// ── Tier 2 – Auth endpoints ────────────────────────────────────────
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: false,
  legacyHeaders: false,
  store: new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:auth:',
  }),
  message: 'Too many authentication attempts, please try again later.',
  handler,
});

// ── Tier 3 – Strict (forgot-password, resend-code) ────────────────
const strictLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: false,
  legacyHeaders: false,
  store: new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:strict:',
  }),
  message: 'Too many requests for this action, please try again later.',
  handler,
});

module.exports = { globalLimiter, authLimiter, strictLimiter };
