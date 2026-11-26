# PHASE 04 — Dedicated Rust Electives Microservice Foundation

**Goal:** create a small, private Rust service that owns elective-portal domain logic and can sustain concurrent short requests on the supplied server without memory spikes.

## 1. Project structure

Create a new repository/directory such as `rust-electives-service/`. Reuse mature conventions from the supplied Rust planning service (Actix Web + Tokio + SQLx/PostgreSQL) where suitable, but do not copy unrelated planning engine or OCR code.

Recommended modules:

```text
src/
  main.rs
  config.rs
  state.rs
  errors.rs
  middleware/internal_auth.rs
  middleware/student_session.rs
  middleware/admin_actor.rs
  routes/health.rs
  routes/auth.rs
  routes/student.rs
  routes/admin.rs
  domain/campaign.rs
  domain/candidate_catalog.rs
  domain/eligibility.rs
  domain/credit_policy.rs
  domain/selection.rs
  domain/course_drop.rs
  repositories/students.rs
  repositories/planning_source.rs
  repositories/campaigns.rs
  repositories/submissions.rs
  repositories/auth.rs
  repositories/outbox.rs
  services/email_outbox.rs
  services/audit.rs
  tests/...
```

Keep SQL in repositories, academic decisions in domain/services, DTO validation at the boundary. Do not place business logic in Actix handlers or the Node proxy.

## 2. Runtime and limited-memory constraints

Supplied host snapshot: Intel Xeon E5620, 16 logical CPUs / 8 physical cores, 7.7 GiB RAM, roughly 4.1 GiB available at the time of capture, and non-trivial swap use. This host runs other services. Treat it as memory-constrained; benchmark the whole system, not only this service.

Requirements:

- Rust async I/O for HTTP, SQL and SMTP; no OCR, image processing, video or large uploads.
- Small JSON payload limit (initial proposal 64 KiB, configurable; only raise if a measured request requires it).
- Configurable Actix worker count with a conservative default of 2–4 workers until benchmarking proves another setting is better. Do not blindly use `num_cpus * 2`.
- A bounded PostgreSQL pool (initial proposal max 6–8 connections, then budget against all existing services and PostgreSQL `max_connections`). The sum of service pool maxima must fit the database connection budget with reserve for migrations/admin/monitoring.
- Bounded mail-outbox concurrency (initial proposal 1–2 deliveries) and bounded batch size. No unbounded spawned task per request.
- Request and database timeouts, graceful shutdown, retry with backoff only for retry-safe operations, and cancellation behavior that does not leave half a selection committed.
- No shared mutable in-memory map as source of truth for OTP attempts, sessions, seat counts, course selections or rate limits.
- Structured `tracing` with request IDs and latency fields. Redact student IDs, emails, OTPs, session tokens and selection payloads from logs.

## 3. Configuration

Use `ELECTIVES_*` names to avoid colliding with existing microservices. Examples (document names, never actual secret values):

```text
ELECTIVES_BIND_ADDR=127.0.0.1
ELECTIVES_PORT=<confirmed free port; inventory with ss -lntp before choosing>
ELECTIVES_DATABASE_URL=<PostgreSQL connection string via service secret environment>
ELECTIVES_INTERNAL_KEY=<required random service-to-service secret>
ELECTIVES_SESSION_PEPPER=<required secret used to protect session token hashes if needed>
ELECTIVES_OTP_HMAC_KEY=<required secret>
ELECTIVES_OUTBOX_ENCRYPTION_KEY=<required key for temporarily encrypted email payload>
ELECTIVES_SMTP_HOST=...
ELECTIVES_SMTP_PORT=...
ELECTIVES_SMTP_USER=...
ELECTIVES_SMTP_PASSWORD=...
ELECTIVES_SMTP_FROM=...
ELECTIVES_DB_POOL_MAX=6
ELECTIVES_HTTP_WORKERS=4
ELECTIVES_MAIL_CONCURRENCY=2
ELECTIVES_REQUEST_TIMEOUT_SECS=10
```

Missing critical secrets must fail startup or fail readiness safely. Do **not** follow supplied legacy services that fall back to a hard-coded internal/JWT secret when environment variables are missing. Never put secret defaults in Rust source, README, test fixtures or systemd unit files. Support systemd `EnvironmentFile` with restrictive permissions or the existing approved secret manager.

## 4. Service-to-service trust

- Bind Rust to `127.0.0.1` or Unix socket only. Confirm it is not exposed publicly in firewall/reverse-proxy rules.
- Internal paths require a high-entropy service key or mTLS-equivalent protection; compare secrets in a constant-time manner where practical.
- Public clients must never be able to set/override internal auth headers. Node strips external copies and injects the key.
- For admin operations, Rust must receive a verified staff actor identity/role from Node using a short-lived signed internal assertion or another explicitly verified mechanism. Rust must not trust plain `X-User-Role` or `X-Actor-Id` headers supplied by a browser.
- Admin authorization is checked in Rust at every mutation. Node's authentication gate is useful, but it is not a replacement for service-side permission checks.
- Health endpoint must return minimal public data. Readiness can check DB connectivity/migration version/mail config without returning connection strings or secrets.

## 5. API and error policy

Define a stable error envelope, e.g. `{ "code": "COURSE_DROPPED", "message": "This course is no longer available.", "request_id": "..." }`. Never return SQL text, stack traces, raw provider errors, internal keys, student record dumps or OTP state. Use suitable status codes: `400` invalid schema, `401` no/invalid student session, `403` authenticated but not authorized, `404` genuinely unknown resource only where enumeration is not a concern, `409` stale version/duplicate/capacity conflict, `422` business policy failure, `429` throttling, `503` dependency unavailable, `502` proxy/upstream error.

For student ID verification, use a generic response for eligible and unknown IDs so account enumeration is not possible.

## Acceptance gate

- [ ] New crate builds with locked dependencies and `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`.
- [ ] Service binds only to private interface and fails safely if required secrets are missing.
- [ ] Pool/worker/body limits are configurable and documented.
- [ ] No unbounded blocking tasks, request-spawned email sends or large-memory work exists.
- [ ] Health/readiness and errors contain no PII/secrets.
