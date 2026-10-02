// server/utils/redisClient.js
const redis = require('redis');
const logger = require('./logger');
require('dotenv').config();

const REDIS_URL = `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || '6379'}`;

// Create a single client instance
const redisClient = redis.createClient({
  url: REDIS_URL,
  password: process.env.REDIS_PASSWORD || undefined,
  socket: {
    // Never permanently close the client.
    // Retry with exponential backoff capped at 5 s.
    // Returning an Error would mark the client as closed forever — avoid that.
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

redisClient.on('error', (err) => {
  logger.error(err, 'Redis Client Error');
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
  logger.info('Redis Client Connected');
  isConnected = true;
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
        await ensureNoEvictionPolicy();
      }
    } catch (err) {
      logger.error(err, 'Redis Client failed to reconnect after end event');
    }
  }, 1000);
});

// Initial connect
(async () => {
  try {
    if (!redisClient.isOpen) {
      await redisClient.connect();
      await ensureNoEvictionPolicy();
    }
  } catch (err) {
    logger.error(err, 'Failed to connect to Redis on startup');
  }
})();

module.exports = redisClient;
