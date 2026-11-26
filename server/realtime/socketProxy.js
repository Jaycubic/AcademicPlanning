'use strict';
// ACP_ROLE=api: forward /socket.io (HTTP long-poll and WebSocket upgrade) to the realtime process.
// It runs BELOW Express, where engine.io used to intercept these requests, so no Express middleware
// (rate limits, maintenance gate, body parsers) sees socket traffic - same as the single process.
const httpProxy = require('http-proxy');
const logger = require('../utils/logger');

const isSocketPath = (url = '') => url === '/socket.io' || url.startsWith('/socket.io/') || url.startsWith('/socket.io?');

function createSocketProxy({ target, log } = {}) {
  const warn = log || ((obj, msg) => logger.warn(obj, msg));
  const proxy = httpProxy.createProxyServer({ target, ws: true, xfwd: true });
  proxy.on('error', (err, req, resOrSocket) => {
    warn({ err: err.message, url: req && req.url }, 'realtime proxy error');
    if (resOrSocket && typeof resOrSocket.writeHead === 'function') {
      if (!resOrSocket.headersSent) resOrSocket.writeHead(502, { 'content-type': 'text/plain' });
      resOrSocket.end('realtime unavailable');
    } else if (resOrSocket && typeof resOrSocket.destroy === 'function') {
      resOrSocket.destroy();
    }
  });
  return {
    wrap(handler) {
      return (req, res) => (isSocketPath(req.url) ? proxy.web(req, res) : handler(req, res));
    },
    upgrade(req, socket, head) {
      if (isSocketPath(req.url)) proxy.ws(req, socket, head);
      else socket.destroy();
    },
  };
}

module.exports = { createSocketProxy, isSocketPath };
