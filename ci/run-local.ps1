<#
.SYNOPSIS
  Run the security / performance workflows locally (GitHub Actions minutes reset on 1 Dec).

.EXAMPLE
  ./ci/run-local.ps1 -List
  ./ci/run-local.ps1 sec-authz
  ./ci/run-local.ps1 -All                       # every check that does not need the clone stack
  ./ci/run-local.ps1 -All -WithStack            # also the ones that need server/.env.perf + a running clone stack
  ./ci/run-local.ps1 perf-locust -Profile stress

  Each name maps to ci/<name>.mjs - the same file the GitHub workflow runs. A missing tool is reported as
  SKIPPED with its install command (not as a pass). Use -Strict to turn SKIPPED into a failure like CI does.
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)] [string] $Name,
  [switch] $List,
  [switch] $All,
  [switch] $WithStack,
  [switch] $Strict,
  [ValidateSet('standard', 'stress')] [string] $Profile = 'standard',
  [string] $BaseUrl = 'http://127.0.0.1:5050'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$checks = [ordered]@{
  'sec-sast'     = @{ needsStack = $false; what = 'SEC-1  Semgrep + clippy' }
  'sec-deps'     = @{ needsStack = $false; what = 'SEC-2  npm audit / cargo audit / OSV' }
  'sec-secrets'  = @{ needsStack = $false; what = 'SEC-3  gitleaks (history + tree)' }
  'sec-zap'      = @{ needsStack = $true;  what = 'SEC-4  OWASP ZAP (clone stack)' }
  'sec-iac-sbom' = @{ needsStack = $false; what = 'SEC-5  Trivy + SBOM' }
  'sec-authz'    = @{ needsStack = $false; what = 'SEC-6  AuthZ/session/header tests (live part needs stack)' }
  'perf-locust'  = @{ needsStack = $true;  what = 'PERF-1 Locust load (clone stack)' }
  'perf-k6'      = @{ needsStack = $true;  what = 'PERF-2 k6 latency budgets (clone stack)' }
  'perf-algo'    = @{ needsStack = $false; what = 'PERF-3 algorithm benchmarks' }
  'perf-db'      = @{ needsStack = $true;  what = 'PERF-4 PostgreSQL plans (clone DB)' }
}

if ($List -or (-not $Name -and -not $All)) {
  $checks.GetEnumerator() | ForEach-Object { '{0,-14} {1}{2}' -f $_.Key, $_.Value.what, $(if ($_.Value.needsStack) { '   [needs clone stack]' } else { '' }) }
  return
}

if ($Strict) { $env:CI_STRICT = '1' }
$env:BASE_URL = $BaseUrl
if ($Profile -eq 'stress') { $env:LOCUST_PROFILE = 'stress' }

function Invoke-Check([string] $n) {
  Write-Host "`n################ $n ################" -ForegroundColor Cyan
  & node "ci/$n.mjs"
  return $LASTEXITCODE
}

$targets = if ($All) { $checks.Keys | Where-Object { $WithStack -or -not $checks[$_].needsStack } } else { @($Name) }
foreach ($t in $targets) { if (-not $checks.Contains($t)) { throw "unknown check '$t' (use -List)" } }

if (($targets | Where-Object { $checks[$_].needsStack }) -and -not (Test-Path 'server/.env.perf')) {
  Write-Warning 'server/.env.perf is missing: stack-dependent checks will be skipped or refused. See perf/README.md.'
}
if (($targets | Where-Object { $checks[$_].needsStack }) -and (Test-Path 'server/.env.perf')) {
  & node perf/tools/start-stack.mjs
  if ($LASTEXITCODE -ne 0) { throw 'could not start the clone stack (see message above)' }
  $env:PERF_AUTOMINT = '1'
}

$failed = @()
foreach ($t in $targets) { if ((Invoke-Check $t) -ne 0) { $failed += $t } }

Write-Host "`n================ SUMMARY ================" -ForegroundColor Cyan
foreach ($t in $targets) { '{0,-14} {1}' -f $t, $(if ($failed -contains $t) { 'FAIL' } else { 'ok' }) }
if ($failed.Count -gt 0) { exit 1 }
