// ecosystem.config.js — PM2 process configuration
// Usage:  pm2 start ecosystem.config.js
//         pm2 reload ecosystem.config.js
module.exports = {
  apps: [
    {
      name: 'ACPserver',
      script: './server/app.js',
      cwd: '/opt/View/AcademicPlanning',

      // ── Memory management ─────────────────────────────────────────────
      // Allocation runs can spike to ~400 MB; set ceiling at 1 GB so the
      // process is only killed if it genuinely leaks, not during normal
      // heavy operations like allocation or report exports.
      max_memory_restart: '1024M',
      node_args: '--max-old-space-size=1024',

      // ── Restart behaviour ─────────────────────────────────────────────
      max_restarts: 10,
      min_uptime: '10s',
      restart_delay: 2000,
      autorestart: true,
      kill_timeout: 8000,

      // ── Logging ───────────────────────────────────────────────────────
      error_file: '/opt/View/AcademicPlanning/logs/pm2-error.log',
      out_file: '/opt/View/AcademicPlanning/logs/pm2-out.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',

      // ── Environment ───────────────────────────────────────────────────
      env: {
        NODE_ENV: 'production',
        PORT: 5000,
      },
    },
  ],
};

