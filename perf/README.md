# Performance & security test stack (CLONE only)

Everything here runs against a **clone** of the database, never `academicplanning`. Tooling refuses otherwise
(`ci/lib/tool.mjs`, `perf/tools/start-stack.mjs`, `ci/perf-db.mjs`, `ci/perf/clone-db.sh`).

## 0. Why not on the production server
`delloldserver` hosts ~15 other PM2 apps, has 7.9 GB RAM (2 GB swap in use) and 12 GB free disk. A stress test there
would degrade every other system. Run the stack on a developer machine or a dedicated host.

## 1. Create the clone database
On the machine that can reach the production Postgres (read-only access is enough):

```bash
ci/perf/clone-db.sh                       # createdb academicplanning_perf + snapshot restore + row-count parity check
ci/perf/clone-db.sh --recreate            # refresh it (drops only a *_perf database)
ci/perf/clone-db.sh --dump-file acp.dump  # or export a file to restore on another host
```

The clone contains **real student data**. Keep it on machines you already trust with that data, do not copy it to
shared CI. (GitHub-hosted runners never see it: stack-dependent workflows use the self-hosted `acp-perf` runner.)

## 2. Configure the clone stack
1. `copy perf\env\.env.perf.example server\.env.perf` and fill it in. Use **fresh random secrets**
   (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`), never production ones.
2. Postgres host must be local; for a clone on a remote server use an SSH tunnel:
   `ssh -N -L 5433:127.0.0.1:5432 jofrey@192.168.8.10` and set `DBP_PORT=5433`.
3. Redis and MySQL (`studenttracking_perf`) must also be local (the API reads both).

```powershell
node perf/tools/start-stack.mjs      # API on :5050 against the clone, logs in reports/stack/server.log
node perf/tools/stop-stack.mjs
node perf/tools/mint-session.mjs --user-id 1 --username perf-admin --role admin   # prints the accessToken cookie value
```

## 3. Observability (Grafana + Prometheus)
```powershell
$env:PG_EXPORTER_DSN = 'postgresql://perf_user:***@host.docker.internal:5432/academicplanning_perf?sslmode=disable'
$env:METRICS_TOKEN   = '<same value as server/.env.perf>'
docker compose -f perf/docker-compose.yml up -d                 # Prometheus :9090, Grafana :3000
docker compose -f perf/docker-compose.yml --profile load up -d  # + Locust UI :8089 and its exporter
```
Put the same `METRICS_TOKEN` in `perf/prometheus/prometheus.yml` (`credentials:`). Dashboards (provisioned automatically):
**ACP - Application** (RPS, p50/p95/p99, 5xx, slowest routes, event-loop lag, heap, CPU/GC) and
**ACP - Load test, PostgreSQL and Redis**. Alert rules live in `perf/prometheus/alerts.yml`.

## 4. Run the checks
```powershell
./ci/run-local.ps1 -List
./ci/run-local.ps1 -All                    # everything that needs no stack (SAST, deps, secrets, SBOM, authz-offline, algorithms)
./ci/run-local.ps1 -All -WithStack         # + ZAP, Locust, k6, DB plans (needs server/.env.perf)
./ci/run-local.ps1 perf-locust -Profile stress    # 500 users / 10 min
$env:ZAP_MODE='full'; node ci/sec-zap.mjs  # active scan (spider + attack) against the clone
```
Missing tools are reported as `SKIPPED` with the install command; `-Strict` makes that a failure (CI behaviour).

| Check | Tool to install locally |
|---|---|
| sec-sast | `pip install semgrep`, Rust (`rustup`) for clippy |
| sec-deps | `cargo install cargo-audit --locked`, `winget install Google.OSVScanner` |
| sec-secrets | `winget install Gitleaks.Gitleaks` |
| sec-zap / Grafana stack | Docker Desktop |
| sec-iac-sbom | `winget install AquaSecurity.Trivy`, `cargo install cargo-cyclonedx` |
| perf-locust | `pip install -r perf/locust/requirements.txt` |
| perf-k6 | `winget install k6` |

## 5. Turning the GitHub workflows on (after 1 Dec)
Repository variables: `CI_ENABLED=true` (enables the hosted-runner workflows) and `PERF_RUNNER=true` once a
self-hosted runner labelled `acp-perf` exists on the machine holding the clone. Until then workflows only run on manual dispatch.
