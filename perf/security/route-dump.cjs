#!/usr/bin/env node
// Runtime route table of the Express app: every layer (middleware, mounted router, route) with its path
// pattern, HTTP methods and the names of the handler functions, in mount order.
// Used to prove a refactor (e.g. moving files into server/modules/) changed NOTHING about routing:
//   cd server && NODE_ENV=test node ../perf/security/route-dump.cjs > /tmp/routes-before.json
//   ...refactor...  -> same command -> diff must be empty.
// Loads app.js with NODE_ENV=test (no listen, no crons). Run it where the app's .env points at the clone.
process.env.NODE_ENV = 'test';
const path = require('path');
const quiet = () => {};
console.log = console.info = console.warn = console.debug = quiet; // keep stdout for the JSON only
const { app } = require(path.resolve(process.cwd(), 'app.js'));

function walk(stack, prefix, out) {
  for (const layer of stack) {
    const re = layer.regexp ? layer.regexp.source : '';
    if (layer.route) {
      const methods = Object.keys(layer.route.methods).sort().join(',');
      const handlers = layer.route.stack.map((s) => s.handle.name || '<anon>').join(' > ');
      out.push(`${prefix}ROUTE ${methods.toUpperCase()} ${layer.route.path} :: ${handlers}`);
    } else if (layer.name === 'router' && layer.handle && layer.handle.stack) {
      out.push(`${prefix}MOUNT ${re}`);
      walk(layer.handle.stack, `${prefix}  `, out);
    } else {
      out.push(`${prefix}USE ${re} :: ${layer.name || '<anon>'}`);
    }
  }
  return out;
}

const lines = walk(app._router.stack, '', []);
process.stdout.write(JSON.stringify({ layers: lines.length, routes: lines.filter((l) => l.includes('ROUTE ')).length, lines }, null, 1));
setTimeout(() => process.exit(0), 200);
