#!/usr/bin/env node
// Fails when server code require()s a package that package.json does not declare
// (it would only work on a machine where someone installed it by hand).
//   node ci/check-undeclared-deps.mjs [server-dir]
import fs from 'node:fs';
import path from 'node:path';
import { builtinModules } from 'node:module';

const dir = path.resolve(process.argv[2] || 'server');
const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
const declared = new Set([...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {}), ...Object.keys(pkg.optionalDependencies || {})]);
const builtins = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
const accepted = (() => { try { return JSON.parse(fs.readFileSync(new URL('./baselines/undeclared-deps-accepted.json', import.meta.url), 'utf8')); } catch { return {}; } })();
const SKIP = /(^|[\\/])(node_modules|scripts[\\/]legacy|\.venv|tmp|temp|public)([\\/]|$)/;

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  if (SKIP.test(p)) return [];
  return e.isDirectory() ? walk(p) : /\.(c|m)?js$/.test(e.name) ? [p] : [];
});

const missing = new Map();
for (const f of walk(dir)) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/(?:require\(\s*|from\s+|import\(\s*)['"]([^'"./][^'"]*)['"]/g)) {
    const spec = m[1];
    const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
    if (!/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/.test(name)) continue; // template strings etc.
    if (builtins.has(name) || builtins.has(spec) || declared.has(name) || name in accepted) continue;
    if (!missing.has(name)) missing.set(name, []);
    missing.get(name).push(path.relative(dir, f));
  }
}
if (!missing.size) { console.log('all required packages are declared'); process.exit(0); }
for (const [n, files] of missing) console.log(`UNDECLARED ${n}  <- ${[...new Set(files)].slice(0, 4).join(', ')}${files.length > 4 ? ' ...' : ''}`);
process.exit(1);
