// Preload for the STRESS instance only:  node -r ./profiler-preload.cjs app.js
// `kill -USR2 <pid>` starts a V8 CPU profile; the next USR2 stops it and writes
// $ACP_PROFILE_DIR/cpu-<epoch>.cpuprofile (default ~/acp-stress/reports). Summarise with cpu-hotspots.mjs.
'use strict';
const inspector = require('inspector');
const fs = require('fs');
const path = require('path');
const os = require('os');

const dir = process.env.ACP_PROFILE_DIR || path.join(os.homedir(), 'acp-stress', 'reports');
const session = new inspector.Session();
session.connect();
let running = false;

process.on('SIGUSR2', () => {
  if (!running) {
    session.post('Profiler.enable', () => session.post('Profiler.setSamplingInterval', { interval: 500 }, () =>
      session.post('Profiler.start', () => { running = true; console.log('[profiler] started'); })));
    return;
  }
  session.post('Profiler.stop', (err, { profile } = {}) => {
    running = false;
    if (err) return console.error('[profiler]', err.message);
    const f = path.join(dir, `cpu-${Date.now()}.cpuprofile`);
    fs.writeFileSync(f, JSON.stringify(profile));
    console.log(`[profiler] wrote ${f}`);
  });
});
