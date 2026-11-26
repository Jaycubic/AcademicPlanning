#!/usr/bin/env node
// systemd EnvironmentFile -> podman --env-file.
// systemd strips outer quotes (and unescapes inside double quotes); podman passes everything after '='
// literally. Feeding a quoted .env straight to podman would change values (e.g. DB passwords), so the
// container wrapper converts first.
//   node envfile.cjs <systemd .env> <out podman env-file>   -> also prints absolute paths, one per line
const fs = require('node:fs');

function unquote(raw) {
  const v = raw.trim();
  if (v.length >= 2 && v[0] === '"' && v[v.length - 1] === '"') {
    return v.slice(1, -1).replace(/\\(["\\$`])/g, '$1');
  }
  if (v.length >= 2 && v[0] === "'" && v[v.length - 1] === "'") return v.slice(1, -1);
  return v;
}

function parseSystemdEnv(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith(';')) continue;
    const eq = t.indexOf('=');
    if (eq < 1) continue;
    env[t.slice(0, eq).trim()] = unquote(t.slice(eq + 1));
  }
  return env;
}

function toPodmanEnv(env) {
  return Object.entries(env).map(([k, v]) => {
    if (/[\r\n]/.test(v)) throw new Error(`${k}: value contains a newline, podman env-file cannot hold it`);
    return `${k}=${v}\n`;
  }).join('');
}

function absolutePaths(env) {
  return Object.values(env).filter((v) => /^\/[^\s]*$/.test(v) && !v.startsWith('//'));
}

module.exports = { parseSystemdEnv, toPodmanEnv, absolutePaths };

if (require.main === module) {
  const [src, out] = process.argv.slice(2);
  const env = parseSystemdEnv(fs.readFileSync(src, 'utf8'));
  fs.writeFileSync(out, toPodmanEnv(env), { mode: 0o600 });
  for (const p of absolutePaths(env)) console.log(p);
}
