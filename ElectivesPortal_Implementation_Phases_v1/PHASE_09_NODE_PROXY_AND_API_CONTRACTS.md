# PHASE 09 — Node.js Proxy, Public Routes and API Contract

**Goal:** expose the Rust-owned portal through the existing Node/Express public application without duplicating business logic or creating an unsafe second authentication implementation.

## 1. Responsibility boundary

### Node/Express owns

- Public HTTPS ingress already used by the app.
- Request routing, strict body-size limits, request IDs and access logging.
- Existing staff authentication middleware for admin endpoints.
- Forwarding student cookies and relevant request headers to Rust.
- Injecting/forwarding a verified staff actor assertion for staff actions.
- Timeouts, safe upstream error mapping, and service-unavailable responses.
- Same-origin browser route; reverse proxy configuration and public TLS remain with existing deployment.

### Rust owns

- Student-ID lookup, OTP state, session verification, session validity.
- Campaign lifecycle, source query, candidate eligibility, course-drop filtering.
- Credit policy validation, drafts/submissions, idempotency and transaction semantics.
- Admin permissions within the delegated staff action contract.
- Audit events and email outbox.

Node must not recompute credit totals, select candidate rows, write elective submissions directly, or decide whether a course is dropped.

## 2. Routing and placement

Add a route module consistent with the existing Node layout, e.g. `server/server/routes/electivesPortalRoutes.js`, plus a proxy service such as `server/server/service/rustElectivesProxy.js` and controller thin handlers.

- Mount routes deliberately in `app.js` with exactly one tested JSON parser configuration.
- Requests are small JSON only. Use route-level maximum size (proposed 64 KiB) and reject oversized bodies with HTTP 413.
- Do not apply the legacy upload/multipart route stack.
- Set or preserve request correlation ID and forward it to Rust.
- Do not expose the Rust port to the public network. Verify this from the actual `ss -lntp`, firewall and service configuration on the server.
- Choose the Rust listen port only after inventorying existing services; 8078, 8086 and 8087 are already used in the supplied configuration, but the live host must be checked.

## 3. Internal service security

- Rust binds to `127.0.0.1` or a private Unix socket, never `0.0.0.0` on an untrusted interface.
- Node calls Rust with a dedicated internal service secret or mTLS if the deployment supports it. Store secrets in systemd/environment secret facilities, not source or checked-in `.env`.
- Rotate a dedicated secret; do not blindly reuse a MasterClass/Photo secret.
- For staff routes, Node authenticates the existing staff session and creates a signed, short-lived actor assertion (subject, roles, issued-at, expiry, request ID, audience). Rust validates signature, audience, expiry and allowed role for the operation.
- Strip client-supplied internal auth headers and actor headers before adding trusted values.
- Rust must not trust `x-user-id`, `x-role`, student ID, email or actor claims received from the browser.
- Student identity comes from the Rust session cookie resolved in Rust, not a forwarded browser student ID.
- Add an Origin/CSRF policy for cookie-authenticated mutating requests; `SameSite=Lax` is an additional safeguard, not the only safeguard.

## 4. Proxy reliability

- Use a bounded upstream timeout per request class; student option reads can have a shorter timeout than a preview/admin report.
- Do not automatically retry non-idempotent submissions unless the exact original idempotency key and body are preserved.
- For connection failures or timeout, map to a stable `PORTAL_TEMPORARILY_UNAVAILABLE` response; do not reveal upstream hostname/port/body.
- For `POST submit`, a timeout might occur after Rust commits. The client should reconcile using the same idempotency key or `GET my-selection`. Node must not suggest a brand-new submit key on an ambiguous outcome.
- Propagate safe status codes and error codes; log request ID and timings, not OTPs, cookies, student IDs or submitted course contents.
- Provide a lightweight health check for deployment monitoring without exposing database details publicly. A separate authenticated readiness check can verify DB and mail worker status.
- No unbounded request queues, no one SQL query per course at the Node layer, and no blocking filesystem/OCR work.

## 5. Public API contract

The full proposed contract is in `API_CONTRACT_ELECTIVES_PORTAL.md`. Public route groups:

```text
POST /api/electives-portal/v1/auth/request-code
POST /api/electives-portal/v1/auth/verify-code
POST /api/electives-portal/v1/auth/logout
GET  /api/electives-portal/v1/session
GET  /api/electives-portal/v1/student/campaigns/active
GET  /api/electives-portal/v1/student/campaigns/:campaignId/options
GET  /api/electives-portal/v1/student/campaigns/:campaignId/my-selection
PUT  /api/electives-portal/v1/student/campaigns/:campaignId/draft
POST /api/electives-portal/v1/student/campaigns/:campaignId/submit
GET  /api/electives-portal/v1/student/campaigns/:campaignId/receipt
```

Admin routes are under `/api/electives-portal/v1/admin/...` and require existing staff auth + role checks.

These are proposed route names, not existing routes. Freeze the contract and shared error schema before frontend implementation.

## 6. Response/error normalization

Use a stable shape:

```json
{
  "error": {
    "code": "CAMPAIGN_CLOSED",
    "message": "This selection window is closed.",
    "requestId": "...",
    "details": {}
  }
}
```

Never include stack traces, SQL statements, SMTP errors, internal addresses or raw source rows. `details` must contain only safe field-level validation information.

## 7. Contract tests

- [ ] Request schemas reject unexpected fields where security-relevant.
- [ ] Node removes forged internal headers and forwards only trusted identity assertions.
- [ ] Every student route requires a valid Rust session.
- [ ] Every admin route requires both Node staff auth and Rust role validation.
- [ ] Proxy timeout after successful backend commit resolves through idempotent reconciliation.
- [ ] Request size, timeout and upstream-unavailable cases map to stable responses.
- [ ] No route logs session cookie, OTP, full student ID or email.
- [ ] Same-origin CORS/CSRF contract works on production HTTPS host.
