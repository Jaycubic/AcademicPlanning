# PHASE 08 — Student/Admin React Portal and Mobile Compatibility

**Goal:** deliver a simple, responsive, accessible portal inside the existing React application. Use responsive React web first; do not add React Native merely to address browser bugs. A native wrapper does not automatically solve browser, network, camera, or session defects.

## 1. Inspect and reuse the existing application shell

Review `Code/src/App.jsx`, the current route structure, shared layout/branding, auth context, API client and `Code/src/pages/MasterClassRegistration.jsx`. Reuse design tokens, common form controls and navigation patterns where appropriate, but do not reuse its per-event sequential submission algorithm.

Proposed page/component structure (align actual names with repository conventions):

```text
Code/src/pages/ElectivesPortal.jsx
Code/src/pages/admin/ElectivesCampaigns.jsx
Code/src/components/electives/StudentIdEntry.jsx
Code/src/components/electives/EmailCodeVerification.jsx
Code/src/components/electives/CampaignHeader.jsx
Code/src/components/electives/ElectiveOptionCard.jsx
Code/src/components/electives/SelectionSummary.jsx
Code/src/components/electives/SelectionReview.jsx
Code/src/components/electives/SubmissionReceipt.jsx
Code/src/components/electives/AdminCampaignEditor.jsx
Code/src/services/electivesPortalService.js
Code/src/hooks/useElectivesCampaign.js
Code/src/hooks/useElectiveSelection.js
```

Use established project patterns; do not create duplicate global auth or API clients.

## 2. Student flow

1. Enter student ID.
2. Request verification code; show a generic response regardless of whether the ID exists.
3. Enter email code and verify.
4. Load active campaign, cohort scope, policy summary, and eligible options.
5. Group options by the actual tags/options supported by the campaign, e.g. Major, Minor, Open or existing system labels.
6. Show relevant credits, term, short course description, eligibility and any selection constraints.
7. Keep a live client-side summary for usability, explicitly marked as a preview. Server response is authoritative.
8. Review complete choices, show credit/group validation, and submit once.
9. Show a durable receipt with submission ID, timestamp, policy/campaign version and current state.
10. On refresh/reopen, recover status from the server, not from sessionStorage as truth.

Use `sessionStorage` only for harmless transient UI such as the current filter. Never use it as the authoritative record of selected courses, authentication token or successful submission. The server owns saved drafts and submissions.

## 3. Responsive implementation requirements

- Mobile-first, single-column option cards on narrow screens; no fixed-width tables.
- Test at 320px, 360px, 390px, 430px widths and common tablet/desktop sizes.
- Usable at 200% zoom, text wrapping, large system font sizes and landscape orientation.
- Touch targets comfortably sized (target 44×44 CSS px where practical) and not dependent on hover.
- Visible keyboard focus, associated labels, proper input autocomplete, accessible error summary and screen-reader status messages.
- Preserve focus after API errors and after adding/removing an option.
- No horizontal overflow, clipping under browser safe-area notches, or submit button hidden behind mobile keyboards.
- Support Safari on iOS and Chrome on Android. Use `100dvh` with fallbacks where needed; avoid brittle fixed `100vh` shells.
- Avoid complex animation or large image bundles; there are no uploads or OCR features in this portal.
- Do not rely on local clock for deadline enforcement; show server-provided campaign times and timezone.

## 4. Browser/session behavior

- Student auth should use the server-issued Secure/HttpOnly cookie; JavaScript cannot read or persist it.
- Same-origin API requests use `credentials: 'include'` / the project's equivalent.
- Handle expired session with a recoverable sign-in flow; never wipe a draft that has already been persisted server-side.
- Do not bind sessions to IP address; mobile clients may move between Wi-Fi and cellular networks.
- Set API responses containing authenticated student data to `Cache-Control: no-store`; service worker/PWA must not cache student-specific API responses or verification responses.
- Prevent duplicate submit requests during in-flight UI state, but rely on server idempotency for correctness.
- On network timeout, show “Checking submission status…” and reconcile against server state before offering another submission.
- Present server errors by stable error code translated into human-friendly text; never show raw SQL, backtrace or internal service address.

## 5. Student choice options and status design

Make selection state obvious: `Not selected`, `Selected`, `Unavailable`, `Needs review`, `Submitted`. Never label preferences as enrolled/registered unless the backend returns an official registration state.

Display:
- configured minimum/target credits with policy explanation;
- credits counted from fixed/core allocation and from chosen options, separately;
- any required group counts;
- whether changes remain allowed and until when;
- whether the campaign is preference-only or seat-capped.

If a course is dropped after a page load, refresh/revalidation should show it unavailable and prevent submission. A course removed from the candidate list must not remain silently submitted via stale browser state.

## 6. Admin UI requirements

Admins need a simple guided campaign setup that exposes business terms, not database state:

- campaign/cycle/semester/cohort;
- default tagged candidates preview and exclusion summary;
- policy counts/credits and source;
- open/close times;
- preference vs seat-capped semantics;
- preview, publish, open, pause, close, finalize actions with confirmation where irreversible;
- affected-submission count before handling a dropped course;
- status, audit reason, and export where authorized.

Advanced technical details (cycle IDs, source digest, model/SQL errors) belong in authorized diagnostics, not the student page.

## 7. Accessibility and frontend tests

Add component and e2e tests for:

- correct focus order and keyboard-only operation;
- labels, accessible validation messages and focus restoration;
- narrow screen and zoom layouts;
- expired session and network timeout reconciliation;
- no duplicate selections and correct credit preview;
- disabled/dropped course visibility;
- campaign closed / deadline at boundary;
- submit retry reuses idempotency key;
- PWA/service worker does not cache authenticated API response;
- no horizontal overflow at the supported device viewport matrix.

Use Playwright device emulation as a repeatable automated layer, then real devices as Phase 12 acceptance tests. Emulation is not proof of actual iOS Safari compatibility.

## Acceptance gate

- [ ] Student can complete the entire process on a narrow phone without horizontal scrolling.
- [ ] Browser refresh restores server state safely.
- [ ] Double tap cannot duplicate a submission.
- [ ] Browser storage holds no long-lived auth token or authoritative selection.
- [ ] Option list is rendered from the Rust API and not independently rebuilt from frontend tags.
- [ ] UI does not claim official registration unless downstream registration is confirmed.
