'use strict';
// Which parts of the backend this process runs (ACP_ROLE):
//   all    (default) HTTP API + Socket.IO + crons + BullMQ workers in one process, exactly as before
//   api    HTTP API + Socket.IO only, so crons/imports can never stall user requests
//   worker crons + BullMQ workers + startup audit, no HTTP port
// Run one `worker` and one or more `api` processes; never two `all` or two `worker` (crons would double).
const ROLES = {
  all: { http: true, background: true },
  api: { http: true, background: false },
  worker: { http: false, background: true },
};

function resolveRole(env = process.env) {
  const raw = String(env.ACP_ROLE || '').trim().toLowerCase();
  const role = ROLES[raw] ? raw : 'all';
  return { role, ...ROLES[role] };
}

module.exports = { resolveRole };
