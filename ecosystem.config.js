// ecosystem.config.js - the PM2 runtime for the Academic Management System, as it should run in production.
// Deploy:  cd /opt/View/AcademicPlanning && pm2 startOrReload ecosystem.config.js --update-env && pm2 save
//
// Replaces the previous file, which nobody used (it said PORT 5000 / 1 GB). Live was started by hand with
// max_memory_restart 400 MB, while the API measures 750-970 MB RSS under load on the clone: PM2 was killing
// it under load. Ports and secrets still come from server/.env (dotenv); nothing here overrides PORT.
//
// ACPserver / ACPworker split (server/runtime/role.js): crons + BullMQ workers run in ACPworker, the API in
// ACPserver. Roll out: start ACPworker first, then reload ACPserver. Roll back: delete ACPworker and set
// ACP_ROLE to 'all' on ACPserver (= the old single process). Never run two processes with 'all' or 'worker'
// (cron jobs would run twice). Do NOT switch ACPserver to cluster mode before the Socket.IO Redis adapter
// lands (docs/architecture/2026-11-26-architecture-review.md, step 4).
const ROOT = '/opt/View/AcademicPlanning';

const node = {
  cwd: `${ROOT}/server`,
  exec_mode: 'fork',
  instances: 1,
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
      node_args: '--max-old-space-size=1536',
      max_memory_restart: '1700M',
      env: { NODE_ENV: 'production', ACP_ROLE: 'api', LOG_PRETTY: 'false' },
    },
    {
      ...node,
      name: 'ACPworker',
      script: 'app.js',
      node_args: '--max-old-space-size=1536',
      max_memory_restart: '1700M',
      env: { NODE_ENV: 'production', ACP_ROLE: 'worker', LOG_PRETTY: 'false' },
    },
    {
      ...node,
      name: 'ACPclient',
      script: 'serverClient.js',
      max_memory_restart: '300M',
      env: { NODE_ENV: 'production' },
    },
  ],
};
