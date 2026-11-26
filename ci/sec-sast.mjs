// SEC-1 Static application security testing: Semgrep (OWASP Top 10, Node, React, secrets) + Rust clippy.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, createReport, runTool, has, run, reportDir } from './lib/tool.mjs';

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
report.finish();
