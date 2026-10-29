# Course Electives service

The Rust API is an internal service behind the Express API. It defaults to
`127.0.0.1:8051`; expose it only through the Node proxy at
`/api/electives-portal/v1`. The service does not run database migrations at
startup.

## Configuration

The service loads only its own `.env` from the service working directory; it
does not load or parse `server/.env`. Values already injected by systemd take
precedence. Copy [`.env.example`](./.env.example) to `.env` in this service
directory, replace the placeholders with this service's database and
credential values, and protect the file from unauthorized access. Never commit
secrets or put them in deployment manifests.

Required service settings:

| Variable | Purpose |
|---|---|
| `ELECTIVES_DATABASE_URL` | PostgreSQL URL; otherwise the service uses the existing `DBP_HOST`, `DBP_PORT`, `DBP_NAME`, `DBP_USER`, and `DBP_PASSWORD` settings. |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT` | MySQL connection settings in this service's own `.env`; Rust uses them to connect to the `studentdata` identity table. Names match the existing Node configuration, but values are independently configured for this service. |
| `ELECTIVES_INTERNAL_KEY` | Shared Node-to-Rust key, at least 32 bytes. |
| `ELECTIVES_STAFF_ASSERTION_KEY` | Shared HMAC key for short-lived, Node-signed administrator assertions, at least 32 bytes. |
| `ELECTIVES_OTP_HMAC_KEY` | At least 32 bytes; used for OTP digests and keyed rate-limit identifiers. |
| `ELECTIVES_OUTBOX_ENCRYPTION_KEY` | Base64 encoding of exactly 32 random bytes, used for encrypted mail recipients and content. |
| `ELECTIVES_ALLOWED_ORIGIN` | Exact browser origin, including scheme and host, matching the Express deployment. |
| `ELECTIVES_SMTP_HOST`, `ELECTIVES_SMTP_PORT` | SMTP host and port. Port `587` uses required STARTTLS; for Gmail use `smtp.gmail.com:587`. |
| `ELECTIVES_SMTP_USER`, `ELECTIVES_SMTP_PASSWORD`, `ELECTIVES_SMTP_FROM` | SMTP credentials and sender display name/mailbox. A display name uses `ELECTIVES_SMTP_USER` as the sender address. |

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
   and then `server/db/migrations/20261029_electives_auth_audit.sql` to a
   backed-up PostgreSQL staging database before starting the service. The
   first migration requires the existing `app.plan_cycle` and PostgreSQL's
   built-in `gen_random_uuid()`; neither migration installs extensions or
   modifies unrelated planning migrations.
2. Keep the service bound to loopback/private networking and configure Node as
   its only API gateway. The proxy requires existing administrator authentication
   for `/admin` and does not forward the browser's staff token to Rust.
3. Configure and test SMTP delivery with a staging sink. A verification code
   expires after five minutes; `ELECTIVES_OTP_TTL_SECS` may be lower but cannot
   exceed 300 seconds. The login screen allows resend after the configured
   cooldown and checks the outbox delivery state. SMTP errors are written to
   Rust service logs with the outbox/challenge IDs and retry count, but never
   the code, recipient, or SMTP password. The worker claims encrypted outbox
   rows with leases and bounded retries; delivery is at-least-once if SMTP
   accepts a message but the subsequent database update fails.
4. `app.elective_portal_auth_event` records code requests/resends, successful
   and failed logins, logout, and SMTP acceptance/failure outcomes with PostgreSQL
   timestamps. It stores a keyed IP hash instead of a raw IP and never stores
   verification codes or full email addresses. Audit rows are append-only; the
   migration also shortens any still-pending legacy code expiry to five minutes.
   To review successful logins:

   ```sql
   SELECT student_id, occurred_at, session_id
   FROM app.elective_portal_auth_event
   WHERE event_type = 'LOGIN_SUCCESS'
   ORDER BY occurred_at DESC;
   ```
5. Administrator-created elective cycles bind an exact planning-cycle academic
   year (`YYYY-YY`), batch, semester, program level, and optional Annexure
   department. The cycle policy requires a maximum elective count and supports
   tagged group rules, e.g.
   `{"Category":{"minCount":1,"maxCount":2}}`. Group tags match allocation
   `category` or `attribute`.
6. Publication is explicit and may happen during Allocation while the planning
   cycle is still `DRAFT`; it does not wait for later workflow stages to
   complete. Missing course decisions do not block publication: they create
   resolution items and stay unavailable to students. Students see only
   `ELIGIBLE`/saved `SELECTED` elective allocations with an explicit `ACTIVE`
   course decision.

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
loads that service directory's `.env`; adjust the unit file if the deployment
paths or service account differ. Start it with `make start`.
`make stop`, `make restart`, `make status`, and `make logs` operate on the
systemd unit. `make health` checks the loopback liveness endpoint on port
`8051` by default; override `PORT` or `HEALTH_URL` when needed. `make run`
starts the service in the foreground. The readiness endpoint also reports
whether the required OTP, outbox, and authentication-audit tables exist; apply
both migrations before expecting it to return ready.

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
