> Read `../00_README_START_HERE.md` first. Depends on W2.

# W3 — Prepare screen: 1 Setup · 2 Cross-listing
Route `/planning/prepare[/setup|/crosslist]`. Admin only.

## 1 Setup (`SetupStage.jsx`) — one page, five sections, no stat cards
Order top to bottom: **Scope** (batches) → **Course attribute rules** → **Cycle defaults** → **Prior cycle & baseline import** → **Readiness** (blockers vs warnings).
Details are in `ui_redesign/phases/U3_setup_stage.md`. **Primary action:** *Complete setup* (disabled with a tooltip listing blockers). **Export:** Scope, Readiness, Students per batch.

## 2 Cross-listing (`CrossListStage.jsx`) — the rules already exist
The negative cross-listing rules already live in the database (`app.negative_prerequisites`), so the admin does **not** import or build them. The screen is a review screen:
1. **On open** (stage auto-started) the page calls the idempotent snapshot (`POST /cycles/:id/crosslist/snapshot`) **silently** if the cycle has no rules yet, then shows the rules for the batches chosen in Setup. No empty "import first" state unless the master table really has nothing for those batches.
2. **What the admin sees:** a single table, one row per rule (Batch · Major · Minor · Course · Cannot be taken with · Source · Status), filters (batch, major, minor, text), and a one-line summary ("214 rules apply to your scope; 3 added this cycle"). Nothing else on the screen.
3. **What the admin can do:** *Add rule* (drawer, with how many students it affects), *Disable* / *Remove* / *Restore* per row or in bulk. Master rules are never edited in place; changes live in the cycle copy.
4. **Primary action:** **Agree & continue** (completes the stage and unlocks Allocation). A one-click path for admins who accept the rules as they are.
5. **Overflow ⋯:** *Check master for changes* (the former "Pull latest from sheet", shows a diff drawer, never auto-applies), *Export*.
Backend: no new endpoints (Phase 4/5 already built them). **Assumption to confirm with the user:** the original message was cut off after "the only thing the Admin creator see is …"; this phase assumes it means *the existing rules, for review, nothing to import*. Adjust this section if they meant something else.
**Tests (vitest):** silent snapshot on first open only; table filters; Agree enabled with zero edits; Add rule shows impact; no import UI on the main screen.
**Done when:** an admin opens Cross-listing, sees the existing rules immediately, clicks **Agree & continue**, and lands on Allocate.
