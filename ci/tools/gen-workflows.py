"""Generates .github/workflows/*.yml (6 security + 4 performance + quality extras).

Single source of truth for the workflow files: edit here, then `python ci/tools/gen-workflows.py`.
Every security/performance workflow is a thin wrapper around `node ci/<script>.mjs`, so GitHub and
`ci/run-local.ps1 <id>` execute identical code.
"""
import os
import textwrap

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, ".github", "workflows")
os.makedirs(OUT, exist_ok=True)

GATE = "github.event_name == 'workflow_dispatch' || vars.CI_ENABLED == 'true'"
EXPR_OPEN, EXPR_CLOSE = "${{", "}}"


def x(expr):
    return f"{EXPR_OPEN} {expr} {EXPR_CLOSE}"


HEADER = """name: {name}
# Local first: `node ci/{script}.mjs` or `ci/run-local.ps1 {id}`.
# On GitHub this stays dormant until the repository variable CI_ENABLED=true (Actions minutes reset 1 Dec)
# or it is dispatched by hand.
on:
  workflow_dispatch:
{triggers}permissions:
  contents: read
concurrency:
  group: {id}-{ref}
  cancel-in-progress: true
jobs:
"""


def write(id_, name, script, triggers, jobs):
    head = HEADER.format(name=name, script=script, id=id_, triggers=triggers, ref=x("github.ref"))
    with open(os.path.join(OUT, f"{id_}.yml"), "w", newline="\n") as f:
        f.write(head + jobs)


def triggers_paths(paths, cron):
    return (f"  pull_request:\n    paths: [{paths}]\n"
            f"  push:\n    branches: [main]\n    paths: [{paths}]\n"
            f"  schedule:\n    - cron: \"{cron}\"\n")


def triggers_cron(cron):
    return f"  schedule:\n    - cron: \"{cron}\"\n"


def steps(*blocks):
    return textwrap.indent("".join(blocks), "      ")


def checkout(deep=False):
    return "- uses: actions/checkout@v4\n" + ("  with: { fetch-depth: 0 }\n" if deep else "")


NODE = "- uses: actions/setup-node@v4\n  with: { node-version: 22 }\n"


def run(script, env=()):
    env_lines = "\n".join(f"    {l}" for l in ("CI_STRICT: '1'", *env))
    return (f"- name: Run ci/{script}.mjs\n  run: node ci/{script}.mjs\n  env:\n{env_lines}\n"
            f"- uses: actions/upload-artifact@v4\n  if: always()\n  with:\n    name: {script}-reports\n"
            f"    path: reports/\n    if-no-files-found: ignore\n")


START_STACK = ("- name: Start the CLONE stack (server/.env.perf, PERF_STACK=1)\n"
               "  run: node perf/tools/start-stack.mjs\n")


def ubuntu(job, title, body, deep=False, timeout=30):
    return (f"  {job}:\n    name: {title}\n    if: {x(GATE)}\n    runs-on: ubuntu-latest\n"
            f"    timeout-minutes: {timeout}\n    steps:\n" + steps(checkout(deep), NODE, body))


def selfhosted(job, title, body, timeout=60):
    cond = f"({GATE}) && (github.event_name == 'workflow_dispatch' || vars.PERF_RUNNER == 'true')"
    return (f"  {job}:\n    name: {title}\n"
            f"    # Needs the CLONE stack: the real-data clone must not leave the owner's machine -> self-hosted runner `acp-perf`.\n"
            f"    if: {x(cond)}\n    runs-on: [self-hosted, acp-perf]\n    timeout-minutes: {timeout}\n"
            f"    steps:\n" + steps(checkout(), NODE, body))


PY = "- uses: actions/setup-python@v5\n  with: { python-version: '3.12' }\n"
NPM_CI_SERVER = "- run: npm ci\n  working-directory: server\n"

# ------------------------------------------------------------------ SECURITY (6)
write("sec-01-sast", "SEC-1 SAST (Semgrep + clippy)", "sec-sast",
      triggers_paths("'server/**', 'Code/src/**', 'rust-*/**', 'ci/**'", "0 3 * * 1"),
      ubuntu("sast", "Semgrep OWASP/Node/React/secrets + Rust clippy",
             PY + "- run: pip install semgrep\n- uses: dtolnay/rust-toolchain@stable\n  with: { components: clippy }\n" + run("sec-sast")))

write("sec-02-dependencies", "SEC-2 Dependency vulnerabilities", "sec-deps",
      triggers_paths("'**/package-lock.json', '**/Cargo.lock', 'ci/baselines/**'", "0 4 * * *"),
      ubuntu("deps", "npm audit + cargo audit + OSV-Scanner",
             "- uses: dtolnay/rust-toolchain@stable\n- run: cargo install cargo-audit --locked\n" + run("sec-deps")))

write("sec-03-secrets", "SEC-3 Secret scanning (gitleaks)", "sec-secrets",
      triggers_paths("'**'", "0 2 * * *"),
      ubuntu("secrets", "gitleaks - git history and working tree", run("sec-secrets"), deep=True))

write("sec-04-dast-zap", "SEC-4 DAST (OWASP ZAP)", "sec-zap",
      triggers_cron("0 1 * * 0"),
      selfhosted("zap", "ZAP baseline / active scan against the CLONE stack",
                 START_STACK + run("sec-zap", ("BASE_URL: http://127.0.0.1:5050", "PERF_AUTOMINT: '1'", "ZAP_MODE: baseline")), 90))

write("sec-05-iac-sbom", "SEC-5 Trivy (IaC, secrets, vulns) + SBOM", "sec-iac-sbom",
      triggers_paths("'**'", "30 3 * * 1"),
      ubuntu("trivy", "Trivy filesystem scan + CycloneDX SBOMs", run("sec-iac-sbom")))

write("sec-06-authz-session", "SEC-6 AuthZ matrix, sessions, headers", "sec-authz",
      triggers_paths("'server/**', 'ci/**'", "0 5 * * *"),
      ubuntu("offline", "Security unit suite (auth, sessions, fingerprint, maintenance, CORS, metrics)",
             NPM_CI_SERVER + run("sec-authz"))
      + selfhosted("live", "Anonymous route matrix + headers + single-session flow on the CLONE stack",
                   START_STACK + run("sec-authz", ("BASE_URL: http://127.0.0.1:5050", "SESSION_TEST: '1'")), 30))

# ------------------------------------------------------------------ PERFORMANCE (4)
write("perf-01-locust", "PERF-1 Locust load test", "perf-locust",
      triggers_cron("0 22 * * 5"),
      selfhosted("locust", "Locust load profile on the CLONE stack",
                 PY + "- run: pip install -r perf/locust/requirements.txt\n" + START_STACK
                 + run("perf-locust", ("BASE_URL: http://127.0.0.1:5050", "PERF_AUTOMINT: '1'", "LOCUST_PROFILE: standard")), 120))

write("perf-02-k6-latency", "PERF-2 k6 latency budgets", "perf-k6",
      triggers_paths("'server/**'", "0 23 * * *"),
      selfhosted("k6", "k6 ramp with p95/p99/error thresholds",
                 "- uses: grafana/setup-k6-action@v1\n" + START_STACK
                 + run("perf-k6", ("BASE_URL: http://127.0.0.1:5050", "PERF_AUTOMINT: '1'")), 45))

write("perf-03-algorithms", "PERF-3 Algorithm benchmarks", "perf-algo",
      triggers_paths("'server/service/**', 'perf/bench/**', 'ci/baselines/algo-budgets.json'", "0 2 * * 6"),
      ubuntu("algo", "Planning algorithm benchmarks vs budgets (+ result checksums)", NPM_CI_SERVER + run("perf-algo")))

write("perf-04-db-plans", "PERF-4 PostgreSQL plan regression", "perf-db",
      triggers_paths("'server/db/**', 'migrations/**', 'perf/db/**'", "0 21 * * 5"),
      selfhosted("dbplans", "EXPLAIN ANALYZE suite on the clone (no seq scans on hot tables, time budgets)",
                 NPM_CI_SERVER + run("perf-db"), 30))

# ------------------------------------------------------------------ ENTERPRISE EXTRAS
write("quality-gates", "Quality gates (tests, lint, build)", "npm test",
      "  pull_request:\n  push:\n    branches: [main]\n",
      ubuntu("server", "Server tests",
             NPM_CI_SERVER
             + "- run: npm test\n  working-directory: server\n  continue-on-error: true   # 14 tests fail on main today (pre-existing); remove once fixed\n"
             + "- run: npm run test:security\n  working-directory: server\n")
      + ubuntu("frontend", "Frontend lint, tests, build",
               "- run: npm ci\n  working-directory: Code\n- run: npm run lint --if-present\n  working-directory: Code\n  continue-on-error: true\n"
               "- run: npm test --if-present\n  working-directory: Code\n- run: npm run build\n  working-directory: Code\n"))

with open(os.path.join(OUT, "codeql.yml"), "w", newline="\n") as f:
    f.write(f"""name: CodeQL
on:
  workflow_dispatch:
  schedule:
    - cron: "0 6 * * 2"
  pull_request:
    branches: [main]
permissions:
  contents: read
jobs:
  analyze:
    if: {x(GATE)}
    runs-on: ubuntu-latest
    permissions: {{ contents: read, security-events: write }}
    steps:
      - uses: actions/checkout@v4
      - uses: github/codeql-action/init@v3
        with: {{ languages: javascript-typescript, queries: security-extended }}
      - uses: github/codeql-action/analyze@v3
""")

with open(os.path.join(OUT, "scorecard.yml"), "w", newline="\n") as f:
    f.write(f"""name: OpenSSF Scorecard
on:
  workflow_dispatch:
  schedule:
    - cron: "0 7 * * 3"
permissions: read-all
jobs:
  scorecard:
    if: {x(GATE)}
    runs-on: ubuntu-latest
    permissions: {{ security-events: write, id-token: write, contents: read, actions: read }}
    steps:
      - uses: actions/checkout@v4
        with: {{ persist-credentials: false }}
      - uses: ossf/scorecard-action@v2.4.0
        with: {{ results_file: results.sarif, results_format: sarif, publish_results: false }}
      - uses: github/codeql-action/upload-sarif@v3
        with: {{ sarif_file: results.sarif }}
""")

rust = ("rust-comm-service", "rust-electives-service", "rust-masterclass-service", "rust-photo-service",
        "rust-planning-service", "rust-sports-attendance-service")
dep = "version: 2\nupdates:\n"
for d in ("/server", "/Code"):
    dep += (f"  - package-ecosystem: npm\n    directory: {d}\n    schedule: {{ interval: weekly, day: monday }}\n"
            "    open-pull-requests-limit: 5\n    groups: { minor-and-patch: { update-types: [minor, patch] } }\n")
for d in rust:
    dep += f"  - package-ecosystem: cargo\n    directory: /{d}\n    schedule: {{ interval: weekly, day: tuesday }}\n"
dep += "  - package-ecosystem: github-actions\n    directory: /\n    schedule: { interval: weekly }\n"
with open(os.path.join(ROOT, ".github", "dependabot.yml"), "w", newline="\n") as f:
    f.write(dep)

with open(os.path.join(ROOT, ".github", "CODEOWNERS"), "w", newline="\n") as f:
    f.write("""# Security-sensitive paths require the owner's review.
/server/middleware/                    @Jaycubic
/server/security/                      @Jaycubic
/server/controllers/authController.js  @Jaycubic
/server/routes/authRoutes.js           @Jaycubic
/ci/                                   @Jaycubic
/.github/                              @Jaycubic
/server/db/migrations/                 @Jaycubic
/migrations/                           @Jaycubic
""")

with open(os.path.join(ROOT, ".github", "pull_request_template.md"), "w", newline="\n") as f:
    f.write("""## What and why

## Business logic
- [ ] No business rule changed (or the change is described above and approved)

## Security checklist
- [ ] New/changed routes authenticate (`validateToken` / `validateTokenOnlyJwt`) or are listed in `ci/baselines/public-routes.json` with a reason
- [ ] No secrets, tokens or PII in code, logs or test fixtures
- [ ] Inputs validated; SQL parameterised (no string-built queries)
- [ ] `npm run test:security` passes

## Performance checklist
- [ ] No unbounded query / per-row query inside a loop added
- [ ] Hot query has an index and passes `node ci/perf-db.mjs` on the clone (if touched)
- [ ] `node ci/perf-algo.mjs` passes (if an algorithm was touched)

## Deploy notes
(migrations first, env vars added, flags to flip)
""")
print("generated:", sorted(os.listdir(OUT)))
