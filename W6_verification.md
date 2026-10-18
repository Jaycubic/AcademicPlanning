> Read `../00_README_START_HERE.md` first. Run after W1–W5.

# W6 — Verification and rollout
## Checklist (user, on staging)
1. `/planning` with no cycles → empty state + **New cycle**; no spinner loops.
2. Create a cycle → lands on **Prepare → Setup**; pills show Prepare / Allocate / Build; progress strip 0/2, 0/4, 0/3.
3. Setup: scope, defaults, readiness → **Complete setup**.
4. Cross-listing: existing rules visible immediately → **Agree & continue** → "Continue to Allocate →".
5. Allocate → Allocation: **Run allocation** enabled; grid appears; **no stat cards**; Core rows locked.
6. Reopen Cross-listing → Allocation tab and Allocate pill show ⚠ stale.
7. Course review → drop an elective, try dropping Core (rejected). Electives → import `ElectivesSelection`, force-allocate. Capacity → reconcile → **Freeze demand**.
8. Build → Sectioning (grid, generate, validate) → Faculty (assign, submit) → Final (approve, lock).
9. On every one of the nine stages **Export** sits immediately left of the primary action and produces an `.xlsx`.
10. HOD login: only Build, only own department. Dean login: Final, own school.
11. Old URLs (`/planning/console`, `/annexureStudent`, …) never show a blank page.
## Order of work and rollout
W1 (unblock) → W2 (architecture) → W3 → W4 → W5 → W6. Ship W1 on its own first: it makes the current screen usable. Frontend-only; rollback = redeploy the previous build. No SQL in W1–W5 except running `UI_CLEANUP.sql` block A if cycle 6 is still `workflow_version = 1`.
