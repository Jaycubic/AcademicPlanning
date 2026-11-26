'use strict';
// Which parts of the backend this process runs (ACP_ROLE). See docs/architecture/2026-11-26-adr-multicore-*.md
//   all      (default) everything in one process, exactly as before
//   api      REST API only; safe to run N copies (PM2 cluster): emits via Redis, proxies /socket.io to realtime
//   realtime the single owner of Socket.IO + Yjs + AuditManager (entry: server/realtime.js)
//   worker   crons + BullMQ workers + startup audit + sequelize.sync(), no HTTP port
// Deploy as: N x api, 1 x realtime, 1 x worker  -- or 1 x all. Never two realtime/worker/all (singletons).
const ROLES = {
  all:      { http: true,  background: true,  socketServer: true,  emitter: false, sync: true,  proxySocket: false },
  api:      { http: true,  background: false, socketServer: false, emitter: true,  sync: false, proxySocket: true },
  realtime: { http: false, background: false, socketServer: true,  emitter: false, sync: false, proxySocket: false },
  worker:   { http: false, background: true,  socketServer: false, emitter: true,  sync: true,  proxySocket: false },
};

function resolveRole(env = process.env) {
  const raw = String(env.ACP_ROLE || '').trim().toLowerCase();
  const role = ROLES[raw] ? raw : 'all';
  return { role, ...ROLES[role] };
}

module.exports = { resolveRole };
