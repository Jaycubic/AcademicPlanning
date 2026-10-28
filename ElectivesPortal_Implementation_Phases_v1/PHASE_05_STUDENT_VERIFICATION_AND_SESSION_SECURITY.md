# PHASE 05 — Student ID + Email Verification, Sessions and Mail Outbox

**Goal:** a student proves access to the email address already held by the university before seeing or modifying their elective options.

## 1. Authentication flow

1. Student opens the portal and enters the university student ID.
2. Rust normalizes only safe formatting (trim whitespace; do not numeric-cast or alter leading zeros) and queries the canonical student source established in Phase 1.
3. If the record is active and has a usable registered email, create an OTP challenge and an email-outbox event. The service returns the same generic response as for an unknown/ineligible student ID: “If the details match an eligible student record, a verification code has been sent to the registered email.” Never accept an email address from the browser as the delivery destination.
4. Student enters the one-time code. Rust validates challenge state, expiry, attempts, purpose, student, and unused status in a single atomic database operation.
5. On success, in the same DB transaction mark the challenge consumed and create a fresh session record. Return a `Secure`, `HttpOnly`, `SameSite=Lax` cookie on HTTPS; use a CSRF token or strict same-origin/Origin checks for state-changing cookie-authenticated requests.
6. The student chooses courses. Student ID is derived from the verified session on every request; later endpoints do not trust `student_id` supplied in JSON.
7. Logout revokes the server session and clears the cookie. Expired/revoked sessions cannot read or submit selections.

No Google OAuth or password is needed for this first flow unless the identity owner asks for one. An ID alone is not authentication.

## 2. OTP security policy

Initial tunable defaults (the security owner may tighten them after review):

- 8-digit numeric OTP generated using the operating system's cryptographically secure random generator.
- 10-minute TTL, single-use.
- Maximum 5 verification attempts per challenge; after that the challenge is locked and a fresh challenge is required.
- Resend delay around 60 seconds; limit requests per student and per IP over a rolling window (example: 3 per 15 minutes per student and 10 per 15 minutes per IP); tune using real campaign requirements.
- Also enforce a daily per-student ceiling and global mail-provider circuit breaker to prevent abuse/bill spikes.
- Rate limits are durable/shared across service workers. Do not rely only on an in-memory map or Node's IP limiter.
- Responses and timing must not reveal whether a student ID exists. Keep messages generic, similar in shape and approximately similar in timing for unknown/known records.
- OTP values are not stored in plaintext in the challenge table and never logged. Store a keyed HMAC/hash. Since the mail worker needs the code, the outbox may carry only a short-lived authenticated-encrypted payload; erase it after successful send or expiry.
- OTP verification atomically compares the value and marks the challenge consumed. Concurrent correct verification requests must not create two active sessions through one challenge unless explicitly desired.
- Resending supersedes the old challenge and invalidates old codes. Verify that an older message cannot become valid after a newer code was requested.
- Responses should avoid exposing the full email; if a masked email is displayed for valid records, account for the fact that masking can still create an enumeration oracle. The safest default is no identity-specific indication.

## 3. Session policy

- Store only a hash of the random opaque session token in PostgreSQL; send the raw token only as the secure cookie.
- Suggested idle timeout 30 minutes and absolute timeout 2 hours, configurable for the campaign and security review.
- **Concurrent device/session policy must be explicit.** Recommended default: permit a small bounded number of valid sessions per student (e.g. 3) so a browser refresh, second tab or mobile/desktop switch does not randomly sign the student out. Use a DB transaction/unique session version or explicit session count to enforce any cap. Do not let one verification code be consumed twice, and do not rely on a process-local counter. If the cap is exceeded, revoke the oldest session predictably and record a redacted audit event, or reject the new session with a clear retry path; product/security owner must choose one.
- Concurrent sessions are allowed to read current options; selection writes still serialize against the student submission row and use version checks/idempotency. A second device cannot overwrite a newer selection silently.
- Re-check session revocation, student eligibility and campaign state on sensitive actions.
- A user's mobile IP can legitimately change. Do not hard-bind the session to an IP as the Photo portal does. Use secure cookies, CSRF defense, expiry, rotating tokens and rate limits instead.
- `Cache-Control: no-store` on session, student profile, options and submission endpoints. Do not cache user-specific API responses in a service worker.
- Avoid storing the authentication token or OTP in localStorage/sessionStorage. Client-side state may remember non-sensitive draft UI fields only if policy approves, but the authoritative draft belongs on the server.

## 4. Email outbox worker

Do not call SMTP synchronously inside the verification HTTP request. The request should transactionally create/update the challenge and enqueue an outbox row; it returns only after the durable record is committed. The UI says “If eligible, check the registered email”; delivery status is monitored server-side.

Worker requirements:

- Claim jobs using one atomic `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED) ... RETURNING` statement or a transaction that holds the lock until `SENDING` state is committed. Do not `SELECT FOR UPDATE` in autocommit and then run a later, separate `UPDATE` to claim the same rows.
- Add a claim/lease, `attempt_count`, `next_attempt_at`, bounded concurrency, bounded batch size and recovery for stale `SENDING` leases.
- Retry transient provider failures with exponential backoff and jitter; permanent/maximum-retry failures go to a dead-letter state and are visible to admins/monitoring.
- Never resend a consumed/expired OTP. Tie outbox payload to a challenge ID and re-check challenge validity just before send.
- Keep recipient and payload encrypted/redacted where applicable. No raw OTP or full email in logs.
- Mail configuration comes from approved environment secrets. Do not copy legacy database-stored plaintext SMTP credentials or hardcoded fallback credentials into the new service.

## 5. Tests required

- Known active ID, unknown ID, withdrawn/inactive student, missing email, invalid/malformed ID, duplicated/contradictory source records.
- Verify code valid, wrong code, expired code, repeated correct code, six simultaneous correct code submissions, exceeded attempts, resend supersession, two concurrent challenge requests and session revocation.
- Rate limit is shared across different Rust workers/processes and works when restarted.
- SMTP slow/down, temporary errors, permanent error, stuck lease, retry and dead-letter handling.
- No student enumeration via body text/status/timing differences beyond an agreed tolerance; no OTP/email/token in logs.
- Session cookie, CSRF/Origin checks, session fixation/replay, expired campaign and account-status change behavior.

## Acceptance gate

- [ ] A student cannot see options by submitting only an ID.
- [ ] The code is delivered only to the email stored in the authoritative student record.
- [ ] OTP is time-limited, single-use, rate-limited and never stored/logged in plaintext.
- [ ] Correct OTP verification and session creation are atomic.
- [ ] Mail delivery failure does not lock the request handler or create a false authenticated state.
