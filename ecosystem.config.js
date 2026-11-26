// ecosystem.config.js - PM2 runtime for the Academic Management System (docs/architecture/2026-11-26-adr-*.md).
// Deploy:  cd /opt/View/AcademicPlanning && pm2 startOrReload ecosystem.config.js && pm2 save
//
// Topology (server/runtime/role.js):
//   ACPserver   ACP_ROLE=api      PM2 CLUSTER x ACP_API_INSTANCES (default 3): REST API on PORT (5050);
//                                 /socket.io is forwarded to ACPrealtime. `pm2 reload ACPserver` = zero-downtime.
//   ACPrealtime realtime.js       exactly 1: Socket.IO + Yjs + audit locks, 127.0.0.1:REALTIME_PORT (5051)
//   ACPworker   ACP_ROLE=worker   exactly 1: crons, BullMQ workers, startup audit, sequelize.sync()
//   ACPclient   serverClient.js   static SPA
//   rust-audit-service              audit engines over loopback (127.0.0.1:8077), used when AUDIT_ENGINE=shadow|service
// Order on first rollout: ACPworker, ACPrealtime, then ACPserver. Rollback to the old single process:
//   pm2 delete ACPrealtime ACPworker ACPserver && (cd server && pm2 start app.js --name ACPserver)   [ACP_ROLE unset = all]
// Never run two of realtime/worker/all at once (singletons: socket owner, crons).
// server/.env must contain REALTIME_INTERNAL_KEY (shared by api/worker -> realtime); ports/secrets stay in .env.
// NODE_ENV is deliberately not set: live has never run with it, and setting it changes framework behaviour.
const ROOT = '/opt/View/AcademicPlanning';
const API_INSTANCES = Number(process.env.ACP_API_INSTANCES || 3);

const node = {
  cwd: `${ROOT}/server`,
  autorestart: true,
  max_restarts: 10,
  min_uptime: '20s',
  restart_delay: 2000,
  kill_timeout: 3000,            // > SHUTDOWN_TIMEOUT_MS (1500): graceful drain finishes before SIGKILL
  merge_logs: true,
  log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
};

module.exports = {
  apps: [
    {
      ...node,
      name: 'ACPserver',
      script: 'app.js',
      exec_mode: 'cluster',
      instances: API_INSTANCES,
      node_args: '--max-old-space-size=1024',
      max_memory_restart: '1200M',
      env: { ACP_ROLE: 'api', LOG_PRETTY: 'false' },
    },
    {
      ...node,
      name: 'ACPrealtime',
      script: 'realtime.js',
      exec_mode: 'fork',
      instances: 1,
      node_args: '--max-old-space-size=512',
      max_memory_restart: '700M',
      env: { LOG_PRETTY: 'false' },
    },
    {
      ...node,
      name: 'ACPworker',
      script: 'app.js',
      exec_mode: 'fork',
      instances: 1,
      node_args: '--max-old-space-size=1536',
      max_memory_restart: '1700M',
      env: { ACP_ROLE: 'worker', LOG_PRETTY: 'false' },
    },
    {
      // Audit engines as a service (AUDIT_ENGINE=shadow|service in server/.env). Loopback only; key and port
      // in rust-audit-service/.env. Build: cd rust-audit-service && cargo build --release
      ...node,
      name: 'rust-audit-service',
      cwd: `${ROOT}/rust-audit-service`,
      script: './target/release/rust-audit-service',
      interpreter: 'none',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '600M',
    },
    {
      ...node,
      name: 'ACPclient',
      script: 'serverClient.js',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '300M',
    },
  ],
};
