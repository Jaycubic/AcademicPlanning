// SEC-5 Infrastructure / supply chain: Trivy (vulns + secrets + misconfig for systemd units, YAML, Dockerfiles)
// and SBOM generation (CycloneDX) for the Node apps and the Rust services.
import path from 'node:path';
import { ROOT, createReport, runTool, has, run, reportDir } from './lib/tool.mjs';

const id = 'sec-iac-sbom';
const report = createReport(id);
const out = reportDir(id);

runTool(report, {
  name: 'trivy fs (vuln, secret, misconfig; HIGH+)',
  bin: 'trivy',
  args: ['fs', '--scanners', 'vuln,secret,misconfig', '--severity', 'HIGH,CRITICAL', '--ignore-unfixed', '--skip-dirs', 'node_modules,target,dist,reports',
    '--exit-code', '1', '--format', 'sarif', '--output', path.join(out, 'trivy.sarif'), ROOT],
  docker: ['run', '--rm', '-v', `${ROOT}:/src`, 'aquasec/trivy', 'fs', '--scanners', 'vuln,secret,misconfig', '--severity', 'HIGH,CRITICAL',
    '--ignore-unfixed', '--skip-dirs', 'node_modules,target,dist,reports', '--exit-code', '1', '/src'],
  install: 'winget install AquaSecurity.Trivy   (or docker)',
});

// SBOMs
if (has('npx')) {
  for (const [label, dir] of [['server', 'server'], ['frontend', 'Code']]) {
    const code = run(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['--yes', '@cyclonedx/cyclonedx-npm@1.19.3', '--omit', 'dev',
      '--output-format', 'JSON', '--output-file', path.join(out, `sbom-${label}.cdx.json`), '--ignore-npm-errors'], { cwd: path.join(ROOT, dir), shell: process.platform === 'win32' });
    code === 0 ? report.pass(`SBOM ${label} (CycloneDX)`) : report.fail(`SBOM ${label}`, `exit ${code}`);
  }
} else report.skip('SBOM npm', 'npx not found');

if (has('cargo-cyclonedx')) {
  const code = run('cargo', ['cyclonedx', '--format', 'json', '--all']);
  code === 0 ? report.pass('SBOM rust (CycloneDX)') : report.fail('SBOM rust', `exit ${code}`);
} else report.skip('SBOM rust', 'cargo-cyclonedx not found', 'cargo install cargo-cyclonedx --locked');
report.finish();
