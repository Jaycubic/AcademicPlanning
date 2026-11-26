# Proposed API Contract — Electives Portal v1

**Status:** proposed contract for implementation review, not deployed endpoints. Rust owns domain behavior; public paths are served through Node. All routes use HTTPS externally and private Node-to-Rust transport internally.

## 1. Cross-cutting rules

- Content type: `application/json; charset=utf-8`; maximum request body 64 KiB initially.
- Standard request correlation header: `X-Request-ID`; if incoming ID is malformed, replace it with a new server-generated ID.
- Student auth: `Secure; HttpOnly; SameSite=Lax` cookie set by Rust through Node after verification. Never send session token in JSON.
- CSRF: validate Origin/Fetch Metadata for cookie-authenticated mutations and use the established anti-CSRF strategy where required.
- Mutating authenticated requests include campaign version/ETag where appropriate.
- `POST /submit` requires `Idempotency-Key`.
- All errors use the stable error envelope below. Responses must not leak internal service addresses, SQL, stack traces, emails or student existence.

## 2. Error envelope

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Review the highlighted choices.",
    "requestId": "server-generated-or-validated-id",
    "details": {"fields": [{"field": "courseIds", "code": "COURSE_UNAVAILABLE"}]}
  }
}
```

`details` contains only safe, minimal field errors. Map unknown internal errors to `500 INTERNAL_ERROR` with request ID only.

## 3. Student authentication

### `POST /api/electives-portal/v1/auth/request-code`

Request:
```json
{"studentId":"string-from-student-card"}
```

Success (always generic for syntactically valid request, whether record exists or not):
```json
{"data":{"message":"If the student record is eligible, a verification code will be sent to the registered email.","resendAfterSeconds":60}}
```

- HTTP 202.
- Does not return the registered email, even masked, unless university owner explicitly approves a privacy-safe mask policy.
- Rate-limited response may be `429 RATE_LIMITED`; it should not reveal account existence.
- Normalize/validate as a string but preserve meaningful leading zeros. Do not coerce to number.

### `POST /api/electives-portal/v1/auth/verify-code`

Request:
```json
{"studentId":"same-string","challengeId":"opaque-id","code":"8-digit-code"}
```

Success:
```json
{"data":{"student":{"displayName":"optional-approved-display-name"},"expiresAt":"ISO-8601"}}
```
`Set-Cookie` adds the opaque session token. The body must not contain it. Do not return full email. Code is one-time, expires quickly and is never logged.

Error examples: `400 INVALID_VERIFICATION`, `429 ATTEMPTS_EXCEEDED`, `410 CHALLENGE_EXPIRED`. Keep account-existence behavior indistinguishable where appropriate.

### `POST /api/electives-portal/v1/auth/logout`

Requires valid session + CSRF/Origin check. Revokes session server-side and clears cookie. Idempotent logout can return `204`.

### `GET /api/electives-portal/v1/session`

Returns verified session state and minimal identity/campaign access summary; otherwise `401 SESSION_REQUIRED`. Response `Cache-Control: no-store`.

## 4. Student campaign/options

### `GET /api/electives-portal/v1/student/campaigns/active`

Returns the one active campaign for this student's verified identity or a safe empty state. If multiple campaigns can be active, return a sorted bounded list and make their scopes explicit. Never accept student ID in query string.

### `GET /api/electives-portal/v1/student/campaigns/:campaignId/options`

Returns policy summary, eligible candidate groups and current server-observed saved draft/submission version. Options include stable `optionId`, course code/title, credits, tag/group, relevant term description, selection state and availability. Must explicitly filter dropped/removed/blocked/ineligible options server-side.

Headers: `Cache-Control: no-store`; `ETag` may represent campaign/options version, but conditional caching must not bypass live course-drop validation.

### `GET /api/electives-portal/v1/student/campaigns/:campaignId/my-selection`

Returns saved draft/submission state, items, server-computed credit summary, policy/campaign version, receipt and allowed next actions. Must be scoped by session student ID, not a URL student ID.

## 5. Draft and submit

### `PUT /api/electives-portal/v1/student/campaigns/:campaignId/draft`

Request example:
```json
{
  "campaignVersion": 3,
  "selectedOptionIds": ["option-opaque-1", "option-opaque-2"],
  "clientRevision": 4
}
```

Replaces the complete draft set atomically. If stale `clientRevision`/ETag conflicts, return `409 SELECTION_VERSION_CONFLICT` and let the client reload. Credits/tags/student identity are not accepted as authoritative fields.

### `POST /api/electives-portal/v1/student/campaigns/:campaignId/submit`

Headers:
```text
Idempotency-Key: <random UUID>
If-Match: <draft-version, if supported>
```
Body contains the full selected option ID set, campaign policy version and optional accepted policy acknowledgement. Submission handler rechecks campaign open state, deadline, eligibility, dropped status, credits/groups and any capacity inside a transaction.

Success:
```json
{
  "data": {
    "submissionId": "opaque-id",
    "state": "SUBMITTED",
    "submittedAt": "ISO-8601",
    "campaignVersion": 3,
    "selectionVersion": 5,
    "creditSummary": {"baseCredits": 12, "selectedCredits": 6, "totalCredits": 18}
  }
}
```
Numbers are illustrative; the policy determines which credits count. A repeated same idempotency key + same body returns the same logical receipt. Same key + different body returns `409 IDEMPOTENCY_KEY_REUSED`.

Possible errors: `409 CAMPAIGN_CLOSED`, `409 COURSE_NO_LONGER_AVAILABLE`, `409 SELECTION_VERSION_CONFLICT`, `409 CAPACITY_UNAVAILABLE`, `422 VALIDATION_FAILED`, `422 INFEASIBLE_OPTIONS`, `401 SESSION_REQUIRED`, `429 RATE_LIMITED`, `503 PORTAL_TEMPORARILY_UNAVAILABLE`.

### `GET /api/electives-portal/v1/student/campaigns/:campaignId/receipt`

Returns the durable latest submission receipt/state for the authenticated student. Useful after browser timeout or device reconnect.

## 6. Admin campaigns (all require staff auth)

Suggested public paths:

```text
POST   /api/electives-portal/v1/admin/campaigns
GET    /api/electives-portal/v1/admin/campaigns
GET    /api/electives-portal/v1/admin/campaigns/:campaignId
PATCH  /api/electives-portal/v1/admin/campaigns/:campaignId/draft
POST   /api/electives-portal/v1/admin/campaigns/:campaignId/preview
POST   /api/electives-portal/v1/admin/campaigns/:campaignId/publish
POST   /api/electives-portal/v1/admin/campaigns/:campaignId/open
POST   /api/electives-portal/v1/admin/campaigns/:campaignId/pause
POST   /api/electives-portal/v1/admin/campaigns/:campaignId/close
POST   /api/electives-portal/v1/admin/campaigns/:campaignId/finalize
GET    /api/electives-portal/v1/admin/campaigns/:campaignId/coverage
GET    /api/electives-portal/v1/admin/campaigns/:campaignId/audit
GET    /api/electives-portal/v1/admin/campaigns/:campaignId/submissions
```

Rust validates staff roles from a trusted Node-signed assertion. Never accept `role` or `actorId` from body as proof. Paginate result lists; exports require separate authorization/audit.

## 7. Rate limiting and abuse controls

Initial values to tune under tests (not universal fixed policy):

- OTP requests: about 3 per student ID per 15 minutes, 10 per IP per 15 minutes, plus global/provider circuit limits.
- Resend cooldown: about 60 seconds.
- OTP attempts: maximum 5 per challenge; lock/expire challenge and require a new request.
- OTP lifetime: five minutes maximum; a stricter lower configured value is permitted.
- Resend uses a new challenge after the cooldown; the previous challenge is superseded.
- A delivery-status response reports queue/retry/SMTP acceptance/failure without exposing student eligibility or recipient details.
- Rate limits must be enforced by durable/shared counters or a Redis/distributed mechanism if multiple instances run. Do not rely only on process-local counters.
- Responses should not disclose whether ID exists. Use `429` only when the client can safely interpret it without account enumeration.

## 8. Data and cache policies

All responses with verified student information, choices, drafts, submissions or receipts use `Cache-Control: no-store`. Do not cache these in CDN, reverse-proxy, browser or service-worker caches. Public static bundle assets can be cached normally.

## 9. OpenAPI requirement

Create and maintain `openapi/electives-portal-v1.yaml` from the final locked contract. Generate or validate contract tests from it where practical. Changes are versioned; breaking contract changes require a new API version or coordinated deploy.
