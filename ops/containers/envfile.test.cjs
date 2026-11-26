// node --test ops/containers/envfile.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const { parseSystemdEnv, toPodmanEnv, absolutePaths } = require('./envfile.cjs');

test('strips matching outer quotes the way systemd EnvironmentFile does', () => {
  const env = parseSystemdEnv('A="hello world"\nB=\'single\'\nC=plain\n');
  assert.deepStrictEqual(env, { A: 'hello world', B: 'single', C: 'plain' });
});

test('ignores comments and blank lines, trims around key and value', () => {
  const env = parseSystemdEnv('# comment\n; also comment\n\n  KEY = value  \n');
  assert.deepStrictEqual(env, { KEY: 'value' });
});

test('unescapes backslash sequences inside double quotes only', () => {
  const env = parseSystemdEnv('D="say \\"hi\\" \\\\ ok"\nS=\'raw \\" stays\'\n');
  assert.deepStrictEqual(env, { D: 'say "hi" \\ ok', S: 'raw \\" stays' });
});

test('keeps an equals sign inside the value', () => {
  assert.deepStrictEqual(parseSystemdEnv('URL=postgres://u:p@h/db?x=1\n'), { URL: 'postgres://u:p@h/db?x=1' });
});

test('handles CRLF line endings', () => {
  assert.deepStrictEqual(parseSystemdEnv('A="x"\r\nB=y\r\n'), { A: 'x', B: 'y' });
});

test('podman env-file output is KEY=VALUE with no quoting', () => {
  assert.strictEqual(toPodmanEnv({ A: 'hello world', B: 'p"q' }), 'A=hello world\nB=p"q\n');
});

test('refuses values podman cannot represent', () => {
  assert.throws(() => toPodmanEnv({ A: 'line1\nline2' }), /newline/);
});

test('lists absolute filesystem paths found in values', () => {
  const env = { PHOTO_DIR: '/opt/x/Photos', URL: 'http://127.0.0.1/a', CREDS: '/etc/app/key.json', REL: 'data/x' };
  assert.deepStrictEqual(absolutePaths(env), ['/opt/x/Photos', '/etc/app/key.json']);
});
