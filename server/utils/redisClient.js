// server/utils/redisClient.js
const redis = require('redis');
const logger = require('./logger');
require('dotenv').config();

// Create a single client instance
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || '6379'}`,
  password: process.env.REDIS_PASSWORD || undefined,
  // Add reasonable reconnection strategy
  socket: {
    reconnectStrategy: (retries) => {
      if (retries > 10) {
        logger.error('Redis connection failed after 10 retries, giving up.');
        return new Error('Redis connection failed');
      }
      return Math.min(retries * 100, 3000);
    }
  }
});

let isConnected = false;

redisClient.on('error', (err) => {
  logger.error(err, 'Redis Client Error');
});

redisClient.on('connect', () => {
  if (!isConnected) {
    logger.info('Redis Client Connected');
    isConnected = true;
  }
});

redisClient.on('reconnecting', () => {
    logger.warn('Redis Client Reconnecting');
});

redisClient.on('end', () => {
    logger.info('Redis Client Disconnected');
    isConnected = false;
});

// Initial connect
(async () => {
    try {
        if (!redisClient.isOpen) {
            await redisClient.connect();
        }
    } catch (err) {
        logger.error(err, 'Failed to connect to Redis on startup');
    }
})();

module.exports = redisClient;
