# AcademicPlanning Electives Portal — Implementation Phases

**Document set:** `ElectivesPortal_Implementation_Phases_v1`  
**Purpose:** authoritative implementation specification for a student-facing elective-selection portal, delivered as separate phase files.  
**Repository context reviewed:** supplied React `Code` ZIP, Node `server` ZIP, Rust planning service, Rust MasterClass service, Rust Photo service, and the 76-page Undergraduate Academic Handbook PDF.

## Goal

Build a reliable, mobile-first Electives Portal in which students enter their student ID, verify ownership of the email address already held by the university, see only their eligible and currently active tagged electives, select courses according to the configured policy, and submit an auditable selection. A dedicated Rust microservice owns the elective domain workflow and reads/writes the shared PostgreSQL database. Node.js remains the public ingress/proxy and the existing React application supplies the user interface.

The system is intended to reduce manual work without creating a new academic source of truth. The current planning workflow and its tagged-elective allocation remain authoritative for available choices, course-level drops, and student-specific eligibility.

## Recommended architecture

```text
Student/Admin browser (responsive React web/PWA)
    │ same-origin HTTPS
    ▼
Node.js / Express
  - existing public ingress, trusted proxy handling and rate limit
  - route-level request-size limits
  - authentication gate for staff/admin paths
  - thin proxy only; no elective policy, credit calculation or selection mutation
    │ private loopback HTTP with service authentication and request ID
    ▼
Rust Electives microservice (Actix Web + Tokio + SQLx)
  - student ID lookup and email OTP flow
  - campaign and policy administration domain logic
  - live tagged-elective eligibility and course-drop filtering
  - credit/course-count validation
  - atomic draft/submit/change operations and audit events
  - bounded asynchronous mail-outbox worker
    │ same PostgreSQL database / `app` schema
    ▼
AcademicPlanning database
  - `app.student_master`, `app.studentsmajorminor`
  - `app.plan_cycle`, `app.plan_allocation`, `app.plan_course_decision`
  - new additive `app.elective_portal_*` tables
```

Rust must bind only to `127.0.0.1` (or a Unix socket) and must not be exposed as a public internet port. Node is the only public API ingress. Rust owns the domain logic; Node is not a second elective engine.

## Important decisions encoded in the spec

1. **Student authentication:** a student ID is only a lookup key, not proof of identity. The one-time code goes only to the email already stored in the authoritative student record. Responses must not disclose whether an ID is valid.
2. **Default choices:** derive the default options from the current tagged-elective planning source and the student's actual eligibility. Do not reimplement the tag rules independently in the frontend.
3. **Course-level drop:** a course marked `DROPPED` in the applicable planning scope—or a corresponding removed allocation—must not appear in any affected student's choices. Live course status is rechecked on list and submit, not just when a page loads.
4. **Credit policy:** counts/credits/groups are admin-configured by cohort, batch, program and semester. Do not hardcode “4 Major + 2 Minor” as a universal rule. The handbook for Class 2025–26 says the full-time minimum is 12 credits and provides different typical/maximum loads by year and semester. The user's proposed 18-credit target can be configured if confirmed as the policy for a campaign; it must not be mislabelled as a universal handbook rule.
5. **Atomicity:** a student's selection set is saved/submitted as one transaction. Do not submit one course per independent request and leave partial selections when one request fails.
6. **Concurrency:** database constraints, row locks/optimistic versions, idempotency keys and transactions provide correctness. In-memory locks/counters are never the source of truth.
7. **Mobile:** use the existing React web app with responsive/mobile-first layouts and optionally a PWA. React Native is not required for a simple browser-based elective portal and does not by itself guarantee compatibility. Test real iOS Safari and Android Chrome in addition to automated emulation.
8. **Safety:** no OCR, image processing, large file uploads or unbounded blocking work in this service. All queues and pools must be bounded.

## Phase order

Complete in order. Later phases depend on the contracts and schema decisions locked by earlier phases.

| Phase file | Outcome |
|---|---|
| `PHASE_01_REPOSITORY_AUDIT_AND_FAILURE_LESSONS.md` | Repository inventory, current tagged-elective source, portal failure lessons, unresolved audit items |
| `PHASE_02_HANDBOOK_AND_DOMAIN_CONTRACT.md` | Policy contract, terminology, source-of-truth and decisions that must be configurable |
| `PHASE_03_DATABASE_MODEL_AND_MIGRATIONS.md` | Additive PostgreSQL schema, indexes, constraints, migrations and rollback |
| `PHASE_04_RUST_SERVICE_FOUNDATION.md` | New Rust service, bounded runtime/pool, private route surface and configuration |
| `PHASE_05_STUDENT_VERIFICATION_AND_SESSION_SECURITY.md` | Student ID + email OTP, session lifecycle, rate limits and email outbox |
| `PHASE_06_TAGGED_CATALOG_AND_ADMIN_CONFIGURATION.md` | Campaigns, tagged candidate source, admin settings and dropped-course invalidation |
| `PHASE_07_SELECTION_AND_CREDIT_POLICY_ENGINE.md` | Student options, policy validation, draft/save/submit and re-selection |
| `PHASE_08_REACT_PORTAL_AND_MOBILE_COMPATIBILITY.md` | Student/admin UX, accessible responsive flow, mobile browser safety |
| `PHASE_09_NODE_PROXY_AND_API_CONTRACTS.md` | Thin proxy, actor identity, timeouts, safe errors and API contracts |
| `PHASE_10_CONCURRENCY_AND_TRANSACTION_INTEGRITY.md` | Idempotency, cross-request concurrency, capacity enforcement and consistency |
| `PHASE_11_DEVELOPMENT_TESTS_WITHOUT_PRODUCTION_DB.md` | Unit/property/contract tests and CI workflow |
| `PHASE_12_STRESS_STABILITY_AND_DEVICE_TESTS.md` | Load, spike, soak, failure, memory and device matrices |
| `PHASE_13_DEPLOYMENT_OBSERVABILITY_AND_RELEASE_GATES.md` | Service deployment, limited-memory operation, monitoring, rollout and rollback |
| `HANDBOOK_76_PAGE_REVIEW.md` | Review map of all 76 PDF pages and portal-relevant policy statements |
| `LEGACY_PORTAL_FAILURE_ANALYSIS.md` | Specific lessons from supplied MasterClass, Photo and Node attendance code |
| `API_CONTRACT_ELECTIVES_PORTAL.md` | Proposed endpoint shapes, auth requirements, status codes and idempotency contract |
| `SERVER_LOAD_TEST_RUNBOOK.md` | Staged load/stress/soak plan and proposed initial SLOs |

## How to use this package

1. Back up the current repository and database before implementation.
2. Give the implementation agent the **whole phase folder**, but ask it to execute only Phase 1 first.
3. Do not run production migrations until the database schema, status mapping and candidate query are verified on a staging copy.
4. Keep the student portal disabled until the campaign is explicitly published by an authorized admin.
5. Keep load tests on a staging deployment and preferably run the load generator from a separate laptop/host; do not load-generate from the already memory-constrained server itself.
6. Gate each phase by its acceptance criteria. A successful build is not sufficient: concurrency, course-drop behavior, mobile browser, email and rollback tests are release blockers.

## Current source-review boundaries

- The supplied files included `rust-masterclass-service`, `rust-photo-service`, `rust-planning-service`, `server`, and `Code`.
- **A separate `rust-sports-attendance-service` ZIP was not among the supplied files.** We reviewed the supplied Node sports-attendance controller and the Rust MasterClass OCR worker as available evidence, but the exact dedicated Rust sports-attendance/Tesseract code must be inspected in Phase 1 if it lives in another repository/path. Do not claim its race condition has been fully root-caused from this package alone.
- The handbook is titled *Undergraduate Academic Handbook 2024–25, Class of 2025–26*. It is a baseline for that class, not proof that every rule applies unchanged to every cohort or postgraduate program.

## Source and research references

- Supplied handbook: `UG Handbook-Class of 2025-26.pdf` (76 PDF pages; review map in `HANDBOOK_76_PAGE_REVIEW.md`).
- OWASP Email Validation and Verification: https://cheatsheetseries.owasp.org/cheatsheets/Email_Validation_and_Verification_Cheat_Sheet.html
- OWASP Authentication: https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- OWASP Multifactor Authentication / OTP handling: https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html
- OWASP Transaction Authorization: https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html
- PostgreSQL locking clauses and `SKIP LOCKED`: https://www.postgresql.org/docs/current/sql-select.html
- Playwright device emulation: https://playwright.dev/docs/emulation
- k6 thresholds: https://grafana.com/docs/k6/latest/using-k6/thresholds/
- OWASP API Security Top 10: https://devguide.owasp.org/en/07-training-education/07-api-top-ten/

## Direct phase and companion-file index

### Implementation phases

1. [Phase 01 — Repository audit and failure lessons](PHASE_01_REPOSITORY_AUDIT_AND_FAILURE_LESSONS.md)
2. [Phase 02 — Handbook and domain contract](PHASE_02_HANDBOOK_AND_DOMAIN_CONTRACT.md)
3. [Phase 03 — Database model and migrations](PHASE_03_DATABASE_MODEL_AND_MIGRATIONS.md)
4. [Phase 04 — Rust service foundation](PHASE_04_RUST_SERVICE_FOUNDATION.md)
5. [Phase 05 — Student verification and session security](PHASE_05_STUDENT_VERIFICATION_AND_SESSION_SECURITY.md)
6. [Phase 06 — Tagged catalog and admin configuration](PHASE_06_TAGGED_CATALOG_AND_ADMIN_CONFIGURATION.md)
7. [Phase 07 — Selection and credit policy engine](PHASE_07_SELECTION_AND_CREDIT_POLICY_ENGINE.md)
8. [Phase 08 — React and mobile compatibility](PHASE_08_REACT_PORTAL_AND_MOBILE_COMPATIBILITY.md)
9. [Phase 09 — Node proxy and API contracts](PHASE_09_NODE_PROXY_AND_API_CONTRACTS.md)
10. [Phase 10 — Concurrency and transaction integrity](PHASE_10_CONCURRENCY_AND_TRANSACTION_INTEGRITY.md)
11. [Phase 11 — Development tests without production DB](PHASE_11_DEVELOPMENT_TESTS_WITHOUT_PRODUCTION_DB.md)
12. [Phase 12 — Stress, stability and device tests](PHASE_12_STRESS_STABILITY_AND_DEVICE_TESTS.md)
13. [Phase 13 — Deployment and release gates](PHASE_13_DEPLOYMENT_OBSERVABILITY_AND_RELEASE_GATES.md)

### Supporting documents

- [Handbook review across all 76 PDF pages](HANDBOOK_76_PAGE_REVIEW.md)
- [Architecture decisions and unresolved policy questions](ARCHITECTURE_DECISIONS_AND_OPEN_ITEMS.md)
- [Legacy portal failure analysis](LEGACY_PORTAL_FAILURE_ANALYSIS.md)
- [Proposed API contract](API_CONTRACT_ELECTIVES_PORTAL.md)
- [Server load-test runbook](SERVER_LOAD_TEST_RUNBOOK.md)

## Implementation discipline

This document pack defines requirements and acceptance gates; it is not evidence that the software has already been implemented or stress-tested. Have the implementation agent execute one phase at a time, commit code/tests separately, run acceptance gates, and stop on failure. Never skip phases because a build happens to pass.
