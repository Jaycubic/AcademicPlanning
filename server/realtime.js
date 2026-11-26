'use strict';
// ACPrealtime: the single owner of Socket.IO + Yjs + AuditManager when the API runs as a cluster.
// Loads only what sockets need (not the 94 route files). Listens on 127.0.0.1 only: browsers reach it
// through the API port (/socket.io is proxied by every ACP_ROLE=api instance).
//   ACP_ROLE is forced to "realtime" for this entry. Port: REALTIME_PORT (default 5051).
process.env.ACP_ROLE = 'realtime';
require('dotenv').config({ path: require('path').join(__dirname, '.env') });

const http = require('http');
const express = require('express');
const logger = require('./utils/logger');
const { sequelize } = require('./models');
const { setupSocket } = require('./socket');
const { getAuditManager } = require('./utils/AuditManager');
const { auditManagerRouter } = require('./realtime/auditManagerRoutes');
const { createShutdown } = require('./runtime/shutdown');

const app = express();
app.disable('x-powered-by');
app.get('/healthz', (req, res) => res.json({ ok: true, role: 'realtime' }));
app.use(auditManagerRouter({
  getManager: getAuditManager,
  key: process.env.REALTIME_INTERNAL_KEY || process.env.INTERNAL_API_KEY,
}));

const server = http.createServer(app);
setupSocket(server);

const PORT = Number(process.env.REALTIME_PORT || 5051);
server.listen(PORT, '127.0.0.1', () => logger.info({ role: 'realtime', port: PORT }, 'Realtime (Socket.IO + Yjs) listening'));

createShutdown({
  getServer: () => server,
  resources: [{ name: 'postgres', close: () => sequelize.close() }],
  timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS) || 1500,
  log: logger,
}).install();
