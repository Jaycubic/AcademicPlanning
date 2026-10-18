> Read `../00_README_START_HERE.md` first. Depends on W2.

# W5 — Build screen: 7 Sectioning · 8 Faculty · 9 Final
Route `/planning/build[/sectioning|/faculty|/final]`. Admin sees all three; HOD/Dean see only what applies to them (W2 role rules).

| Tab | Body (embedded workspaces, see `ui_redesign/phases/U5`) | Stats | Primary action |
|---|---|---|---|
| 7 Sectioning | inner tabs: **Offerings & sections** (grid) · **Generate** (run sectioning, validate plan) · **Section IDs** | Offerings · Sections · Without sections · Findings | **Run sectioning** → **Complete sectioning** |
| 8 Faculty | inner tabs: **Assign faculty** · **Submissions** · **Course owners** | Assigned x/y · Unassigned · Departments submitted · Load warnings | **Complete faculty entry** (admin) / **Submit for my department** (HOD) |
| 9 Final | inner tabs: **Review & approve** · **Reports** · **Lock & export** | Approved departments x/y · Open findings | **Lock cycle** |

Rules
- Inner tabs are secondary (smaller, underlined); only one level of tabs is ever visible per level: StageTabs (stages) → inner tabs (views).
- HOD default tab = *Assign faculty* for their department; Dean default = *Review & approve*; both see the same header/Export placement.
- The embedded workspaces take `cycleId` as a prop and never render `PageShell` or their own cycle switcher (U5 pattern).
- Sectioning and Faculty use the **same** `StageHeader`, `StageFooter`, status model as W2; no page has its own header.
- `Run sectioning` is disabled until **Capacity** is completed (shows "Waiting for: Capacity – Freeze demand" with a link).
**Tests (vitest):** inner-tab rendering per role; HOD sees no Sectioning tab; Run sectioning gating; header slots identical.
**Done when:** the full path Capacity → Sectioning → Faculty → Final works inside `/planning/build` without leaving the screen.
