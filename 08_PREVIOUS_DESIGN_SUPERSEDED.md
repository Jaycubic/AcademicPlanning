# 08 — Previous Standalone-Cycle Design Is Superseded

The earlier package `ElectivesPortal_Implementation_Phases_v1` described a student Electives Portal and its own admin-managed cycle. After inspection of the actual uploaded codebase, that boundary is incorrect for the owner's intended workflow.

For this repository, the following earlier ideas are superseded wherever they conflict with this correction pack:

- An admin page that asks the user to “Create a draft cycle”.
- A separate elective-cycle identity that duplicates the academic year, batch, semester and planning-cycle context.
- A separate visible Electives workflow screen.
- Treating portal candidate snapshots or portal-cycle fields as the authoritative source of course eligibility.
- Treating a separate portal cycle as the unit of targeting for only one batch/student scope.

The following earlier concepts remain valid if reattached to the existing Planning cycle:

- student ID + registered email verification;
- dedicated Rust service behind the existing Node proxy;
- secure session/auth controls, rate limits, idempotency and audit;
- direct MySQL reads from `studentdata` (no PostgreSQL identity mirror);
- actual `plan_allocation` rows and current course decisions as the eligibility source;
- configurable credit/count rules and display of existing/projected term credits;
- student save/submit history and safe course-drop re-selection handling;
- local tests, stress/device checks, controlled release and explicit no-production-access boundaries.

The correction is primarily a workflow/domain integration refactor, not a rewrite of the whole Planning engine. The implementation agent must preserve current Planning behavior, existing user edits, the allocation service, current course decisions, force allocation, import flows, reporting, and downstream Capacity/Sectioning dependencies.
