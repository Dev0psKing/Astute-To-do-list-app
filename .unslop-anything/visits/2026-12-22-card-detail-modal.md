# Task Detail Drawer redesign — treat visit (2026-12-22)

Scope: existing card drawer (`frontend/src/drawer.ts` + `.drawer` CSS in
`static/css/board.css`) only. Direction was user-supplied and pre-approved
(navy header / cream two-column / yellow emphasis, autosave preserved).

## Before
- 480px right-side drawer, single scrolling form column; settings-like.
- Detector (frontend/src + static/css): hits only outside this scope
  (docs/analytics/auth tracked-caps, status dots, board.css token-sprawl).

## Fixed
- Centered modal (max 1200px, 22px radius), navy header, cream body,
  main/property columns (stack <901px, full-screen <761px).
- All ids, data hooks, handlers, autosave, permissions, approval gating,
  labels/assignees pickers, subtasks, comments, cover, delete preserved.
- Added Tab focus trap for the dialog; focus restore unchanged.
- Read-only summary pills synced from real fields (aria-hidden duplicates).

## Verified
- tsc clean; esbuild build ok.
- Django suite: 251 tests OK. Playwright e2e S1–S9: PASS (incl. s9 focus).
- Perf CI harness x2: check/pin commit p95 ≤7.2ms (runs: ≤2.1ms), reload
  median 370–436ms; drawer_open median 9–11.7ms vs 7.1ms baseline (n=7, noise).
- Interaction smoke 12/12 (priority/due/repeat/assignee sync, title sync,
  completion, trap, Escape restore).
- Screenshots before/after at 1536x1024, 1911x874, 768x1024, 375x812 plus
  completed / overdue+long-title / empty-comments / personal-board states.
- Detector after: 2 findings, both pre-existing outside the modal scope.
- Wiring check: kept (239/239 ids).

## Not checked / deviations
- Board shown read-only (no board-move feature exists); no pin/overflow in
  header (pin lives on the card); no manual Save (autosave kept per spec);
  label creation stays in the label manager modal; comment composer has no
  current-user avatar (state stores only selfId); Medium/Low keep existing
  approved priority tokens rather than generic amber/blue-grey.
- Touch gestures on real hardware not exercised (emulated viewports only).
