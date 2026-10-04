# PHASE 5 — Access Scope (Dean/HOD) & Submission Workflow  *(backend)*

**Owner:** Member B  **Needs:** P1, P4 merged  **Feeds:** P6, P7 (`usePlanningScope`), P8
**Read first:** `00_OVERVIEW.md` §4.2, §7, §13 (Q6); `PHASE_4_PLANNING_GRID_API.md` §1.1 (**`permissionGate` seam**) and §4; existing: `server/middleware/auth.js` (JWT payload `{userId, username, role, fpHash}`; `requireAdmin`), `server/models/{User,Hod,School,Department}.js`, one controller that sends mail (copy the `nodemailer.createTransport` block from `server/controllers/taskController.js` ~L22 — same env vars, do not invent new ones).

> **Antigravity prompt header:** *Replace the internals of `permissionGate.js` without changing its exported signatures (P4 already calls them synchronously). All new endpoints use the response envelope. Every transition writes `plan_audit_log`.*

---

## 1. Owns / Edits
**Create**
```
server/service/planning/scopeResolver.js
server/service/planning/activeFlag.js            (isActiveToken(v): 'yes','y','true','1','active' case-insens.; uses cycle.config.strength_filter.active_values when provided)
server/service/planning/completeness.js
server/service/planning/notifier.js
server/workers/planning/notifyHandler.js         (registers NOTIFY)
server/middleware/planningScope.js               (attachScope)
server/controllers/planning/workflowController.js
server/service/planning/__tests__/{scopeResolver,permissionGate,completeness}.test.js
```
**Edit**
```
server/service/planning/permissionGate.js        (replace internals, SAME exports)
server/routes/planningWorkflowRoutes.js          (fill the P1 stub)
server/routes/planningGridRoutes.js              (+1 line: router.use(attachScope) FIRST — also add to planningFacultyRoutes.js (P6) and planningReportRoutes.js (P9) when they are created)
server/controllers/planning/cycleController.js   (transition guard fix, §6)
```

## 2. Identity → scope (`scopeResolver.js`)
`resolveScope(user)` where `user = req.user` (JWT). Cache per `userId` in a `Map` with 60 s TTL (`clearScopeCache(userId?)` exported; called after user/HOD/school edits is **not** required — TTL is enough).
1. Load `User` by `userId` → `email` (lower/trim). Missing email → empty scope (plus `warnings:['USER_HAS_NO_EMAIL']`).
2. `is_admin = user.role === 'admin'`.
3. **HOD:** `SELECT department_id FROM app.hod WHERE lower(trim(email)) = :email` and `isActiveToken(active)`.
4. **Dean:** `SELECT id, code, description FROM app.school WHERE :email = ANY(string_to_array(lower(regexp_replace(coalesce(email_id,''),'\s','','g')), ','))` (supports several comma-separated e-mails in `email_id` — confirm with the Phase-1 discovery report; if it is always single, a plain equality is fine). Dean departments = all `app.department WHERE school_id = ANY(deanSchoolIds)`.
5. Union: `department_ids = hodDepts ∪ deanDepts`; `school_ids = deanSchools ∪ schools of hodDepts`.
Return:
```json
{ "is_admin": false, "roles": ["HOD","DEAN"], "email": "…",
  "schools":     [{"id":2,"code":"FB","description":"Faculty of Business"}],
  "departments": [{"id":7,"description":"Finance","school_id":2,"is_hod":true,"is_dean":false}],
  "warnings": [] }
```
`roles` contains `ADMIN` when admin. Never log e-mails.

`middleware/planningScope.js`: `attachScope(req,res,next)` → `req.planningScope = await resolveScope(req.user)` (try/catch → 500 `SCOPE_ERROR`).

## 3. `permissionGate.js` (new internals; exports unchanged + two helpers)
```js
assert(req, { action, cycle, departmentId, submission })  // sync; uses req.planningScope; throws {http, code, message}
scopeWhere(req, alias='o')   // admin → {sql:'',replacements:{}}; else {sql:`AND ${alias}.department_id = ANY(:scopeDepartmentIds)`, replacements:{scopeDepartmentIds:[…]}}; empty scope → {sql:'AND FALSE'}
canDo(req, action, ctx) → boolean   // same logic, non-throwing, used to build `can` in /me/scope and row flags
```
**Matrix** (✔ = allowed when the extra condition holds; anything else → 403 `FORBIDDEN`, or 409 `CYCLE_STATE`/`CYCLE_LOCKED`/`SUBMISSION_STATE` when only the state is wrong):

| Action | Admin | Dean (dept ∈ own school) | HOD (dept ∈ own depts) |
|---|---|---|---|
| `GRID_READ`, `REPORT_READ` | any cycle | cycle ≥ FACULTY_ENTRY | cycle ≥ FACULTY_ENTRY |
| `FEEDBACK_READ` | ✔ | ✔ | ✔ |
| `FACULTY_EDIT` / `REMARK_EDIT` | cycle ≠ LOCKED | cycle ∈ {FACULTY_ENTRY, UNDER_REVIEW} **and** submission ≠ APPROVED | cycle = FACULTY_ENTRY **and** submission ∈ {OPEN, RETURNED} |
| `SUBMIT` | ✔ (on behalf) | ✗ | cycle = FACULTY_ENTRY, submission ∈ {OPEN, RETURNED} |
| `RETURN`, `APPROVE` | cycle ∈ {FACULTY_ENTRY, UNDER_REVIEW}, submission = SUBMITTED | same | ✗ |
| `STRUCT_EDIT`, `OFFERING_EDIT` | as P4 (≠ LOCKED, ≠ DRAFT) | ✗ | ✗ |
"Cycle ≥ FACULTY_ENTRY" order = `CYCLE_STEPS` index. Baseline cycles (`is_baseline`) → only `GRID_READ/REPORT_READ`. A user who is both HOD and Dean uses the **most permissive row that applies** for the department in question.
`departmentId` for section-level calls is the offering's `department_id` (load it before asserting). Offerings with `department_id IS NULL` are admin-only.

## 4. Endpoints (`planningWorkflowRoutes.js`, all `validateToken` + `attachScope`)
| Route | Behaviour |
|---|---|
| `GET /me/scope` | `{data: {...resolveScope, can: {structure_edit, faculty_edit, submit, review, any_planning: bool}}}` — `can.*` are **capability hints for UI only**; the API re-checks. `faculty_edit/submit` = has any HOD dept; `review` = has any Dean school or admin. |
| `GET /cycles/:id/submissions` | rows (scoped; admin all): `{department_id, department, school_id, school, status, applicable, hod:{name}, dean:{name}, submitted_at, submitted_by_name, reviewed_at, review_note, completeness:{sections, with_pf, tbd_pf, missing_pf, credit_mismatch, with_remark, pct}}`. `applicable = sections>0`. Order school, department. `meta:{all_submitted: bool (all applicable ∈ SUBMITTED|APPROVED), all_approved: bool, counts:{OPEN,SUBMITTED,RETURNED,APPROVED,NA}}`. Query `?school_id=&status=`. |
| `GET /cycles/:id/submissions/:departmentId/findings` | proxies Rust `validate` with `{cycle_id, department_id}`; returns `{data:{counts, findings}}` (`ENGINE_DOWN` 502 if Rust down). Scope-checked (`GRID_READ`). |
| `POST /cycles/:id/submissions/:departmentId/submit` | body `{note?}`. Gate `SUBMIT`. Run validate. **Blocking (ERROR) findings:** `V004, V005, V007, V010, V011, V012` plus `V006` only when `config.allow_tbd_on_submit===false`. If any → **422** `{code:'SUBMIT_BLOCKED', details:{findings}}`. Else status `SUBMITTED`, `submitted_by/at`, `completeness` snapshot, `review_note=NULL`; audit; enqueue `NOTIFY` (`SUBMITTED`). Idempotent if already SUBMITTED (200, no mail). |
| `POST …/return` | body `{note}` (**required, ≥10 chars**, else 400 `VALIDATION`). Gate `RETURN`. status `RETURNED`, `reviewed_by/at`, `review_note`; notify HOD(s) (`RETURNED`). |
| `POST …/approve` | body `{note?}`. Gate `APPROVE`. status `APPROVED`; notify HOD(s) (`APPROVED`). Re-run validate first; **ERROR findings block approval too** (`APPROVE_BLOCKED`) unless `admin` passes `{force:true}` (audited). |
| `POST /cycles/:id/submissions/reopen` (admin) | body `{department_id, note}`: any status → `OPEN` (used after LOCK→UNDER_REVIEW corrections). |
| `POST /cycles/:id/submissions/notify` (admin) | body `{kind:'KICKOFF'|'REMINDER', department_ids?: []}` → enqueue `NOTIFY`; KICKOFF → all HODs of applicable depts; REMINDER → only OPEN/RETURNED. Returns `{queued: n}`. |
All state changes: `SELECT … FOR UPDATE` on the `plan_submission` row; `409 SUBMISSION_STATE {details:{current}}` on illegal moves. Audit entity `SUBMISSION`.

## 5. Completeness (`completeness.js`)
`computeCompleteness(cycleId, departmentIds?)` — one grouped SQL over active sections joined to PRIMARY/SECONDARY rows & offering credits:
`sections`; `with_pf` = PRIMARY exists and not `is_tbd`; `tbd_pf` = PRIMARY `is_tbd`; `missing_pf` = no PRIMARY row; `credit_mismatch` = V005 condition; `with_remark`; `pct = round(100*with_pf/sections)` (0 if no sections). This is used by `GET submissions` (live) and snapshotted on submit.

## 6. Fix P1's lock guard (required)
`cycleController.transitionCycle`: `→ LOCKED` guard must require `APPROVED` only for departments with `applicable` (≥1 active section); departments with 0 sections are ignored. Also add guard `FACULTY_ENTRY → UNDER_REVIEW`: allowed when `all_submitted` **or** admin passes `{force:true, reason}`. Add matching unit test.

## 7. Notifications (`notifier.js` + `notifyHandler.js`)
`sendMail({to, subject, html})` using the transporter copied from `taskController`; **never throws** (log + continue). Templates (plain HTML, no student or faculty personal data — only department, cycle, counts, deep link `${FRONTEND_URL}/planning/workspace?cycle=<id>` or `/planning/review?cycle=<id>&school=<id>`):
`KICKOFF` (to HODs), `REMINDER` (HODs, includes completeness %), `SUBMITTED` (to Dean e-mails), `RETURNED` (HOD, includes the Dean's note), `APPROVED` (HOD). Recipient e-mails come from `hod.email` (active) / `school.email_id`. If `FRONTEND_URL` env missing → omit link. Rate limit: max one KICKOFF/REMINDER per department per 12 h (`config.runs.notify[deptId]` timestamp) unless `force`.

## 8. Tests
- `scopeResolver`: HOD only; Dean only; both; admin; no e-mail; inactive HOD; multi-email `email_id`.
- `permissionGate`: every cell of the matrix (table-driven, ≥ 40 cases) incl. 403 vs 409 selection and baseline read-only.
- `completeness`: fixture with 4 sections (assigned, TBD, missing, mismatch) → counts.
- Integration (supertest if available, else documented curl): HOD submits with a V005 error → 422; fix → submit → Dean returns without note → 400; with note → HOD editable again.

## 9. Acceptance checklist
- [ ] P4 routes now allow Dean/HOD **read** (scoped) and still 403 structure edits; non-admin never sees other departments' rows (`scopeWhere` proven by test).
- [ ] `GET /me/scope` correct for an HOD, a Dean, an admin, and a user with neither (empty arrays, `any_planning:false`).
- [ ] Full cycle: FACULTY_ENTRY → HOD submit → Dean return → HOD resubmit → Dean approve → all approved → admin LOCK succeeds with 0-section departments ignored.
- [ ] Mail failures never fail requests; no PII in mail bodies.
- [ ] No change to P4 function signatures; `permissionGate` unit tests green.
