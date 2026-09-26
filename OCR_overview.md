# MasterClass Payment Screenshot + OCR + Drive Backup
## Sub-Project Overview & File Guide

This is an **addendum** to the original 4-phase MasterClass Attendance-Boost project
(already fully built and running). It replaces manual UTR entry with a payment-screenshot
upload, backed by a synchronous image-quality gate and two fully asynchronous background
pipelines (OCR extraction, Google Drive backup). Split into **6 phases**.

| File | Depends on | Delivers |
|---|---|---|
| **`OCR_PHASE1_Database_Migration.md`** | Original 4-phase project | Schema relaxation (`transaction_id` now nullable) + new `sports_masterclass_payment_processing` tracking table. Pure SQL, run directly. |
| **`OCR_PHASE2_Quality_Gate.md`** | Phase 1 | `POST /upload-screenshot` — fast, deterministic, synchronous image-quality check (dimensions, blur/sharpness, brightness, contrast, format/size). The *only* synchronous piece of this whole sub-project. |
| **`OCR_PHASE3_Registration_Flow_Rewire.md`** | Phases 1–2 | Removes the manual UTR field entirely (backend `/register` + frontend form). Registration becomes instant — no OCR, no Drive, in the request path. |
| **`OCR_PHASE4_OCR_Worker.md`** | Phases 1, 3 | New standalone process (`rust-masterclass-worker`) — Tier 1 stack (`image`/`imageproc` + shelled-out `tesseract` CLI + regex) extracts the UTR from each screenshot, fully in the background. |
| **`OCR_PHASE5_Drive_Upload_Worker.md`** | Phases 1, 3 (parallel with Phase 4) | Same worker process, second loop — backs up every screenshot to the shared Google Drive folder, using the existing `app.users` refresh-token pattern from `importAnnexureController.js`, bounded by a semaphore so uploads can't trip Drive's rate limits. |
| **`OCR_PHASE6_Admin_Integration.md`** | Phases 1–5 | Surfaces everything to admin: status badges, extracted UTR, Drive link, manual retry actions, export columns. The only phase that's actually visible to a human. |

### Build order
1. **Phase 1 first**, always — everything else assumes the relaxed schema and the new table
   exist.
2. **Phase 2, then Phase 3** — the quality gate has to exist before the registration flow
   can be rewired to depend on it.
3. **Phases 4 and 5 can run in parallel** — the OCR loop and the Drive loop are fully
   independent of each other (different status columns, different failure modes, no shared
   state beyond both living in the same worker binary for deployment convenience).
4. **Phase 6 last** — it only has something to show once real rows are flowing through
   Phases 3–5 end to end.

### The one rule that applies to every phase touching `src/`
The frontend and the admin dashboard have both been hand-tuned since the original spec was
written. **Every phase below is a patch, never a rewrite.** Each phase file spells this out
again in its own §0.X, but the short version: find the specific element described, change
only that, leave everything else — layout, styling, component structure, copy that isn't
explicitly mentioned — exactly as it already is.

### Key architectural decisions locked in across all 6 files
- **No student-facing confirmation of the UTR, ever** — the screenshot is the evidence of
  record; a failed OCR read is an acceptable outcome, not an error state for the student.
- **Two-speed pipeline**: one fast synchronous quality gate (Phase 2) in the request path,
  everything else (OCR, Drive) fully asynchronous in a separate worker process (Phases 4–5).
- **No Python** — the whole sub-project stays in Rust, inside/alongside the existing
  `rust-masterclass-service` codebase, as a second binary (`rust-masterclass-worker`) so a
  background job survives a restart/deploy of the main API process.
- **Tier 1 OCR stack**: pure-Rust `image`/`imageproc` preprocessing + the installed
  `tesseract` CLI binary + regex extraction — no OpenCV bindings.
- **`transaction_id` is now best-effort and nullable** — populated later by the OCR worker,
  never required for a registration to be valid.
- **Google Drive uploads are concurrency-bounded** via a `tokio::sync::Semaphore` (default
  3 concurrent uploads) to protect against rate limits during a registration burst.
