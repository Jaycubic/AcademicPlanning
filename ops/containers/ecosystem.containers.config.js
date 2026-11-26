// PM2 front-end for the AcademicPlanning containers.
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
  ...(extra.autostart === false ? { autostart: false } : {}),
});

module.exports = {
  apps: [
    app('ACPserver'),
    app('ACPclient'),
    app('rust-planning-service'),
    app('rust-electives-service'),
    app('rust-comm-service'),
    app('rust-photo-service'),
    app('rust-masterclass-service'),
    app('rust-masterclass-drive-worker'),
    app('rust-sports-attendance-service', { autostart: false }),   // inactive in systemd today
    app('ACPstress', { pm2Name: 'ACPstress-ctr', autostart: false }), // clone instance, for validation
  ],
};
