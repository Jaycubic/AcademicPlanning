#!/usr/bin/env node
// Lists dependencies declared in <dir>/package.json that do not resolve from <root>/node_modules.
//   node ops/deploy/check-deps.cjs <dir-with-package.json> [<root-holding-node_modules>]
// Exit 1 when anything is missing, so a deploy stops before restarting a process that would crash on boot.
const fs = require('node:fs');
const path = require('node:path');

function missingDeps(dir, root = dir) {
  const { dependencies = {} } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const paths = [root];
  return Object.entries(dependencies)
    .filter(([name]) => {
      // A package's own directory is the reliable signal: some packages forbid resolving package.json
      // through "exports", and some have no main entry.
      if (fs.existsSync(path.join(root, 'node_modules', name, 'package.json'))) return false;
      try { require.resolve(name, { paths }); return false; } catch { return true; }
    })
    .map(([name, range]) => `${name}@${range}`);
}

module.exports = { missingDeps };

if (require.main === module) {
  const [dir = '.', root] = process.argv.slice(2);
  const missing = missingDeps(path.resolve(dir), path.resolve(root || dir));
  console.log(missing.length ? `missing: ${missing.join(' ')}` : 'all dependencies resolve');
  process.exit(missing.length ? 1 : 0);
}
