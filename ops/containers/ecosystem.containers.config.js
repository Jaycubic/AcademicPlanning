// PM2 front-end for the AcademicPlanning containers.
// ALWAYS start with --only <name>: starting this whole file would also start the clone (ACPstress-*) and the
// sports service. (`autostart: false` was tried to prevent that, but PM2 then refuses to start them even by name.)
// PM2 owns the lifecycle (start/stop/restart/logs/monit/startup on boot); podman owns isolation.
// Every app here is `bash ops/containers/run.sh <service>`, which execs `podman run` in the foreground,
// so `pm2 restart ACPserver` restarts the container `acp-ACPserver`, and `podman ps` shows the same thing.
//   pm2 startOrReload ops/containers/ecosystem.containers.config.js --only rust-planning-service
const path = require('path');
const uid = process.getuid ? process.getuid() : 1000;
const RUN = path.join(__dirname, 'run.sh');

// Rootless podman started by PM2 at boot has no login session: point it at the lingering user runtime.
const env = {
  XDG_RUNTIME_DIR: `/run/user/${uid}`,
  DBUS_SESSION_BUS_ADDRESS: `unix:path=/run/user/${uid}/bus`,
};

const app = (name, extra = {}) => ({
  name: extra.pm2Name || name,
  script: RUN,
  args: name,
  interpreter: 'bash',
  cwd: path.resolve(__dirname, '..', '..'),
  env,
  autorestart: true,
  restart_delay: 5000,          // same back-off as the systemd units (RestartSec=5s)
  exp_backoff_restart_delay: 200,
  kill_timeout: 15000,          // SIGINT -> podman forwards it -> graceful shutdown in the app
  merge_logs: true,
  time: true,
});

module.exports = {
  apps: [
    // Production topology (same names as /ecosystem.config.js): api cluster x3, realtime, worker, audit service.
    // Start order: rust-audit-service, ACPworker, ACPrealtime, ACPserver (cutover.sh topology does it).
    // Rolling reload of the api workers (no dropped requests):  podman kill -s USR2 acp-ACPserver
    app('rust-audit-service'),
    app('rust-program-change-service'),   // student/staff program-change portal; needs ops/program-change/provision.cjs first
    app('ACPworker'),
    app('ACPrealtime'),
    app('ACPserver'),
    app('ACPclient'),
    app('rust-planning-service'),
    app('rust-electives-service'),
    app('rust-comm-service'),
    app('rust-photo-service'),
    app('rust-masterclass-service'),
    app('rust-masterclass-drive-worker'),
    app('rust-sports-attendance-service', {}),   // inactive in systemd today
    // clone instance with the same topology, for `cutover.sh validate`
    app('ACPstress', { pm2Name: 'ACPstress-ctr' }),
    app('ACPstress-realtime', { pm2Name: 'ACPstress-realtime-ctr' }),
    app('ACPstress-worker', { pm2Name: 'ACPstress-worker-ctr' }),
  ],
};
