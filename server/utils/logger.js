// server/utils/logger.js
const pino = require('pino');
const pinoElastic = require('pino-elasticsearch');

const streams = [
  // Console output with pretty printing
  {
    level: 'info',
    stream: require('pino-pretty')({
      colorize: true,
      translateTime: 'SYS:standard',
      ignore: 'pid,hostname',
    }),
  },
];

if (process.env.ELASTIC_NODE) {
  try {
    const streamToElastic = pinoElastic({
      index: process.env.ELASTIC_INDEX || 'node-logs',
      node: process.env.ELASTIC_NODE,
      esVersion: 7, // Default to 7, adjust if needed
      flushInterval: 500, // Faster flushing for lower latency
    });

    streams.push({
      level: 'info',
      stream: streamToElastic,
    });

    streamToElastic.on('error', (err) => {
      console.error('Pino Elasticsearch transport error:', err.message);
    });
  } catch (err) {
    console.error('Failed to initialize Pino Elasticsearch transport:', err.message);
  }
}

const logger = pino(
  {
    level: process.env.LOG_LEVEL || 'info',
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => {
        return { level: label.toUpperCase() };
      },
    },
  },
  pino.multistream(streams)
);

module.exports = logger;
