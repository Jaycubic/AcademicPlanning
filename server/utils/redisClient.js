// server/utils/redisClient.js
//
// Singleton Redis client for caching, rate limiting, cron sync keys, etc.
//
// ── Design decisions ────────────────────────────────────────────────────────
// 1. ONE connection, shared by every file that `require('../utils/redisClient')`.
//    The old `middleware/rateLimiter.js` created its own duplicate — removed.
// 2. `connectTimeout: 10_000` — gives Redis plenty of headroom on a busy
//    PM2 restart where Postgres + MySQL + Redis all restart together.
// 3. `lazyConnect: true` equivalent — we call `connect()` via `setImmediate`
//    so the event loop is free and other modules can finish loading first.
//    This avoids the race that caused the old `ConnectionTimeoutError` spam.
// 4. Errors during the first connection attempt are logged at WARN, not ERROR,
//    because `reconnectStrategy` will retry immediately and succeed.
// 5. `reconnectStrategy` retries forever with exponential backoff capped at 5s.
//    Only log every 5th retry to avoid flooding the log with reconnecting msgs.

const redis = require('redis');
const logger = require('./logger');
require('dotenv').config();

const REDIS_URL = `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || '6379'}`;

const redisClient = redis.createClient({
  url: REDIS_URL,
  password: process.env.REDIS_PASSWORD || undefined,
  socket: {
    connectTimeout: 10_000,  // 10 s — generous for a loopback connection
    reconnectStrategy: (retries) => {
      const delay = Math.min(retries * 200, 5000);
      if (retries % 5 === 0) {
        logger.warn({ retries, delay }, 'Redis reconnecting...');
      }
      return delay;
    },
  },
});

let isConnected = false;

// ── Error handler ─────────────────────────────────────────────────────────
// During the initial connection race the first error is almost always a
// transient timeout that heals within milliseconds.  Log it at WARN so it
// does not trigger alert dashboards; genuine long-lived errors will still
// surface because reconnectStrategy keeps retrying and logging every 5th.
redisClient.on('error', (err) => {
  if (!isConnected) {
    // First-ever connection has not succeeded yet — this is the startup race.
    logger.warn({ err: err.message }, 'Redis initial connection attempt failed — will retry');
  } else {
    logger.error(err, 'Redis Client Error');
  }
});

// Ensure eviction policy is 'noeviction' (required by BullMQ queues to prevent job loss)
async function ensureNoEvictionPolicy() {
  try {
    const policy = await redisClient.configGet('maxmemory-policy');
    const current = policy && (policy['maxmemory-policy'] || policy.maxmemory_policy);
    if (current && current !== 'noeviction') {
      await redisClient.configSet('maxmemory-policy', 'noeviction');
      logger.info({ previous: current, current: 'noeviction' }, 'Updated Redis maxmemory-policy to noeviction for BullMQ');
    }
  } catch (err) {
    logger.debug({ err: err.message }, 'Could not auto-set Redis maxmemory-policy via CONFIG SET');
  }
}

redisClient.on('connect', () => {
  isConnected = true;
  logger.info('Redis Client Connected');
  ensureNoEvictionPolicy();
});

redisClient.on('reconnecting', () => {
  logger.warn('Redis Client Reconnecting');
});

// 'end' fires when the client is cleanly closed (e.g. quit/disconnect called).
// Re-open automatically so cron jobs never hit a permanently-dead client.
redisClient.on('end', () => {
  logger.warn('Redis Client connection ended — reconnecting...');
  isConnected = false;
  setTimeout(async () => {
    try {
      if (!redisClient.isOpen) {
        await redisClient.connect();
      }
    } catch (err) {
      // reconnectStrategy will keep retrying — no need to crash
      logger.warn({ err: err.message }, 'Redis reconnect after end event deferred to reconnectStrategy');
    }
  }, 1000);
});

// ── Deferred initial connect ──────────────────────────────────────────────
// Wait one event-loop tick so all `require()` calls finish loading first.
// This prevents the old race where 7 modules all tried to connect
// simultaneously during the synchronous require() phase.
setImmediate(async () => {
  try {
    if (!redisClient.isOpen) {
      await redisClient.connect();
    }
  } catch (err) {
    // reconnectStrategy is already active — it will keep retrying.
    logger.warn({ err: err.message }, 'Redis initial connect deferred to reconnectStrategy');
  }
});

module.exports = redisClient;
