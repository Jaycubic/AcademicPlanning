#!/usr/bin/env node
// Dependency-free step-ramp load generator (closed model: N virtual users, each loops request -> response).
//
//   node ramp.mjs --base http://127.0.0.1:5070 --token <accessToken cookie> --device <x-device-id> \
//        --steps 5,10,25,50,100,200 --step-seconds 60 --out report.json [--endpoints endpoints.json]
//
// Stops at the first step that breaks the SLO twice in a row (or --no-stop), or when the host guard trips
// (available memory < --min-avail-mb, read from /proc/meminfo, so run it on the target host).
// SAFETY: refuses any base URL whose port is not 5070 (the stress instance) unless --i-know-what-im-doing.
import fs from 'node:fs';
import { Recorder, verdict } from './stats.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
const flag = (k) => process.argv.includes(`--${k}`);

const base = arg('base', 'http://127.0.0.1:5070');
if (new URL(base).port !== '5070' && !flag('i-know-what-im-doing')) {
  console.error(`refusing ${base}: only the stress instance (:5070) may be load-tested`); process.exit(2);
}
const token = arg('token', process.env.ACP_TOKEN || '');
const device = arg('device', 'perf-device-0001');
const ua = arg('ua', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36');
const steps = arg('steps', '5,10,25,50,100,200').split(',').map(Number);
const stepMs = Number(arg('step-seconds', '60')) * 1000;
const timeoutMs = Number(arg('timeout-ms', '30000'));
const minAvailMb = Number(arg('min-avail-mb', '1200'));
const slo = { maxErrorRate: Number(arg('max-error-rate', '0.02')), maxP95: Number(arg('max-p95', '3000')) };
const out = arg('out', 'ramp-report.json');
const endpoints = JSON.parse(fs.readFileSync(arg('endpoints', new URL('./endpoints.json', import.meta.url)), 'utf8'));

// Weighted endpoint picker.
const bag = endpoints.flatMap((e) => Array(e.weight || 1).fill(e));
const pick = () => bag[Math.floor(Math.random() * bag.length)];
const headers = { cookie: `accessToken=${token}`, 'x-device-id': device, 'user-agent': ua, accept: 'application/json' };

function availMb() {
  try {
    const m = fs.readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/);
    return m ? Number(m[1]) / 1024 : Infinity;
  } catch { return Infinity; }
}

// Each virtual user is a distinct client (own X-Forwarded-For; the app trusts one proxy hop), so the
// per-IP rate limiter sees N users, as in production, instead of one host hammering it.
const vuHeaders = (i) => ({ ...headers, 'x-forwarded-for': `10.${200 + ((i >> 16) & 15)}.${(i >> 8) & 255}.${i & 255}` });

async function one(ep, rec, h) {
  const t0 = performance.now();
  let status = 0, bytes = 0;
  try {
    const r = await fetch(base + ep.path, { headers: h, signal: AbortSignal.timeout(timeoutMs) });
    status = r.status;
    bytes = (await r.arrayBuffer()).byteLength;
  } catch { status = 0; }
  rec.add(ep.name, performance.now() - t0, status, bytes);
}

// Each step brings NEW users (fresh source IPs): one simulated user must not accumulate every step's
// requests and trip the API's per-IP limit (2000 / 15 min) - a faster server would otherwise "fail" for it.
let stepNo = 0;
async function runStep(vus) {
  stepNo += 1;
  const rec = new Recorder(50000);
  const until = Date.now() + stepMs;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: vus }, async (_, i) => {
    const h = vuHeaders(stepNo * 4096 + i + 1);
    while (Date.now() < until) await one(pick(), rec, h);
  }));
  const wall = Date.now() - t0;
  const perEndpoint = Object.fromEntries(rec.keys().map((k) => [k, rec.summary(k, wall)]));
  return { vus, total: rec.summary('__all__', wall), perEndpoint, availMbAfter: Math.round(availMb()) };
}

const report = { base, startedAt: new Date().toISOString(), slo, stepSeconds: stepMs / 1000, steps: [], stoppedBecause: null };
let strikes = 0;
for (const vus of steps) {
  if (availMb() < minAvailMb) { report.stoppedBecause = `host guard: MemAvailable < ${minAvailMb} MB`; break; }
  const r = await runStep(vus);
  r.verdict = verdict(r.total, slo);
  report.steps.push(r);
  const t = r.total;
  console.log(`vus=${String(vus).padStart(4)} rps=${t.rps.toFixed(1).padStart(7)} p50=${Math.round(t.p50)} p95=${Math.round(t.p95)} p99=${Math.round(t.p99)} err=${(t.errorRate * 100).toFixed(1)}% avail=${r.availMbAfter}MB ${r.verdict}`);
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  strikes = r.verdict === 'ok' ? 0 : strikes + 1;
  if (strikes >= 2 && !flag('no-stop')) { report.stoppedBecause = `SLO broken twice (${r.verdict}) at ${vus} VUs`; break; }
}
report.finishedAt = new Date().toISOString();
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(report.stoppedBecause || 'completed all steps');
