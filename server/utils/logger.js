// server/utils/logger.js
const pino = require('pino');
const pinoElastic = require('pino-elasticsearch');

// pino-pretty formats every line synchronously on the main thread (CPU heavy under load).
// LOG_PRETTY=false switches console output to raw JSON lines (what log shippers want).
// Default is unchanged (pretty) so existing log readers keep working.
const prettyConsole = process.env.LOG_PRETTY !== 'false';
const streams = [
  {
    level: 'info',
    stream: prettyConsole
      ? require('pino-pretty')({
        colorize: true,
        translateTime: 'SYS:standard',
        ignore: 'pid,hostname',
      })
      : process.stdout,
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
