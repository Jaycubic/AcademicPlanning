# Legacy Portal Failure Analysis — MasterClass, Photo, and Available Attendance Evidence

**Purpose:** translate observed implementation risks into specific requirements for the Electives Portal. This is a source-code review, not a claim that every observed risk caused every reported production incident. The supplied archive did not include a separate Rust Sports Attendance repository; the exact Tesseract race must be verified from that source before assigning its root cause.

## 1. MasterClass Registration UI — partial submission risk

### Observed pattern

`Code/src/pages/MasterClassRegistration.jsx` keeps some transient state in `sessionStorage` and submits selections by iterating over events and calling a registration request for each event. If request N fails after requests 1..N-1 succeeded, the client can be left in a partially registered state unless it reconciles server state explicitly.

### Electives design response

- Submit the complete set in one request and one PostgreSQL transaction.
- Use idempotency keys for safe retry after ambiguous network timeout.
- Return one durable submission receipt and expose a `GET my-selection` reconciliation endpoint.
- Keep client storage as UI convenience only; server submission state is authoritative.
- Add fault-injection test: deliberately fail after validating the first item and prove no partial selection rows were committed.

## 2. Rust MasterClass OCR — concurrency/backpressure risk

### Observed pattern

The supplied MasterClass service declares an OCR concurrency semaphore in `src/handlers/mod.rs`. The synchronous registration/OCR path uses `tokio::task::spawn_blocking`; in the reviewed handler it does not acquire the declared semaphore before scheduling the OCR work. A burst can therefore put more blocking work in flight than the configured concurrency suggests.

The background worker in `src/bin/worker.rs` uses `FOR UPDATE SKIP LOCKED` to select pending OCR rows and then, in a separate statement, updates job status to `PROCESSING`. If the select runs in autocommit, the row locks are released when the SELECT statement ends; the later status update is not protected by the original lock. Multiple workers can race on the same pending jobs.

### Electives design response

- No OCR, image parsing, camera, file upload or unbounded CPU-bound `spawn_blocking` work in Electives.
- If any background side effect is used (email), claim jobs with one atomic `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED ...) RETURNING ...` inside a transaction, or an equivalent safe claim protocol.
- Bound outbox concurrency independently from student request concurrency.
- Use leases and recovery of stuck `PROCESSING` rows.
- Test duplicate worker start, worker crash and SMTP send/ack gap.

## 3. Photo Portal — mobile sessions and file operations

### Observed patterns

- Photo portal session validation depends on client IP in the reviewed path. Mobile networks and reverse-proxy/client-IP handling can legitimately change; this can log out valid students or reject them unexpectedly.
- The Node upload path buffers uploaded bodies in memory, and the Rust service also reads/buffers uploaded content. Large concurrent uploads can multiply memory use.
- Replacement logic deletes old stored files before successfully writing the new asset and updating DB state. A write failure/race can make a previous asset unavailable.
- Some handlers log identifiers and sensitive fields more broadly than desirable.
- The upload service accepts only recognized JPEG/PNG signatures. Real iPhones may supply HEIC/HEIF assets; unsupported-format behavior must be intentional and clearly communicated rather than resulting in a generic failure.

### Electives design response

- No file upload/camera permission is needed.
- Do not bind authentication sessions to IP. Use secure, server-issued opaque cookies and token hashes at rest.
- Keep JSON bodies tiny and bounded, avoiding memory amplification.
- Use transaction-based state replacement with version checks rather than destructive pre-delete patterns.
- Redact student identifiers, email, session token, OTP, course selections and secrets from logs.
- Test iOS Safari and Android Chrome on real devices; emulator-only tests are not enough.

## 4. Existing Node electives workflow — do not reuse list endpoints blindly

### Observed patterns

`server/server/service/planning/electives/electiveService.js` contains the existing elective course listing and per-student elective rows. `getStudentElectives` includes elective allocation rows and joins `plan_course_decision`; it returns the decision but does not itself remove every dropped row. General `getCourses` only applies a course decision filter if the caller supplies a `decision` parameter. The current UI/admin route contract is therefore not a safe student-facing eligibility endpoint by default.

`plan_allocation` stores the student-specific `alloc_class`, `status`, tags/category/source type, course, credits and term. `plan_course_decision` stores decisions by cycle/batch/semester/course. Those exact semantics must be translated into an explicit tested candidate truth table.

### Electives design response

- Rust's repository explicitly filters the course-level `DROPPED` decision and allocation statuses that are not selectable.
- Recheck live decision/eligibility inside the submission transaction.
- Do not copy the existing SQL wholesale without query-plan, scope, status and malformed-credit tests.
- Course drop must be scoped correctly: same code in another cycle, batch or semester is not automatically dropped.
- Invalid credit strings must be handled as an admin/source quality error, not cast to zero or allowed to crash an entire response.

## 5. Node app mounting and proxy boundary

The existing `server/server/app.js` has special mounting/body-parser handling for portal routes. This increases the importance of an explicit route parser contract. The existing Rust proxy pattern uses localhost and internal-key style service authentication; reuse the architecture pattern, not the existing secret or blind header trust.

For Electives:

- Single parser contract for small JSON.
- Dedicated internal credential or signed actor assertion, rotated independently.
- Strip incoming browser-supplied internal headers.
- Bind Rust only to loopback/private socket.
- Do not place elective business rules or SQL writes in Node controller code.

## 6. Sports Attendance / Tesseract limitation

A separate `rust-sports-attendance-service` ZIP was not among the uploaded files. The supplied Node `sportsAttendanceController.js` provides context but not the exact Rust/Tesseract worker implementation. The user has reported race conditions and login/submission failures there; Phase 1 must inspect the actual dedicated repo if available before asserting a precise root cause.

Nevertheless, lessons from OCR concurrency systems apply conservatively: any CPU-heavy work must have explicit backpressure, job ownership must be claimed atomically, all retries must be idempotent, and long-running workers must not block login/submit paths. Electives does no OCR, so its design should avoid importing that entire problem domain.

## 7. Failure modes to test by analogy

| Legacy risk | Electives regression test |
|---|---|
| Partial multi-request submission | One atomic whole-selection endpoint; injected failure rolls back all items |
| OCR work exceeds intended semaphore | No OCR; bounded outbox queue and worker concurrency |
| `SKIP LOCKED` selected then status updated separately | Concurrent workers atomically claim each outbox item |
| IP-bound mobile session | IP changes do not invalidate a valid cookie session |
| Buffered upload OOM | 64 KiB JSON limit; concurrency/memory load test |
| Delete-then-replace data loss | Selection update is transactional/version-checked |
| Course decision returned but not filtered | DROPPED/REMOVED/blocked candidate never appears and is rejected at commit |
| Generic error or infinite loading | Typed errors, timeouts, progress state, retry/reconciliation |
| Secrets/PII in logs | Automated log-redaction test with fake student IDs/OTP/session values |

## References

- Source paths named above are from the uploaded `Code(1).zip`, `server(2).zip`, `rust-masterclass-service(1).zip`, and `rust-photo-service.zip` reviewed for this specification.
- PostgreSQL `SELECT` locking clauses: https://www.postgresql.org/docs/current/sql-select.html
- OWASP Authentication Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- OWASP Email Validation and Verification: https://cheatsheetseries.owasp.org/cheatsheets/Email_Validation_and_Verification_Cheat_Sheet.html
