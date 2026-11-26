// PM2 apps for the isolated stress-test instance (see setup-stress.sh). Secrets live in ~/acp-stress/app/server/.env.
const path = require('path');
const BASE = path.join(process.env.HOME, 'acp-stress');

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
      name: 'ACPstress',
      cwd: path.join(BASE, 'app', 'server'),
      script: 'app.js',
      // Same runtime as ACPserver (fork mode, one process) so the numbers describe production.
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_restarts: 5,
      out_file: path.join(BASE, 'logs', 'ACPstress.out.log'),
      error_file: path.join(BASE, 'logs', 'ACPstress.err.log'),
      // SIGUSR2 toggles a CPU profile (profiler-preload.cjs); no effect until signalled.
      node_args: `-r ${path.join(BASE, 'bin', 'profiler-preload.cjs')}`,
      env: { NODE_ENV: 'production' },
    },
  ],
};
