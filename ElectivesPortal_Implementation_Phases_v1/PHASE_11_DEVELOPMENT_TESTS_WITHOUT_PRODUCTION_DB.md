# PHASE 11 — Development Tests Without Production Database Access

**Goal:** make most defects reproducible on a developer laptop before a staging database or production access is available. Do not pretend mocks can prove PostgreSQL concurrency or end-to-end mail delivery; those require later integration tests.

## 1. Test layers

### Layer A — Pure Rust domain unit tests (no DB)

Extract policy decisions into pure functions with typed input/output. Test:

- course candidate eligibility and status/decision truth table;
- credit and group-count calculations;
- duplicate/cross-listed course handling;
- campaign lifecycle transitions;
- deadline boundaries and timezone conversion;
- OTP expiry, attempts, resend limits and state transitions;
- idempotency digest checks;
- generic public responses that do not reveal student-ID existence;
- submitted candidate set validated against current evidence;
- no course/credit/eligibility claim trusted from client input.

Use parameterized tests and property-based tests for arithmetic and selection invariants. Include boundary values: zero credits, decimal credits if allowed, huge input arrays, duplicate identifiers, blank/whitespace student IDs, IDs with leading zeros, dates at exact opening/closing times, and integer/time overflow attempts.

### Layer B — Repository contract tests with fake implementations

Define a `ElectiveRepository` trait (or repository layer) so domain services can be tested with deterministic fakes. Fakes can simulate:

- missing student record, duplicate/inconsistent email row, withdrawn student;
- changed campaign status while client has an old page;
- a course becoming DROPPED after options are loaded;
- corrupted/missing credit/tag/source metadata;
- database timeout/error translated into stable API error;
- SMTP job queued but not yet delivered.

The fake repository must not pretend to validate SQL locking or transaction isolation. Mark such tests as domain-contract tests only.

### Layer C — API/schema/contract tests

- Validate every request/response against a checked-in OpenAPI document or an equivalent Rust-typed contract fixture.
- Assert allowed methods, auth requirements, status codes, stable error codes and no internal fields.
- Test request-body limit, invalid JSON, unexpected fields, headers, cookies, CSRF/Origin and CORS behavior.
- Test Node-to-Rust request signatures/actor claims and ensure forged browser headers are stripped.
- Use a local test mail sink such as Mailpit or a fake SMTP server; never send test OTP to real student addresses.

### Layer D — Disposable PostgreSQL integration

Use Docker/Podman or CI-provisioned PostgreSQL with the exact migration chain. It is not a production DB. The project must run migrations from an empty database.

Test:

- all foreign keys/unique/check constraints;
- transactions fully roll back on validation or capacity failure;
- duplicate idempotency/retry behavior;
- two connections submitting same student simultaneously;
- course drop vs submit transaction race;
- simultaneous last-seat reservation;
- OTP verify/resend attempt count under concurrent transactions;
- atomic outbox claim, lease expiry and worker recovery;
- query plans and indexes using representative row counts (not only 5-row fixtures).

### Layer E — Playwright frontend tests

Use seeded fake API/contract server in CI. Verify flow from ID entry to mock email verification to options to submit receipt. Include timeouts, reload, double-click and browser back/forward. These tests do not need live student records.

### Layer F — Staging tests

Use only a controlled nonproduction database, test mail sink, synthetic student identities, and production-like proxy/TLS configuration. Phase 12 defines load/device tests.

## 2. Rust engineering requirements

- `cargo fmt --check`, `cargo clippy --all-targets --all-features -- -D warnings`, unit tests and integration tests run in CI.
- Avoid `unwrap()` / `expect()` on request data, DB values, env values or network I/O in production request paths.
- Use validated configuration types at startup; fail fast with a redacted configuration error if required config is missing.
- No panics in expected invalid-input paths; return typed errors mapped to stable HTTP codes.
- Use cancellation-safe request handling and graceful shutdown.
- Test both normal and error paths in domain and repository layers.

## 3. Frontend/Node development requirements

Frontend:

```text
npm run lint
npm run build
npm test
npx playwright test
```

Use repository-specific script names if they differ; record the actual commands in `docs/development-tests.md` rather than inventing scripts that don't exist.

Node:

```text
npm run lint
npm test
```

Also test middleware composition, request IDs, API parsing and internal-header removal. Node tests should stub Rust proxy calls, plus contract-test a local Rust service in CI.

## 4. Static/performance checks during coding

Without a production DB, use synthetic fixtures to catch:

- O(n²) duplicate checking on growing course arrays (prefer hash-set / canonical keys);
- per-course/per-student N+1 database access patterns through repository mock call assertions;
- unbounded allocation of vectors/maps from request input;
- accidental synchronous CPU/network work on Tokio executor;
- unbounded retry loops;
- large logs with sensitive values;
- memory growth after repeated campaign option loads/submits in a small soak harness.

Benchmark pure domain functions with Criterion (Rust) or repeatable test timers. These microbenchmarks are diagnostic, not substitutes for realistic database/load tests.

## 5. Required artifacts

The implementation must include:

- `docs/test-strategy.md`: layers, scopes, limitations and owners;
- `docs/test-data.md`: synthetic fixture definitions and privacy safeguards;
- `tests/fixtures/`: scrubbed and synthetic rows only;
- `openapi/electives-portal-v1.yaml` or a maintained typed contract;
- CI workflow to run formatter, lint, unit, domain, contract and frontend tests;
- `tests/README.md` explaining which tests require Docker/PostgreSQL and which can run offline.

Do not check in a copy of real student data or the uploaded handbook-derived student examples.

## Acceptance gate

- [ ] Unit tests run with no database credentials and no external email.
- [ ] Migrations create schema from an empty disposable PostgreSQL instance.
- [ ] Integration tests use two or more independent DB connections for race tests.
- [ ] Contract tests prove public requests cannot forge internal identity.
- [ ] CI runs on every PR and the full suite runs before release.
- [ ] Each test clearly labels whether it verifies domain logic, actual DB concurrency, or end-to-end deployment behavior.
