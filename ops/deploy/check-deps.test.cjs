// node --test ops/deploy/check-deps.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { missingDeps } = require('./check-deps.cjs');

function fixture(deps, installed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deps-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: deps }));
  for (const name of installed) {
    const d = path.join(dir, 'node_modules', name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name, version: '1.0.0', main: 'index.js' }));
    fs.writeFileSync(path.join(d, 'index.js'), 'module.exports = 1;');
  }
  return dir;
}

test('reports a declared dependency that is not installed', () => {
  const dir = fixture({ present: '^1.0.0', compression: '^1.8.2' }, ['present']);
  assert.deepStrictEqual(missingDeps(dir), ['compression@^1.8.2']);
});

test('returns nothing when every declared dependency resolves', () => {
  const dir = fixture({ present: '^1.0.0', '@scope/pkg': '1.0.0' }, ['present', '@scope/pkg']);
  assert.deepStrictEqual(missingDeps(dir), []);
});

test('checks against another node_modules root when given one', () => {
  const declared = fixture({ a: '1.0.0' }, []);
  const staged = fixture({}, ['a']);
  assert.deepStrictEqual(missingDeps(declared, staged), []);
});
