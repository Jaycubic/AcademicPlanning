#!/usr/bin/env node
// Summarise a V8 .cpuprofile: top functions by self time and by inclusive time (own code only by default).
//   node cpu-hotspots.mjs <file.cpuprofile> [--all] [--top 30]
import fs from 'node:fs';

const file = process.argv[2];
const all = process.argv.includes('--all');
const top = Number((process.argv[process.argv.indexOf('--top') + 1]) || 30) || 30;
const prof = JSON.parse(fs.readFileSync(file, 'utf8'));
const byId = new Map(prof.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of prof.nodes) for (const c of n.children || []) parent.set(c, n.id);

// sample counts -> self time per node
const dt = new Map();
for (let i = 0; i < prof.samples.length; i++) {
  const id = prof.samples[i];
  dt.set(id, (dt.get(id) || 0) + (prof.timeDeltas[i] || 0));
}
const total = [...dt.values()].reduce((a, b) => a + b, 0);
const key = (n) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.replace(/^.*\/server\//, 'server/')}:${n.callFrame.lineNumber + 1}`;
const own = (n) => all || /\/(acp-stress\/app|AcademicPlanning)\/server\/(?!node_modules)/.test(n.callFrame.url);

const self = new Map(), incl = new Map();
for (const [id, t] of dt) {
  const n = byId.get(id);
  self.set(key(n), (self.get(key(n)) || 0) + t);
  // inclusive: walk to root, count each own-code frame once per sample
  const seen = new Set();
  for (let cur = id; cur != null; cur = parent.get(cur)) {
    const m = byId.get(cur);
    if (!own(m)) continue;
    const k = key(m);
    if (seen.has(k)) continue;
    seen.add(k);
    incl.set(k, (incl.get(k) || 0) + t);
  }
}
const fmt = (m, filterOwn) => [...m.entries()]
  .filter(([k]) => !filterOwn || all || /server\/(?!node_modules)/.test(k.split(' ').pop()))
  .sort((a, b) => b[1] - a[1]).slice(0, top)
  .map(([k, t]) => `${(t / 1000).toFixed(0).padStart(7)} ms ${((t / total) * 100).toFixed(1).padStart(5)}%  ${k}`).join('\n');
console.log(`total sampled ${(total / 1000).toFixed(0)} ms\n\n== top self time (all code)\n${fmt(self, false)}\n\n== top inclusive time (application code)\n${fmt(incl, true)}`);
