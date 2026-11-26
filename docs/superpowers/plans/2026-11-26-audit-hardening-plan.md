# Academic Planning — Audit & Hardening Plan

Branch: `audit/security-performance-hardening` (nothing here is deployed or pushed until the owner says so).

## Global constraints (binding, from the owner)

1. **Business logic does not change.** Only security, speed, efficiency and defect fixes. If a fix would change an
   observable business result, it is NOT done; it is ledgered as a finding.
2. **Production data is never touched.** All load/stress/UI testing runs against a CLONE database
   (`academicplanning_perf`), never `academicplanning`. `server/.env` points at production: never start the server
   from a developer machine with it. A separate `server/.env.perf` is used for every test stack.
3. **The shared server (delloldserver, 16 cores / 7.9 GB RAM / ~15 other PM2 apps / 12 GB free disk) is not a load-test
   target.** Stress tests run on the developer machine or a dedicated host against the clone only.
4. **Workflows run locally for now** (GitHub Actions minutes reset 1 Dec). Every workflow is a thin wrapper over a
   script in `ci/`, so `ci/run-local.ps1 <name>` and GitHub run the identical command.
5. No security configuration change on the server, no destructive operation, no deploy, without the owner's go-ahead.

## Phases

### Phase 0 — Baseline (done in setup)
- `npm test` in `server/`: 263 tests, 249 pass, 14 fail BEFORE any change (model-association load + DB-dependent
  suites). Any new failure after this point is mine.

### Phase 1 — Security fixes (code, TDD where unit-testable)
| ID | Finding | Fix (no business-logic change) |
|----|---------|--------------------------------|
| S1 | `auth.validateToken` prints the decoded JWT (userId, fpHash, role) with `console.log` on every request | remove token/PII logging; use `logger.debug` without payload |
| S2 | 10 route groups have no authentication: `/api/students` (incl. create/PATCH/DELETE, photo upload, parents' info), `/api/legal-documents` CRUD, `/api/employee(s)`, `/api/export/audit-excel`, `/api/pg-export`, `/api/save-audit`, `/api/others-shortfall`, `/api/specialization-repair` (trigger), `/api/dashboard/*`, `/api/footer` | require a valid session (`validateTokenOnlyJwt`: signature + revocation, NO device-fingerprint so existing front-end calls cannot break). Public-by-design reads stay public (see ledger). |
| S3 | Socket.IO / Yjs endpoint has no authentication | handshake middleware validating the same JWT |
| S4 | `cors({origin:true, credentials:true})` reflects any origin with credentials | env-driven allowlist `CORS_ALLOWED_ORIGINS`; unset = current behaviour + loud warning (mechanism shipped, activation is a config step) |
| S5 | webhook secret compared with `!==` | `crypto.timingSafeEqual` |
| S6 | multer upload to a fixed dir trusting client MIME only | keep behaviour, add extension/magic-byte check |
| S7 | `/api/Photos` static mount is unauthenticated and serves student photos | flagged; auth added only if front-end verified |
| S8 | dead `LoginController.js` issues 365-day JWTs with `secure:false` | not mounted anywhere; ledger as "delete" recommendation |
| S9 | no `npm audit`/`cargo audit` baseline | produce baseline, upgrade only patch/minor with passing tests |

### Phase 2 — Performance / algorithms
| ID | Item |
|----|------|
| P1 | add `compression` middleware (JSON responses are uncompressed) |
| P2 | hot-path logging: 1,351 `console.*` calls write synchronously to the PM2 log file; replace in `middleware/` first, then top offenders |
| P3 | read-only `EXPLAIN` of the hottest queries on production (read-only transaction) → index proposals as a migration file, applied to the CLONE first |
| P4 | N+1 patterns (19 loop-with-await sites) and 342 unbounded `findAll` → measure first; fix only provably result-identical cases |
| P5 | algorithm benchmark harness for the allocation / generation engines (`perf/bench/`) with a stored baseline |
| P6 | Prometheus `/metrics` (token-protected) so Grafana can show Node/Event-loop/HTTP latency |

### Phase 3 — CI: 6 security + 4 performance workflows (`.github/workflows/`, `ci/`)
Security: `sec-sast` (Semgrep + ESLint-security), `sec-dependencies` (npm audit + cargo audit + OSV),
`sec-secrets` (gitleaks), `sec-zap` (OWASP ZAP baseline + API scan against the perf stack), `sec-container-iac`
(Trivy fs/config), `sec-authz-matrix` (custom: every route must reject anonymous calls — our own test).
Performance: `perf-locust` (load), `perf-k6-smoke` (latency budget gate), `perf-algorithms` (benchmarks vs
baseline), `perf-db-explain` (EXPLAIN/index regression on the clone). Grafana + Prometheus via
`perf/docker-compose.yml`.

### Phase 4 — Clone database + test stack
`ci/perf/clone-db.sh` (pg_dump | psql into `academicplanning_perf`, row-count parity check, never writes the source).

### Phase 5 — UI force-test
Playwright run over every sidebar route and every button, against the perf stack, recording console errors,
failed requests and dead links. Bugs found are fixed or ledgered.

### Phase 6 — Whole-branch review, report.

## Out of scope (ledgered, not done)
Deploying, rotating secrets, changing the server firewall/Postgres config, changing any business rule.
