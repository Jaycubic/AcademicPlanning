// PM2 apps for the isolated stress-test instance (see setup-stress.sh). Secrets live in ~/acp-stress/app/server/.env.
//   STRESS_SPLIT=cluster pm2 start ecosystem.stress.config.js
//        -> ACPstress (ACP_ROLE=api, PM2 cluster x STRESS_API_INSTANCES, default 3) + ACPstress-realtime + ACPstress-worker
//           (the production topology from docs/architecture/2026-11-26-adr-multicore-*.md)
//   STRESS_SPLIT=1  -> ACPstress (api, 1 process) + ACPstress-worker
//   otherwise       -> one ACPstress process doing everything (the old production topology)
const path = require('path');
const BASE = path.join(process.env.HOME, 'acp-stress');
const mode = process.env.STRESS_SPLIT === 'cluster' ? 'cluster' : process.env.STRESS_SPLIT === '1' ? 'split' : 'single';
const REALTIME_PORT = '5071';
const roleEnv = (role) => ({ NODE_ENV: 'production', ACP_ROLE: role, REALTIME_PORT });

const common = {
  cwd: path.join(BASE, 'app', 'server'),
  script: 'app.js',
  exec_mode: 'fork',
  instances: 1,
  autorestart: true,
  max_restarts: 5,
  kill_timeout: 3000,
};
const logs = (name) => ({
  out_file: path.join(BASE, 'logs', `${name}.out.log`),
  error_file: path.join(BASE, 'logs', `${name}.err.log`),
});

module.exports = {
  apps: [
    {
      name: 'ACPstress-redis',
      script: 'redis-server',
      interpreter: 'none',
      args: '--port 6390 --bind 127.0.0.1 --save "" --appendonly no --maxmemory 512mb --maxmemory-policy noeviction',
      autorestart: true,
    },
    {
      ...common,
      ...logs('ACPstress'),
      name: 'ACPstress',
      ...(mode === 'cluster'
        ? { exec_mode: 'cluster', instances: Number(process.env.STRESS_API_INSTANCES || 3) }
        // SIGUSR2 toggles a CPU profile (profiler-preload.cjs); no effect until signalled.
        : { node_args: `-r ${path.join(BASE, 'bin', 'profiler-preload.cjs')}` }),
      env: roleEnv(mode === 'single' ? 'all' : 'api'),
    },
    ...(mode !== 'single' ? [{
      ...common,
      ...logs('ACPstress-worker'),
      name: 'ACPstress-worker',
      env: roleEnv('worker'),
    }] : []),
    ...(mode !== 'single' ? [{   // api role has no socket server of its own: always pair it with realtime
      ...common,
      ...logs('ACPstress-realtime'),
      name: 'ACPstress-realtime',
      script: 'realtime.js',
      env: { NODE_ENV: 'production', REALTIME_PORT },
    }] : []),
  ],
};
