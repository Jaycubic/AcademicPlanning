// server/utils/redisClient.js
//
// Singleton Redis client for caching, rate limiting, cron sync keys, etc.
//
// ── Design decisions ────────────────────────────────────────────────────────
// 1. ONE connection, shared by every file that `require('../utils/redisClient')`.
// 2. `connectTimeout: 10_000` — gives Redis headroom on a busy PM2 restart.
// 3. `connect()` is called eagerly and its promise is exported as `whenReady`
//    so that consumers (like rate-limit-redis) can await it before issuing
//    commands.  The promise never rejects — reconnectStrategy handles retries.
// 4. Errors during the first connection attempt are logged at WARN, not ERROR,
//    because reconnectStrategy will retry immediately and succeed.
// 5. `reconnectStrategy` retries forever with exponential backoff capped at 5s.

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
redisClient.on('error', (err) => {
  if (!isConnected) {
    logger.warn({ err: err.message }, 'Redis initial connection attempt failed — will retry');
  } else {
    logger.error(err, 'Redis Client Error');
  }
});

// Ensure eviction policy is 'noeviction' (required by BullMQ queues)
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

// 'end' fires when the client is cleanly closed (e.g. quit/disconnect).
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
      logger.warn({ err: err.message }, 'Redis reconnect after end event deferred to reconnectStrategy');
    }
  }, 1000);
});

// ── Eager connect — expose the promise so consumers can await it ──────────
// `whenReady` resolves once the first successful connection is made.
// If connect() rejects (timeout), reconnectStrategy keeps retrying and
// `whenReady` still resolves once the 'connect' event fires.
const whenReady = new Promise((resolve) => {
  redisClient.on('connect', resolve);  // fires on first successful connection
});

// Kick off the connection immediately.
redisClient.connect().catch((err) => {
  // reconnectStrategy is already active — it will keep retrying.
  logger.warn({ err: err.message }, 'Redis initial connect deferred to reconnectStrategy');
});

module.exports = redisClient;
module.exports.whenReady = whenReady;
