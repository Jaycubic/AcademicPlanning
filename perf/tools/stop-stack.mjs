// perf/tools/stop-stack.mjs - stop the clone API started by start-stack.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const pidFile = path.join(ROOT, 'reports', 'stack', 'server.pid');
if (!fs.existsSync(pidFile)) { console.log('no stack pid file - nothing to stop'); process.exit(0); }
const pid = Number(fs.readFileSync(pidFile, 'utf8'));
try { process.kill(pid); console.log(`stopped pid ${pid}`); } catch (e) { console.log(`pid ${pid} not running (${e.code})`); }
fs.rmSync(pidFile, { force: true });
