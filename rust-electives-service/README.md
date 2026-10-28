# Course Electives service

The Rust API is an internal service behind the Express API. It defaults to
`127.0.0.1:8051`; expose it only through the Node proxy at
`/api/electives-portal/v1`. The service does not run database migrations at
startup.

## Configuration

Environment values are loaded from `server/.env`, `../server/.env`, or `.env`
relative to the process working directory, in that order. Set
`ELECTIVES_ENV_FILE` to select an explicit file. Values already injected into
the process environment take precedence. Use [`.env.example`](./.env.example)
as a template; replace all placeholders with locally generated/deployment
values. In deployment, the systemd unit reads the shared
`/opt/View/AcademicPlanning/server/.env`; copy only the needed service values
there. Never commit secrets or put them in deployment manifests.

Required service settings:

| Variable | Purpose |
|---|---|
| `ELECTIVES_DATABASE_URL` | PostgreSQL URL; otherwise the service uses the existing `DBP_HOST`, `DBP_PORT`, `DBP_NAME`, `DBP_USER`, and `DBP_PASSWORD` settings. |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT` | Existing MySQL settings from `server/config/database.js`; Rust uses these to connect to the `studentdata` identity table. Defaults match the Node configuration (`studenttracking`, `root`, empty password, `localhost`, `3306`). |
| `ELECTIVES_INTERNAL_KEY` | Shared Node-to-Rust key, at least 32 bytes. |
| `ELECTIVES_STAFF_ASSERTION_KEY` | Shared HMAC key for short-lived, Node-signed administrator assertions, at least 32 bytes. |
| `ELECTIVES_OTP_HMAC_KEY` | At least 32 bytes; used for OTP digests and keyed rate-limit identifiers. |
| `ELECTIVES_OUTBOX_ENCRYPTION_KEY` | Base64 encoding of exactly 32 random bytes, used for encrypted mail recipients and content. |
| `ELECTIVES_ALLOWED_ORIGIN` | Exact browser origin, including scheme and host, matching the Express deployment. |
| `ELECTIVES_SMTP_HOST`, `ELECTIVES_SMTP_PORT` | SMTP host and port. |
| `ELECTIVES_SMTP_USER`, `ELECTIVES_SMTP_PASSWORD`, `ELECTIVES_SMTP_FROM` | SMTP credentials and the sender mailbox. |

Set `ELECTIVES_SERVICE_URL` and the same internal/assertion keys in the Node
server environment. Additional pool, request, session, OTP, and outbox limits
have bounded defaults in `src/config.rs`. Set `ELECTIVES_COOKIE_SECURE=true`
when served over HTTPS; the session cookie is HTTP-only, same-site, path-scoped,
and backed by a hashed token in PostgreSQL.

At startup, the service rejects a MySQL identity column whose declared type is
not character-based. It does not cast a numeric ID to text, preserving exact
identifier semantics. The table is `studentdata`; the source columns are
`Student Cvue No.` and `Email ID`, as mapped by `server/models/StudentData.js`.
Live uniqueness, email quality, update behavior, and staging connectivity
still require authorized verification. Ensure the configured MySQL account
has only the read permissions the service needs.

## Schema and operation

1. Review and manually apply `server/db/migrations/20261027_electives_portal.sql`
   to a backed-up PostgreSQL staging database before starting the service. It
   requires the existing `app.plan_cycle` and PostgreSQL's built-in
   `gen_random_uuid()`; it does not install extensions or modify unrelated
   planning migrations.
2. Keep the service bound to loopback/private networking and configure Node as
   its only API gateway. The proxy requires existing administrator authentication
   for `/admin` and does not forward the browser's staff token to Rust.
3. Configure and test SMTP delivery with a staging sink. The worker claims
   encrypted outbox rows with leases and bounded retries; delivery is
   at-least-once if SMTP accepts a message but the subsequent database update
   fails.
4. Administrator-created elective cycles bind an exact planning-cycle academic
   year (`YYYY-YY`), batch, semester, program level, and optional Annexure
   department. The cycle policy requires a maximum elective count and supports
   tagged group rules, e.g.
   `{"Category":{"minCount":1,"maxCount":2}}`. Group tags match allocation
   `category` or `attribute`.
5. Publication is explicit. Missing course decisions block publication and
   create resolution items. Students see only `ELIGIBLE`/saved `SELECTED`
   elective allocations with an explicit `ACTIVE` course decision.

The course-drop trigger invalidates current student submissions that include a
dropped course, preserves prior submission items and audit events, and changes
the exact unlocked elective allocation from `SELECTED` to `REMOVED` in the same
transaction. If that allocation is locked, the Course Review drop transaction
is rejected rather than leaving stale selected headcount. There is no separate
seat reservation; `SELECTED` only contributes to planning headcount. The
service does not enforce prerequisites, timetable conflicts, or seat
availability without verified authoritative sources.

## Local checks and release gates

Use `make build`, `make check`, and `make test` from this directory for local
validation. On the deployment host, `make install` builds the release binary,
installs `deploy/rust-electives-service.service` into systemd, and enables it
at boot. The unit expects the service at
`/opt/View/AcademicPlanning/rust-electives-service`, runs as `jofrey`, and
loads `/opt/View/AcademicPlanning/server/.env`; adjust the unit file if the
deployment paths or service account differ. Start it with `make start`.
`make stop`, `make restart`, `make status`, and `make logs` operate on the
systemd unit. `make health` checks the loopback liveness endpoint on port
`8051` by default; override `PORT` or `HEALTH_URL` when needed. `make run`
starts the service in the foreground.

The equivalent direct checks are `cargo fmt --check`, `cargo check`, and
`cargo test`;
run the Code package build/tests from `Code/` and the planning service tests
from `server/`. These tools require their normal Rust and Node toolchains.
The SQL migration is not run by the service.

Before release, an authorized operator must validate the migration and trigger
against staging; confirm exact MySQL column types, uniqueness, email quality,
and source-data semantics; test the Node proxy and administrator assertion;
test SMTP via a sink; exercise concurrent submission/drop transactions;
complete browser/mobile, load/soak, backup/restore, and deployment checks. No
live database or production environment was available during implementation.
