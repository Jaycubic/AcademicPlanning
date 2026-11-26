# PHASE 13 — Deployment, Observability, and Production Release Gates

**Goal:** deploy the Rust Electives service as a private, independently supervised service and release gradually, with reversible migrations, privacy-safe observability and an operational rollback path.

## 1. Deployment topology

```text
Browser --HTTPS--> existing reverse proxy / Node.js
                         |
                         | private loopback/private socket
                         v
                   Rust Electives API
                         |
                         v
                    PostgreSQL
                         ^
                         |
                  bounded mail worker
                         |
                         v
                    SMTP provider
```

Deploy API and mail outbox worker as separate process roles from one codebase if that simplifies operational control. They must share durable PostgreSQL state, but use distinct bounded connection budgets and graceful-shutdown behavior. No public port directly reaches Rust.

Use an existing service deployment convention if it is reliable; otherwise add systemd units with dedicated unprivileged user, restricted filesystem permissions, environment-file permissions, restart policy, resource controls where supported, and explicit working directory. Do not copy `.env` secrets into build artifacts.

## 2. Configuration required at startup

- database connection URL via the approved secret mechanism;
- private listen address and port selected after server inventory;
- internal Node-to-Rust authentication key or signing key reference;
- allowed public origin/CSRF policy;
- OTP TTL, attempts, resend cooldown and per-ID/IP/global rate limits;
- session idle/absolute expiration;
- SMTP configuration and sender identity;
- worker concurrency/batch/retry/lease settings;
- DB pool max/acquire timeout and SQL statement/lock timeout;
- max request body, allowed campaign policy limits, log level, metrics bind address;
- deployment version and build ID.

Fail at startup if required security settings are absent. Do not have a “development fallback secret” that becomes accepted in production. Don't log secret values on validation failure.

## 3. Health and readiness

Provide separate endpoints/metrics:

- liveness: process/event loop is alive; no public DB info;
- readiness: DB connection test succeeds and migrations/schema version is supported;
- mail readiness/queue age: expose operational metrics to monitoring, not public student response;
- startup schema check: ensure required migrations exist and no incompatible schema version.

A mail provider outage should not make pure read-only portal health appear like the process is dead, but OTP request availability must be shown as degraded if it cannot queue mail durably or if the queue is beyond a defined limit.

## 4. Structured observability

Required metrics, with safe labels only:

- HTTP request count/latency/error by route template and status class;
- active requests, timeouts and rate-limit counts;
- database pool active/idle/wait time, query latency, lock wait, transaction rollback count;
- option source row counts and invalid/excluded candidate counts;
- OTP request/verify outcomes by reason category (no student identifier label), outbox age/retry/dead-letter counts;
- submission success/conflict/validation failure counts, idempotency replay count;
- campaign state and policy version (avoid labels with high-cardinality or personal data);
- process RSS, CPU, restart/OOM events, Tokio task/thread indicators if feasible;
- request correlation ID and build version in structured logs.

Never log raw OTP, cookies, bearer/internal service secrets, full student ID/email, full student selection contents or SQL credentials. If a support lookup needs an identity, use a carefully controlled audit lookup rather than embedding an identifier in ordinary logs/metric labels.

## 5. Data retention, privacy, and audit

- OTP plaintext exists only in the short-lived outbox payload needed to send mail; expire/delete after send or challenge expiry. Prefer encrypted short-lived payloads or reconstructable secure message jobs.
- Persist OTP hash/HMAC with challenge expiry, attempt count and consumed time; don't store reusable plaintext codes.
- Store audit events for auth, campaign transitions, policy publication, submissions, overrides and course-drop impacts.
- Separate normal operational logs from high-sensitivity audit data and restrict access accordingly.
- Define retention for stale challenges, revoked sessions, idempotency records, outbox successes and audit history; cleanup jobs must be bounded and indexed.
- Backups/restores must include portal tables and test restoring into staging.
- Document who can read student choices and which export/report roles are authorized.

## 6. Rollout plan

1. Deploy schema migrations to staging and verify backup/restore.
2. Deploy Rust service with portal disabled and no public student route.
3. Run smoke, contract, mail, concurrency, load and device suites.
4. Configure a test campaign with synthetic users and test mail.
5. Run admin preview and confirm candidate/drop coverage with planning owner.
6. Enable a small internal pilot or nominated test cohort.
7. Run a real campaign in shadow/limited mode only after academic and security approvals.
8. Expand cohort only if metrics and support procedure remain within SLO.

Feature flags must be server-enforced. Hiding a button in React is not a security control.

## 7. Rollback strategy

- Rust feature can be disabled without disabling the existing deterministic AcademicPlanning module.
- Node route returns a stable maintenance response while portal feature is off.
- Existing committed submissions remain in PostgreSQL and are never erased during rollback.
- Prefer additive schema migrations; do not deploy destructive down-migrations while submissions exist.
- Roll back application code independently from compatible schema. If schema downgrade is unsafe, disable portal and deploy a forward fix.
- Keep a documented procedure for closing an active campaign, preventing new submissions and preserving audit history.
- Test rollback and restore in staging before release.

## 8. Release gates (all required)

- [ ] Data owner signs source map and course-decision truth table.
- [ ] Academic owner signs credit policy, cohort version and whether 18-credit target applies.
- [ ] Information security approves authentication, cookie, OTP, proxy signing, CSRF and logging model.
- [ ] Migrations and backup/restore validated.
- [ ] All development and PostgreSQL concurrency tests pass.
- [ ] Staging load/stress/soak/device tests meet agreed targets.
- [ ] Idempotency, dropped-course race and duplicate-submit tests pass.
- [ ] Mail outbox has tested retry, dead-letter and recovery behavior.
- [ ] Support and incident runbook exists.
- [ ] Rollback has been rehearsed.
- [ ] No test uses real student contacts or writes into official course registration without approved integration.
- [ ] Product owner explicitly approves what “submitted elective” means: preference, requested selection, reserved seat, or official registration.
