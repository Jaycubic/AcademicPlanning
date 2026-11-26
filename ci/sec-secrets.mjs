// SEC-3 Secret scanning: gitleaks over the full git history AND the working tree.
import path from 'node:path';
import { ROOT, createReport, runTool, reportDir } from './lib/tool.mjs';

const id = 'sec-secrets';
const report = createReport(id);
const out = reportDir(id);

for (const [label, extra] of [['git history', []], ['working tree', ['--no-git']]]) {
  const args = ['detect', '--source', '.', '--config', '.gitleaks.toml', '--redact', '--verbose',
    '--report-format', 'sarif', '--report-path', path.join(out, `gitleaks-${label.replace(' ', '-')}.sarif`), ...extra];
  runTool(report, {
    name: `gitleaks (${label})`,
    bin: 'gitleaks',
    args,
    docker: ['run', '--rm', '-v', `${ROOT}:/repo`, 'zricethezav/gitleaks:latest', 'detect', '--source', '/repo', '--config', '/repo/.gitleaks.toml', '--redact', ...extra],
    install: 'winget install Gitleaks.Gitleaks   (or docker)',
  });
}
report.finish();
