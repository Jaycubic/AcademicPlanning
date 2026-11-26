#!/usr/bin/env node
// Static inventory of GET routes: joins app.js mounts (app.use('/api/x', require(...) | var)) with router.get() paths.
//   node perf/security/route-inventory.mjs [server-dir] > routes.json
// Also records the query-parameter names each handler destructures from req.query, so probes hit real filters.
import fs from 'node:fs';
import path from 'node:path';

const SERVER = path.resolve(process.argv[2] || 'server');
const app = fs.readFileSync(path.join(SERVER, 'app.js'), 'utf8');

// variable -> route file
const varFile = {};
for (const m of app.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*require\(['"](\.\/routes\/[^'"]+)['"]\)/g)) varFile[m[1]] = m[2];
const mounts = [];
for (const m of app.matchAll(/app\.use\(\s*['"](\/api[^'"]*)['"]\s*,([^;\n]*)\)/g)) {
  const rest = m[2];
  const req = rest.match(/require\(['"](\.\/routes\/[^'"]+)['"]\)/);
  let file = req ? req[1] : null;
  if (!file) { const v = rest.split(',').map((s) => s.trim()).reverse().find((s) => varFile[s]); file = v ? varFile[v] : null; }
  if (file) mounts.push({ prefix: m[1], file });
}

const resolveFile = (rel) => {
  const p = path.join(SERVER, rel);
  return [p, `${p}.js`, path.join(p, 'index.js')].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
};

// controller method -> query param names (best effort, by method name across controllers)
const ctrlDir = path.join(SERVER, 'controllers');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
const paramsByMethod = {};
for (const f of walk(ctrlDir)) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/(?:async\s+)?(\w+)\s*(?:=\s*async\s*)?\(\s*req\s*,\s*res[^)]*\)\s*(?:=>)?\s*\{([\s\S]{0,4000}?)\n\s{0,2}\}/g)) {
    const body = m[2];
    const names = new Set();
    for (const d of body.matchAll(/(?:const|let)\s*\{([^}]+)\}\s*=\s*req\.query/g)) d[1].split(',').forEach((x) => { const n = x.split(/[:=]/)[0].trim(); if (/^\w+$/.test(n)) names.add(n); });
    for (const d of body.matchAll(/req\.query\.(\w+)/g)) names.add(d[1]);
    if (names.size) paramsByMethod[m[1]] = [...new Set([...(paramsByMethod[m[1]] || []), ...names])];
  }
}

const routes = [];
for (const { prefix, file } of mounts) {
  const f = resolveFile(file);
  if (!f) continue;
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/router\.get\(\s*['"]([^'"]+)['"]\s*,([^\n]*)/g)) {
    const handler = (m[2].match(/(\w+)\)?\s*;?\s*(?:\/\/.*)?$/) || [])[1];
    routes.push({ path: (prefix + (m[1] === '/' ? '' : m[1])).replace(/\/+/g, '/'), file: path.relative(SERVER, f), handler, params: paramsByMethod[handler] || [] });
  }
}
process.stdout.write(JSON.stringify(routes, null, 1));
