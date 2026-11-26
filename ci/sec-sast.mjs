// SEC-1 Static application security testing: Semgrep (OWASP Top 10, Node, React, secrets) + Rust clippy.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, createReport, runTool, has, run, reportDir, capture } from './lib/tool.mjs';

const id = 'sec-sast';
const report = createReport(id);
const out = reportDir(id);

const semgrepArgs = [
  'scan', '--config', 'p/owasp-top-ten', '--config', 'p/nodejs', '--config', 'p/javascript',
  '--config', 'p/react', '--config', 'p/secrets', '--config', 'p/jwt',
  '--severity', 'ERROR', '--error', '--metrics=off',
  '--exclude', 'node_modules', '--exclude', 'dist', '--exclude', 'target', '--exclude', 'reports',
  '--sarif', '--output', path.join(out, 'semgrep.sarif'),
  'server', 'Code/src',
];
runTool(report, {
  name: 'semgrep (ERROR severity gate)',
  bin: 'semgrep',
  args: semgrepArgs,
  docker: ['run', '--rm', '-v', `${ROOT}:/src`, '-w', '/src', 'semgrep/semgrep', 'semgrep', ...semgrepArgs.map((a) => a.replace(out, '/src/reports/sec-sast'))],
  install: 'pip install semgrep   (or install Docker Desktop)',
});

// Rust: clippy with warnings denied, per service that has a Cargo.toml
const rustDirs = fs.readdirSync(ROOT).filter((d) => d.startsWith('rust-') && fs.existsSync(path.join(ROOT, d, 'Cargo.toml')));
if (!has('cargo')) {
  report.skip('cargo clippy', 'cargo not found', 'https://rustup.rs  then: rustup component add clippy');
} else {
  for (const d of rustDirs) {
    const code = run('cargo', ['clippy', '--manifest-path', path.join(d, 'Cargo.toml'), '--all-targets', '--', '-D', 'warnings']);
    code === 0 ? report.pass(`clippy ${d}`) : report.fail(`clippy ${d}`, `exit ${code}`);
  }
}
// Frontend correctness gate: Rules of Hooks + undefined identifiers (both were runtime bugs in production:
// hook-order corruption on 5 pages, ReferenceErrors in Sidebar/ParentForm/FilterBar/ParityTab).
{
  const win = process.platform === 'win32';
  const r = capture(win ? 'npx.cmd' : 'npx', ['eslint', '--no-warn-ignored', '-f', 'json',
    '--rule', '{"react-hooks/rules-of-hooks":"error","no-undef":"error","react/jsx-no-undef":"error"}', 'src'],
    { cwd: path.join(ROOT, 'Code'), shell: win });
  let files = [];
  try { files = JSON.parse(r.stdout); } catch { report.fail('frontend hooks/undef', 'could not run eslint in Code/'); }
  const bad = files.flatMap((f) => f.messages.filter((m) => ['react-hooks/rules-of-hooks', 'no-undef', 'react/jsx-no-undef'].includes(m.ruleId))
    .map((m) => `${path.relative(path.join(ROOT, 'Code'), f.filePath)}:${m.line} ${m.ruleId}`));
  if (files.length) bad.length === 0
    ? report.pass('frontend hooks/undef', `${files.length} files clean`)
    : report.fail('frontend hooks/undef', `${bad.length}: ${bad.slice(0, 8).join('; ')}`);
}

report.finish();
