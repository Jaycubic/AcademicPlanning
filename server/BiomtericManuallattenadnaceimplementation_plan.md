# Manual Sports Attendance Override Feature

Allow authorized users (admin, SportsFaculty, SportsVisitingFaculty) to manually toggle **Absent ↔ Present** for non-biometric attendance entries via the existing calendar modal. Manual overrides persist across rebuild cycles and can be **reverted back to Absent** at any time. All changes are audit-logged.

## Key Behavior: Three Types of Attendance

| Type | Source | Editable? | Visual Style |
|------|--------|-----------|--------------|
| **Biometric Present (P)** | ESSL punch device | ❌ Immutable | Solid green badge |
| **Manual Present (P override)** | Admin/coach toggle | ✅ Can revert to Absent | Green badge with pencil icon + dashed border |
| **Absent (A)** | No punch detected | ✅ Can override to Present | Gray badge (clickable for authorized roles) |

> The toggle is **bidirectional for manual overrides only**: Absent → Manual Present → Absent → Manual Present, etc. Biometric Present is **always immutable** — the punch machine's word is final.

## User Review Required

> [!IMPORTANT]
> **Role restrictions & coach scoping:**
> - `admin` — can override attendance for **any** sport
> - `SportsFaculty` / `SportsVisitingFaculty` — can only override attendance for **their own sports** (matched by `req.user.username === coach_name` in the attendance record)
> - All other roles — read-only calendar, no edit controls

> [!NOTE]
> **Engine safety.** The attendance engine's core destroy + bulkCreate logic is **left completely untouched**. Instead, we use a surgical "skip" approach: the engine simply excludes overridden rows from its destroy/create cycle. Overridden rows are invisible to the engine — it works around them.

## Override Reasons (Hardcoded)

Users must select a reason from a fixed dropdown when overriding:

| Reason Code | Display Text |
|-------------|-------------|
| `MEDICAL` | Medical exemption |
| `FINGERPRINT` | Fingerprint did not work |
| `DEVICE_ERROR` | Biometric device error |
| `LATE_ARRIVAL` | Student arrived late (after punch window) |
| `OTHER` | Other (admin only) |

---

## Proposed Changes

### Database — New Table: `sports_attendance_overrides`

This is the source of truth for manual edits. The attendance engine will consult this table during rebuild.

#### [NEW] `sports_attendance_overrides` (PostgreSQL table via Sequelize migration)

| Column | Type | Description |
|--------|------|-------------|
| `id` | SERIAL PK | Auto-increment |
| `stu_num` | CHAR(10) | Student number |
| `sports_course` | VARCHAR(120) | Full sports course string |
| `term` | DECIMAL | Term number |
| `punchdate` | VARCHAR(10) | Date in DD-MM-YYYY format (matches `sports_attendance.punchdate`) |
| `original_attendance` | CHAR(1) | Always 'A' (the value being overridden) |
| `new_attendance` | CHAR(1) | Always 'P' (the override value) |
| `is_active` | BOOLEAN | `true` = override in effect, `false` = reverted |
| `override_reason` | VARCHAR(50) | Reason code from hardcoded list (e.g. 'MEDICAL', 'FINGERPRINT') |
| `overridden_by_user_id` | INTEGER | `req.user.userId` from JWT |
| `overridden_by_username` | TEXT | `req.user.username` from JWT |
| `overridden_by_role` | TEXT | `req.user.role` from JWT |
| `reverted_by_user_id` | INTEGER | Who reverted (null if still active) |
| `reverted_by_username` | TEXT | Who reverted (null if still active) |
| `reverted_at` | TIMESTAMPTZ | When it was reverted (null if still active) |
| `student_name` | VARCHAR(80) | Denormalized for easy log display |
| `coach_name` | VARCHAR(60) | Denormalized for easy log display |
| `created_at` | TIMESTAMPTZ | When the override was created |
| `updated_at` | TIMESTAMPTZ | When the override was last updated |

**Unique constraint**: `(stu_num, sports_course, term, punchdate)` — one override per student-course-date.

---

### Backend — Model

#### [NEW] [SportsAttendanceOverride.js](file:///d:/AcademicPlanning/AcademicPlanning/server/models/SportsAttendanceOverride.js)

Sequelize model for `app.sports_attendance_overrides`. Schema mirrors the table above. Timestamps enabled, underscored naming.

---

### Backend — Attendance Engine (Surgical Skip — No Core Logic Changes)

#### [MODIFY] [generateSportsAttendance.js](file:///d:/AcademicPlanning/AcademicPlanning/server/service/generateSportsAttendance.js)

> [!NOTE]
> The engine's destroy + bulkCreate flow is **NOT changed**. We only add two surgical exclusion filters so overridden rows are invisible to the engine.

Current flow (UNCHANGED):
```
1. Compute attendance records (P/A) from biometric punches
2. Destroy all existing attendance for student (within transaction)
3. BulkCreate new records (within transaction)
```

Surgical additions:
```
Before step 2:
  → Fetch active override keys for this student from sports_attendance_overrides
  → Build a Set of (sports_course, term, punchdate) tuples

Step 2 (destroy): Add WHERE NOT condition to exclude overridden rows
  → These rows stay in the table untouched

Step 3 (bulkCreate): Filter out records that match override keys
  → Don't recreate rows that already exist as overrides
```

**Why this is safe:**
- The engine's core logic (computing P/A from biometric punches, transaction safety, concurrency guard) is **100% untouched**
- Overridden rows simply don't participate in the destroy/create cycle — they're invisible
- If an override is reverted (`is_active = false`), its key is no longer in the exclusion set → the engine naturally reclaims that row on the next cycle and writes 'A'
- If a biometric punch later arrives for an overridden date, the engine would skip that date (the override row already has 'P'), which is correct behavior

**Changes to `rebuildAttendanceForStudent(stuNum)` (lines ~220-240):**

```js
// ── Fetch active overrides to SKIP during destroy/create ──────────────
const SportsAttendanceOverride = require('../models/SportsAttendanceOverride');
const activeOverrides = await SportsAttendanceOverride.findAll({
  where: { stu_num: stuNum, is_active: true },
  attributes: ['sports_course', 'term', 'punchdate'],
  raw: true,
});
const overrideKeys = new Set(
  activeOverrides.map(o => `${o.sports_course}||${o.term}||${o.punchdate}`)
);

// ── Original transaction (destroy + create) — with surgical exclusions ──
const t = await SportsAttendance.sequelize.transaction();
try {
  // DESTROY: Skip overridden rows (they stay in the table untouched)
  if (overrideKeys.size > 0) {
    const excludeConditions = activeOverrides.map(o => ({
      [Op.and]: [
        { sports_course: o.sports_course },
        { term: o.term },
        { punchdate: o.punchdate },
      ]
    }));
    await SportsAttendance.destroy({
      where: {
        stu_num: stuNum,
        [Op.not]: { [Op.or]: excludeConditions },
      },
      transaction: t,
    });
  } else {
    // No overrides — original destroy (unchanged)
    await SportsAttendance.destroy({
      where: { stu_num: stuNum },
      transaction: t,
    });
  }

  // BULKCREATE: Filter out records matching override keys
  const recordsToCreate = attendanceRecords.filter(rec => {
    const key = `${rec.sports_course}||${rec.term}||${rec.punchdate}`;
    return !overrideKeys.has(key);
  });

  if (recordsToCreate.length > 0) {
    await SportsAttendance.bulkCreate(recordsToCreate, { transaction: t });
  }

  await t.commit();
} catch (err) {
  await t.rollback();
  throw err;
}
```

---

### Backend — Routes & Controller

#### [MODIFY] [sportsAttendanceRoutes.js](file:///d:/AcademicPlanning/AcademicPlanning/server/routes/sportsAttendanceRoutes.js)

Add 2 new routes:

```js
// Override attendance (Absent → Present)
router.post('/override', validateToken, sportsAttendanceController.overrideAttendance);

// Get override audit logs (paginated)
router.get('/override-logs', validateToken, sportsAttendanceController.getOverrideLogs);
```

#### [MODIFY] [sportsAttendanceController.js](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/sportsAttendanceController.js)

Add 2 new controller methods:

**`overrideAttendance(req, res)`** — Handles both **create** and **revert** (toggle):
1. **Role validation**: `req.user.role` must be in `['admin', 'SportsFaculty', 'SportsVisitingFaculty']`
2. **Coach scoping** (critical):
   - If role is `SportsFaculty` or `SportsVisitingFaculty`: verify `req.user.username === coach_name` on the attendance record. Reject if mismatch ("You can only edit attendance for your own sports")
   - If role is `admin`: no scoping restriction
3. **Reason validation**: `reason` must be one of the hardcoded reason codes (`MEDICAL`, `FINGERPRINT`, `DEVICE_ERROR`, `LATE_ARRIVAL`, `OTHER`). `OTHER` only allowed for `admin`.
4. Accept body: `{ stu_num, sports_course, term, punchdate, reason, action }` where `action` is `'override'` or `'revert'`
5. **If action = 'override':**
   - Verify the attendance record exists and is currently 'A' (not biometric P)
   - Upsert into `sports_attendance_overrides` with `is_active = true`
   - Immediately update `sports_attendance` row: `attendance = 'P'`, `punchtime = NULL`
6. **If action = 'revert':**
   - Verify an active override exists for this key (prevents reverting biometric P)
   - Update `sports_attendance_overrides`: set `is_active = false`, `reverted_by_*`, `reverted_at`
   - Immediately update `sports_attendance` row: `attendance = 'A'`
7. Invalidate Redis cache for this student's calendar
8. Return success with updated calendar data

**`getOverrideLogs(req, res)`**:
1. Paginated query on `sports_attendance_overrides` (both active and reverted) with filters
2. Each log entry shows: student, sport, date, action (override/revert), who did it, when, reason
3. Return paginated results with total count

#### [MODIFY] [getStudentCalendar](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/sportsAttendanceController.js#L414-L486)

Enhance the calendar response to include override metadata per date, so the frontend knows which "P" entries are manual overrides vs biometric:
- Query `sports_attendance_overrides` (active only) for the student
- Add `is_override: true`, `override_by`, `override_at` to relevant date entries
- Frontend uses this to:
  - Render manual P with distinct style (dashed border + pencil icon)
  - Show "Revert to Absent" option on click instead of "Mark as Present"

---

### Backend — Exports Integration

#### [MODIFY] [sportsAttendanceController.js](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/sportsAttendanceController.js) — `exportSportsAttendance` and `exportConsolidatedSportsAttendance`

No changes needed for these! Since overrides are applied directly to `sports_attendance` table rows (attendance column = 'P'), the existing export queries will automatically include overridden records in their P/A counts. The overrides are transparently reflected in all existing views, counts, and exports.

---

### Frontend — Calendar Modal Enhancement

#### [MODIFY] [SportsAttendanceDashboard.jsx](file:///d:/AcademicPlanning/AcademicPlanning/Code/src/pages/SportsAttendanceDashboard.jsx)

**In `AttendanceCalendar` component (line 97–276):**

1. **Absent badges (gray)** — clickable for authorized roles:
   - On click → modal with **reason dropdown** (hardcoded options: Medical exemption, Fingerprint did not work, Biometric device error, Student arrived late, Other — admin only)
   - On confirm → call `sportsAttendanceService.overrideAttendance({ action: 'override', reason, ... })`
   - Badge changes to **Manual Present** style

2. **Manual Present badges (green dashed border + ✏️ icon)** — clickable to revert:
   - On click → confirmation dialog: "Revert [Student] back to Absent on [Date]?"
   - On confirm → call `sportsAttendanceService.overrideAttendance({ action: 'revert', ... })`
   - Badge changes back to **Absent** style

3. **Biometric Present badges (solid green)** — NOT clickable, no cursor change, immutable
   - Tooltip: "Present (Biometric) — Punched at [time]"

4. Only render click handlers if `user.role` is in `['admin', 'SportsFaculty', 'SportsVisitingFaculty']`
   - For `SportsFaculty`/`SportsVisitingFaculty`: only show edit controls on sports where `user.username === coach_name`
5. On success, refresh calendar data + show success toast
6. **Manual Present** tooltip: "Manually marked Present by [Username] on [DateTime] — Click to revert"

7. **Updated legend** in calendar modal:
   - 🟢 **Present** (solid green) — Biometric
   - 🟢✏️ **Present (Manual)** (green dashed) — Admin/Coach override, click to revert
   - ⚫ **Absent** (gray) — Click to mark Present
   - ⬜ **Scheduled** (light gray) — Future session
   - 🔵 **Enrolled** / 🔴 **Dropped**

---

### Frontend — Service Layer

#### [MODIFY] [sportsAttendanceService.js](file:///d:/AcademicPlanning/AcademicPlanning/Code/src/services/sportsAttendanceService.js)

Add 2 new methods:

```js
async overrideAttendance({ stu_num, sports_course, term, punchdate, reason }) {
  // POST /api/sports-attendance/override
}

async getOverrideLogs(page, limit, filters) {
  // GET /api/sports-attendance/override-logs
}
```

---

### Frontend — New Page: Attendance Override Logs

#### [NEW] [SportsAttendanceOverrideLogs.jsx](file:///d:/AcademicPlanning/AcademicPlanning/Code/src/pages/SportsAttendanceOverrideLogs.jsx)

A table page (following existing patterns like SportsAttendanceDashboard) showing:

| Column | Description |
|--------|-------------|
| Student Name | Name + stu_num |
| Sports Course | Full course string (parsed for display) |
| Date | The overridden date |
| Action | "Override (A→P)" or "Reverted (P→A)" |
| Reason | Override reason text |
| Changed By | Username + role |
| Changed At | Timestamp of override/revert |
| Status | Active ✅ / Reverted ↩️ |

Features:
- Search (by student name/number)
- Filter by sport, date range, status (active/reverted)
- Pagination
- Color-coded rows: active overrides in light green, reverted in light yellow

---

### Frontend — Navigation & Routing

#### [MODIFY] [navigation.js](file:///d:/AcademicPlanning/AcademicPlanning/Code/src/constants/navigation.js)

Add to Sports Admin group:
```js
{ name: 'Attendance Override Logs', href: '/sports-override-logs', icon: ClipboardDocumentListIcon, 
  roles: ['admin', 'SportsFaculty', 'SportsVisitingFaculty'] },
```

#### [MODIFY] [App.jsx](file:///d:/AcademicPlanning/AcademicPlanning/Code/src/App.jsx)

Add route:
```jsx
const SportsOverrideLogs = lazy(() => import('./pages/SportsAttendanceOverrideLogs'))
// ...
<Route path="/sports-override-logs" element={<SportsOverrideLogs />} />
```

---

## Summary of Files

| Action | File | Purpose |
|--------|------|---------|
| **NEW** | `server/models/SportsAttendanceOverride.js` | Sequelize model for override audit table |
| **NEW** | `Code/src/pages/SportsAttendanceOverrideLogs.jsx` | Frontend page for viewing override logs |
| **MODIFY** | `server/service/generateSportsAttendance.js` | Apply overrides during rebuild cycle |
| **MODIFY** | `server/controllers/sportsAttendanceController.js` | Override API + logs API + calendar enhancement |
| **MODIFY** | `server/routes/sportsAttendanceRoutes.js` | Add override and logs routes |
| **MODIFY** | `Code/src/services/sportsAttendanceService.js` | Frontend API methods |
| **MODIFY** | `Code/src/pages/SportsAttendanceDashboard.jsx` | Calendar modal edit capability |
| **MODIFY** | `Code/src/constants/navigation.js` | Add nav entry |
| **MODIFY** | `Code/src/App.jsx` | Add route |

## Verification Plan

### Automated Tests
- No existing test suite detected in this project.

### Manual Verification
1. **Override flow**: Open calendar → click Absent day → confirm → verify badge changes to Manual Present (green dashed + ✏️)
2. **Revert flow**: Click the Manual Present badge → confirm revert → verify badge returns to Absent (gray)
3. **Biometric immutability**: Verify that Biometric Present (solid green) badges have no click handler
4. **Persistence**: Wait for 2+ minutes (rebuild cycle) → reopen calendar → verify active overrides remain as Present, reverted overrides remain as Absent
5. **Audit log**: Navigate to Override Logs → verify both override and revert actions appear with correct user/timestamp
6. **Export**: Export consolidated report → verify active overrides count as Present, reverted overrides count as Absent
7. **Biometric precedence**: If a student later punches for an overridden date, biometric P (with punchtime) takes precedence — both yield P, no conflict
8. **Role restriction**: Login as Student role → verify no edit controls appear in calendar
9. **Re-override**: After reverting, click Absent again → verify a new override can be created (new log entry)
