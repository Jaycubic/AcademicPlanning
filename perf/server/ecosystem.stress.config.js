// PM2 apps for the isolated stress-test instance (see setup-stress.sh). Secrets live in ~/acp-stress/app/server/.env.
//   STRESS_SPLIT=1 pm2 start ecosystem.stress.config.js   -> ACPstress (ACP_ROLE=api) + ACPstress-worker (ACP_ROLE=worker)
//   otherwise                                              -> one ACPstress process doing everything (production topology)
const path = require('path');
const BASE = path.join(process.env.HOME, 'acp-stress');
const split = process.env.STRESS_SPLIT === '1';

const common = {
  cwd: path.join(BASE, 'app', 'server'),
  script: 'app.js',
  exec_mode: 'fork',
  instances: 1,
  autorestart: true,
  max_restarts: 5,
  kill_timeout: 3000,
};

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
      name: 'ACPstress',
      out_file: path.join(BASE, 'logs', 'ACPstress.out.log'),
      error_file: path.join(BASE, 'logs', 'ACPstress.err.log'),
      // SIGUSR2 toggles a CPU profile (profiler-preload.cjs); no effect until signalled.
      node_args: `-r ${path.join(BASE, 'bin', 'profiler-preload.cjs')}`,
      env: { NODE_ENV: 'production', ACP_ROLE: split ? 'api' : 'all' },
    },
    ...(split ? [{
      ...common,
      name: 'ACPstress-worker',
      out_file: path.join(BASE, 'logs', 'ACPstress-worker.out.log'),
      error_file: path.join(BASE, 'logs', 'ACPstress-worker.err.log'),
      env: { NODE_ENV: 'production', ACP_ROLE: 'worker' },
    }] : []),
  ],
};
