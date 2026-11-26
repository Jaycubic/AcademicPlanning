#!/usr/bin/env node
// Quote-injection probe for every GET route of the STRESS instance (clone databases only).
//   node sqli-probe.mjs --routes routes.json --token <cookie> --out sqli.json
// For each route: one request with every candidate param = "acp", one with every param = "acp'" ; if that
// differs (classify), bisect param by param to name the injectable ones. Payloads are a single quote: they
// cannot change data, they only show whether input reaches SQL unescaped.
import fs from 'node:fs';
import { classify, isSideEffectRoute, candidateParams, needsPerParam } from './classify.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://127.0.0.1:5070');
if (new URL(base).port !== '5070') { console.error('refusing: stress instance only (:5070)'); process.exit(2); }
const token = arg('token');
const device = arg('device', 'perf-device-0001');
const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';
const routes = JSON.parse(fs.readFileSync(arg('routes'), 'utf8'));
const GENERIC = ['search', 'q', 'column', 'sortField', 'sortDir', 'sortBy', 'order', 'coach_name', 'sport_name', 'sport_names',
  'course_codes', 'sections', 'section', 'academic_year', 'academic_years', 'terms', 'term', 'batch', 'program', 'filter', 'status', 'stu_num'];

async function get(path, params) {
  const u = new URL(base + path.replace(/:(\w+)\??/g, '1'));
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  try {
    const r = await fetch(u, { headers: { cookie: `accessToken=${token}`, 'x-device-id': device, 'user-agent': ua }, signal: AbortSignal.timeout(60000) });
    const body = (await r.text()).slice(0, 4000);
    return { status: r.status, body };
  } catch (e) { return { status: 0, body: String(e) }; }
}
const fill = (names, v) => Object.fromEntries(names.map((n) => [n, v]));

const findings = [];
let probed = 0, skipped = 0;
for (const r of routes) {
  // Also skip route files whose GET handlers reach Google Drive/Sheets (external writes possible).
  if (isSideEffectRoute(r.path) || /certificates|visitingFacultyPayment/i.test(r.file) || /google|sheet|drive|cert/i.test(r.handler || '')) { skipped++; continue; }
  const names = candidateParams([...new Set([...r.params, ...GENERIC])]);
  const b = await get(r.path, fill(names, 'acp'));
  const p = await get(r.path, fill(names, "acp'"));
  probed++;
  let c = classify(b, p);
  if (c === 'clean' && !needsPerParam(b)) continue;
  // Bisect: each param alone, quote vs plain control for that same param.
  const culprits = [];
  for (const n of names) {
    const ctl = await get(r.path, { [n]: 'acp' });
    const one = await get(r.path, { [n]: "acp'" });
    const k = classify(ctl, one);
    if (k !== 'clean') culprits.push({ param: n, kind: k, status: one.status, sample: one.body.slice(0, 200) });
  }
  if (!culprits.length) continue;
  c = culprits.some((x) => x.kind === 'sqli') ? 'sqli' : 'leak';
  findings.push({ path: r.path, file: r.file, handler: r.handler, kind: c, culprits });
  console.log(`${c.toUpperCase().padEnd(5)} ${r.path}  ${culprits.map((x) => `${x.param}(${x.kind})`).join(', ')}`);
}
fs.writeFileSync(arg('out', 'sqli.json'), JSON.stringify({ probed, skipped, findings }, null, 1));
console.log(`probed ${probed}, skipped ${skipped} side-effect routes, ${findings.filter((f) => f.kind === 'sqli').length} injectable, ${findings.filter((f) => f.kind === 'leak').length} leaking 500s`);
